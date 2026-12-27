"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    ArrowLeft,
    File as FileIcon,
    MessageCircle,
    Mic,
    Paperclip,
    Send,
    Square,
    Users,
    X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import type {
    Conversation,
    MessageChat,
} from "@/lib/types";

const BUCKET = "chat-media";

function heure(iso: string) {
    const d = new Date(iso);
    const auj = new Date().toDateString() === d.toDateString();
    return auj
        ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function tailleLisible(octets: number) {
    if (octets < 1024) return `${octets} o`;
    if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
    return `${(octets / (1024 * 1024)).toFixed(1)} Mo`;
}

interface ConvAffichee extends Conversation {
    titre: string;
    membres: string[];
    dernier?: MessageChat;
}

export default function Messages() {
    const { ferme, user, annuaire } = useFerme();
    const supabase = createClient();

    const [conversations, setConversations] = useState<ConvAffichee[]>([]);
    const [active, setActive] = useState<ConvAffichee | null>(null);
    const [messages, setMessages] = useState<MessageChat[]>([]);
    const [saisie, setSaisie] = useState("");
    const [fichier, setFichier] = useState<File | null>(null);
    const [apercu, setApercu] = useState<string | null>(null);
    const [chargement, setChargement] = useState(true);
    const [envoi, setEnvoi] = useState(false);
    const [erreur, setErreur] = useState<string | null>(null);
    const [recherche, setRecherche] = useState("");
    const [modal, setModal] = useState<"choix" | "direct" | "groupe" | null>(null);
    const [enregistrement, setEnregistrement] = useState(false);
    const mediaRecRef = useRef<MediaRecorder | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const [nomGroupe, setNomGroupe] = useState("");
    const [membresChoisis, setMembresChoisis] = useState<Set<string>>(new Set());
    const [membreDirect, setMembreDirect] = useState("");
    const fichierRef = useRef<HTMLInputElement>(null);
    const finRef = useRef<HTMLDivElement>(null);
    const urlsMedia = useRef<Map<string, string>>(new Map());

    const labelDe = useCallback(
        (uid: string) =>
            annuaire.find((a) => a.user_id === uid)?.label ?? "Membre",
        [annuaire]
    );

    const avatarDe = useCallback(
        (uid: string) =>
            annuaire.find((a) => a.user_id === uid)?.avatar_url ?? null,
        [annuaire]
    );

    // ---------- Chargement des conversations ----------
    const chargerConversations = useCallback(async () => {
        if (!ferme || !user) return;
        const { data: convs } = await supabase
            .from("conversations")
            .select("*, conversation_members(user_id)")
            .eq("farm_id", ferme.id)
            .order("created_at", { ascending: false });
        const liste = (convs ?? []) as (Conversation & {
            conversation_members: { user_id: string }[];
        })[];

        const details = await Promise.all(
            liste.map(async (c) => {
                const uids = (c.conversation_members ?? []).map(
                    (m) => m.user_id
                );
                let titre = c.name ?? "Conversation";
                if (c.type === "direct") {
                    const autre = uids.find((u) => u !== user.id);
                    titre = autre ? labelDe(autre) : "Discussion";
                } else if (!c.name) {
                    titre = uids.map(labelDe).join(", ");
                }
                const { data: dernier } = await supabase
                    .from("messages")
                    .select("*")
                    .eq("conversation_id", c.id)
                    .order("created_at", { ascending: false })
                    .limit(1)
                    .maybeSingle();
                return {
                    ...c,
                    titre,
                    membres: uids,
                    dernier: (dernier as MessageChat) ?? undefined,
                } as ConvAffichee;
            })
        );
        setConversations(details);
        setChargement(false);
    }, [ferme, user, supabase, labelDe]);

    useEffect(() => {
        void chargerConversations();
    }, [chargerConversations]);

    // Temps réel : nouvelles conversations / messages
    useEffect(() => {
        if (!ferme) return;
        const canal = supabase
            .channel(`conv-${ferme.id}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "conversations",
                    filter: `farm_id=eq.${ferme.id}`,
                },
                () => void chargerConversations()
            )
            .on(
                "postgres_changes",
                { event: "*", schema: "public", table: "conversation_members" },
                () => void chargerConversations()
            )
            .subscribe();
        return () => {
            void supabase.removeChannel(canal);
        };
    }, [ferme, supabase, chargerConversations]);

    // ---------- Messages de la conversation active ----------
    const chargerMessages = useCallback(async () => {
        if (!active) return;
        const { data } = await supabase
            .from("messages")
            .select("*")
            .eq("conversation_id", active.id)
            .order("created_at", { ascending: true })
            .limit(300);
        setMessages((data as MessageChat[]) ?? []);
    }, [active, supabase]);

    useEffect(() => {
        void chargerMessages();
    }, [chargerMessages]);

    useEffect(() => {
        if (!active) return;
        const canal = supabase
            .channel(`msg-${active.id}`)
            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "messages",
                    filter: `conversation_id=eq.${active.id}`,
                },
                (payload) => {
                    const m = payload.new as MessageChat;
                    setMessages((ms) =>
                        ms.some((x) => x.id === m.id) ? ms : [...ms, m]
                    );
                }
            )
            .subscribe();
        return () => {
            void supabase.removeChannel(canal);
        };
    }, [active, supabase]);

    useEffect(() => {
        finRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages.length]);

    // ---------- URLs signées pour les médias ----------
    const urlMedia = useCallback(async (path: string): Promise<string> => {
        const cache = urlsMedia.current.get(path);
        if (cache) return cache;
        const { data } = await supabase.storage
            .from(BUCKET)
            .createSignedUrl(path, 3600);
        const url = data?.signedUrl ?? "";
        urlsMedia.current.set(path, url);
        return url;
    }, [supabase]);

    // ---------- Envoi ----------
    async function envoyer(fichierAudio?: File) {
        const aEnvoyer = fichierAudio ?? fichier;
        if (!active || !user || (!saisie.trim() && !aEnvoyer)) return;
        setEnvoi(true);
        setErreur(null);
        try {
            let mediaPath: string | null = null;
            let mediaName: string | null = null;
            if (aEnvoyer) {
                const safe = (aEnvoyer.name || "fichier").replace(/[^\w.\-]+/g, "_");
                mediaPath = `${ferme!.id}/${active.id}/${crypto.randomUUID()}-${safe}`;
                const { error: upErr } = await supabase.storage
                    .from(BUCKET)
                    .upload(mediaPath, aEnvoyer, {
                        contentType: aEnvoyer.type || undefined,
                    });
                if (upErr) throw upErr;
                mediaName = aEnvoyer.name;
            }
            const kind = aEnvoyer
                ? aEnvoyer.type.startsWith("video/")
                    ? "video"
                    : aEnvoyer.type.startsWith("image/")
                      ? "image"
                      : aEnvoyer.type.startsWith("audio/")
                        ? "audio"
                        : "fichier"
                : "texte";
            const { error } = await supabase.from("messages").insert({
                conversation_id: active.id,
                sender_id: user.id,
                kind,
                body: saisie.trim() || null,
                media_path: mediaPath,
                media_name: mediaName,
            });
            if (error) throw error;
            setSaisie("");
            setFichier(null);
            setApercu(null);
        } catch (err) {
            setErreur(
                err instanceof Error ? err.message : "Envoi impossible."
            );
        } finally {
            setEnvoi(false);
        }
    }

    // ---------- Message vocal ----------
    async function basculerEnregistrement() {
        if (enregistrement) {
            mediaRecRef.current?.stop();
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
            });
            const rec = new MediaRecorder(stream);
            chunksRef.current = [];
            rec.ondataavailable = (e) => {
                if (e.data.size > 0) chunksRef.current.push(e.data);
            };
            rec.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                const blob = new Blob(chunksRef.current, {
                    type: rec.mimeType || "audio/webm",
                });
                chunksRef.current = [];
                setEnregistrement(false);
                if (blob.size < 800) return;
                const ext = blob.type.includes("mp4") ? "m4a" : "webm";
                const f = new File([blob], `vocal-${Date.now()}.${ext}`, {
                    type: blob.type,
                });
                void envoyer(f);
            };
            mediaRecRef.current = rec;
            rec.start();
            setEnregistrement(true);
        } catch {
            setErreur(
                "Microphone inaccessible. Autorisez l'accès au micro dans le navigateur."
            );
        }
    }

    // ---------- Nouvelle conversation ----------
    async function creerConversation() {
        if (!ferme || !user || !modal) return;
        setErreur(null);
        try {
            let convId: string | null = null;
            let convType: "direct" | "groupe" = "direct";
            let convNom: string | null = null;
            let uids: string[] = [];

            if (modal === "direct") {
                if (!membreDirect) return;
                uids = [user.id, membreDirect];
                // Cherche une discussion directe existante avec cette personne
                const existante = conversations.find(
                    (c) =>
                        c.type === "direct" &&
                        c.membres.includes(membreDirect) &&
                        c.membres.length === 2
                );
                if (existante) {
                    setActive(existante);
                    setModal(null);
                    return;
                }
            } else {
                if (!nomGroupe.trim() || membresChoisis.size === 0) return;
                convType = "groupe";
                convNom = nomGroupe.trim();
                uids = [user.id, ...membresChoisis];
            }

            const { data: conv, error } = await supabase
                .from("conversations")
                .insert({
                    farm_id: ferme.id,
                    type: convType,
                    name: convNom,
                    created_by: user.id,
                })
                .select("*")
                .single();
            if (error) throw error;
            convId = conv.id;

            const { error: errM } = await supabase
                .from("conversation_members")
                .insert(uids.map((u) => ({ conversation_id: convId, user_id: u })));
            if (errM) throw errM;

            setModal(null);
            setNomGroupe("");
            setMembresChoisis(new Set());
            setMembreDirect("");
            await chargerConversations();
            const trouvee = conversations.find((c) => c.id === convId);
            setActive(
                trouvee ?? {
                    ...(conv as Conversation),
                    titre:
                        convType === "groupe"
                            ? convNom!
                            : labelDe(membreDirect),
                    membres: uids,
                }
            );
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Création impossible.");
        }
    }

    const conversationsFiltrees = conversations.filter((c) =>
        c.titre.toLowerCase().includes(recherche.toLowerCase())
    );

    // ---------- Rendu ----------
    if (!ferme) return null;

    const autresMembres = annuaire.filter(
        (a) => a.user_id !== user?.id
    );

    return (
        <div className="flex h-[calc(100dvh-10.5rem)] flex-col gap-3">
            {!active ? (
                <>
                    <div className="flex items-center justify-between">
                        <h1 className="text-xl font-bold">Messages</h1>
                        <button
                            onClick={() => setModal("choix")}
                            className="btn-primaire min-h-10! px-4! text-sm"
                        >
                            + Nouveau
                        </button>
                    </div>
                    <input
                        className="champ min-h-11!"
                        placeholder="Rechercher une discussion…"
                        value={recherche}
                        onChange={(e) => setRecherche(e.target.value)}
                    />
                    {chargement ? (
                        <p className="py-8 text-center text-slate-500">
                            Chargement…
                        </p>
                    ) : conversationsFiltrees.length === 0 ? (
                        <div className="carte flex flex-col items-center gap-2 py-10 text-center">
                            <MessageCircle size={36} className="text-slate-300" />
                            <p className="font-semibold text-slate-700">
                                Aucune discussion
                            </p>
                            <p className="text-sm text-slate-500">
                                Créez une discussion directe ou un groupe avec
                                les membres de votre ferme.
                            </p>
                            <button
                                onClick={() => setModal("choix")}
                                className="btn-primaire mt-2 min-h-10! px-4! text-sm"
                            >
                                Commencer
                            </button>
                        </div>
                    ) : (
                        <ul className="flex flex-col gap-2 overflow-y-auto">
                            {conversationsFiltrees.map((c) => (
                                <li key={c.id}>
                                    <button
                                        onClick={() => setActive(c)}
                                        className="carte flex w-full items-center gap-3 text-left active:bg-slate-50"
                                    >
                                        {(() => {
                                            const autre =
                                                c.type === "direct"
                                                    ? c.membres.find(
                                                          (u) => u !== user?.id
                                                      )
                                                    : undefined;
                                            const av = autre
                                                ? avatarDe(autre)
                                                : null;
                                            return av ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={av}
                                                    alt=""
                                                    className="h-11 w-11 shrink-0 rounded-full object-cover"
                                                />
                                            ) : (
                                                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-800 text-white">
                                                    {c.type === "groupe" ? (
                                                        <Users size={20} />
                                                    ) : (
                                                        <MessageCircle size={20} />
                                                    )}
                                                </span>
                                            );
                                        })()}
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center justify-between gap-2">
                                                <span className="truncate font-semibold">
                                                    {c.titre}
                                                </span>
                                                {c.dernier && (
                                                    <span className="shrink-0 text-xs text-slate-400">
                                                        {heure(c.dernier.created_at)}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="block truncate text-sm text-slate-500">
                                                {c.dernier
                                                    ? c.dernier.kind === "texte"
                                                        ? c.dernier.body
                                                        : c.dernier.kind ===
                                                            "image"
                                                          ? "Photo"
                                                          : c.dernier.kind ===
                                                              "video"
                                                            ? "Vidéo"
                                                            : c.dernier.kind ===
                                                                "audio"
                                                              ? "🎤 Message vocal"
                                                              : "Fichier"
                                                    : "Pas encore de message"}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            ) : (
                <>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setActive(null)}
                            aria-label="Retour"
                            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
                        >
                            <ArrowLeft size={22} />
                        </button>
                        <div className="min-w-0 flex-1">
                            <p className="truncate font-bold">{active.titre}</p>
                            <p className="text-xs text-slate-500">
                                {active.type === "groupe"
                                    ? `${active.membres.length} membres`
                                    : active.membres
                                          .filter((m) => m !== user?.id)
                                          .map(labelDe)
                                          .join("")}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-1 flex-col gap-2 overflow-y-auto rounded-2xl bg-slate-100 p-3">
                        {messages.length === 0 && (
                            <p className="py-8 text-center text-sm text-slate-500">
                                Envoyez le premier message à {active.titre}.
                            </p>
                        )}
                        {messages.map((m) => {
                            const mien = m.sender_id === user?.id;
                            return (
                                <div
                                    key={m.id}
                                    className={`flex ${mien ? "justify-end" : "justify-start"}`}
                                >
                                    <div
                                        className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                                            mien
                                                ? "rounded-br-md bg-green-800 text-white"
                                                : "rounded-bl-md bg-white text-slate-800"
                                        }`}
                                    >
                                        {active.type === "groupe" && !mien && (
                                            <p className="mb-0.5 text-[11px] font-bold text-green-700">
                                                {labelDe(m.sender_id)}
                                            </p>
                                        )}
                                        {m.kind === "image" && m.media_path && (
                                            <MediaImage path={m.media_path} url={urlMedia} />
                                        )}
                                        {m.kind === "video" && m.media_path && (
                                            <MediaVideo path={m.media_path} url={urlMedia} nom={m.media_name} />
                                        )}
                                        {m.kind === "audio" && m.media_path && (
                                            <MediaAudio path={m.media_path} url={urlMedia} />
                                        )}
                                        {m.kind === "fichier" && m.media_path && (
                                            <MediaFichier path={m.media_path} url={urlMedia} nom={m.media_name} />
                                        )}
                                        {m.body && (
                                            <p className="whitespace-pre-line break-words">
                                                {m.body}
                                            </p>
                                        )}
                                        <p
                                            className={`mt-0.5 text-right text-[10px] ${
                                                mien
                                                    ? "text-green-200"
                                                    : "text-slate-400"
                                            }`}
                                        >
                                            {heure(m.created_at)}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                        <div ref={finRef} />
                    </div>

                    {erreur && (
                        <p className="rounded-xl bg-red-50 p-2 text-center text-sm font-medium text-red-800">
                            {erreur}
                        </p>
                    )}

                    {fichier && (
                        <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
                            {apercu ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={apercu} alt="" className="h-9 w-9 rounded-lg object-cover" />
                            ) : (
                                <FileIcon size={18} className="text-slate-500" />
                            )}
                            <span className="min-w-0 flex-1 truncate text-xs text-slate-600">
                                {fichier.name} ({tailleLisible(fichier.size)})
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setFichier(null);
                                    setApercu(null);
                                }}
                                aria-label="Retirer"
                                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                            >
                                <X size={16} />
                            </button>
                        </div>
                    )}

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void envoyer();
                        }}
                        className="flex items-center gap-2"
                    >
                        <input
                            ref={fichierRef}
                            type="file"
                            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                            className="hidden"
                            onChange={(e) => {
                                const f = e.target.files?.[0] ?? null;
                                setFichier(f);
                                if (f?.type.startsWith("image/")) {
                                    const r = new FileReader();
                                    r.onload = () => setApercu(r.result as string);
                                    r.readAsDataURL(f);
                                } else {
                                    setApercu(null);
                                }
                                e.target.value = "";
                            }}
                        />
                        <button
                            type="button"
                            onClick={() => fichierRef.current?.click()}
                            aria-label="Joindre un fichier"
                            className="btn-secondaire min-h-11! w-11! shrink-0 px-0!"
                        >
                            <Paperclip size={20} />
                        </button>
                        {enregistrement ? (
                            <span className="flex items-center gap-2 rounded-full bg-red-50 px-3 text-xs font-semibold text-red-700">
                                <span className="h-2 w-2 animate-ping rounded-full bg-red-500" />
                                Enregistrement…
                            </span>
                        ) : null}
                        <input
                            value={saisie}
                            onChange={(e) => setSaisie(e.target.value)}
                            placeholder={
                                enregistrement
                                    ? "Parlez…"
                                    : "Message…"
                            }
                            disabled={enregistrement}
                            className="champ min-h-11! flex-1"
                        />
                        <button
                            type="button"
                            onClick={() => void basculerEnregistrement()}
                            aria-label={
                                enregistrement
                                    ? "Arrêter et envoyer le vocal"
                                    : "Message vocal"
                            }
                            className={`min-h-11! w-11! shrink-0 px-0! ${
                                enregistrement
                                    ? "btn-danger"
                                    : "btn-secondaire"
                            }`}
                        >
                            {enregistrement ? (
                                <Square size={16} />
                            ) : (
                                <Mic size={20} />
                            )}
                        </button>
                        <button
                            type="submit"
                            disabled={envoi || enregistrement || (!saisie.trim() && !fichier)}
                            className="btn-primaire min-h-11! w-11! shrink-0 px-0!"
                            aria-label="Envoyer"
                        >
                            <Send size={18} />
                        </button>
                    </form>
                </>
            )}

            {/* Modal nouvelle conversation */}
            {modal && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
                    <div className="max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4">
                        {modal === "choix" ? (
                            <>
                                <div className="mb-3 flex items-center justify-between">
                                    <p className="font-bold">Nouvelle discussion</p>
                                    <button
                                        onClick={() => setModal(null)}
                                        aria-label="Fermer"
                                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                                <div className="flex flex-col gap-2">
                                    <button
                                        onClick={() => setModal("direct")}
                                        className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-4 text-left active:bg-slate-100"
                                    >
                                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-green-800 text-white">
                                            <MessageCircle size={20} />
                                        </span>
                                        <span>
                                            <span className="block font-semibold">
                                                Message direct
                                            </span>
                                            <span className="block text-xs text-slate-500">
                                                Choisissez un membre de votre ferme
                                            </span>
                                        </span>
                                    </button>
                                    <button
                                        onClick={() => setModal("groupe")}
                                        className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-4 text-left active:bg-slate-100"
                                    >
                                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-500 text-white">
                                            <Users size={20} />
                                        </span>
                                        <span>
                                            <span className="block font-semibold">
                                                Nouveau groupe
                                            </span>
                                            <span className="block text-xs text-slate-500">
                                                Nommez le groupe et cochez les membres
                                            </span>
                                        </span>
                                    </button>
                                </div>
                                {autresMembres.length === 0 && (
                                    <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                                        Vous êtes le seul membre : invitez des
                                        collègues depuis Réglages → Membres pour
                                        discuter avec eux.
                                    </p>
                                )}
                            </>
                        ) : (
                        <>
                        <div className="mb-3 flex items-center justify-between">
                            <p className="font-bold">
                                {modal === "direct"
                                    ? "Message direct"
                                    : "Nouveau groupe"}
                            </p>
                            <button
                                onClick={() => setModal(null)}
                                aria-label="Fermer"
                                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {modal === "groupe" && (
                            <label className="mb-3 flex flex-col gap-1">
                                <span className="etiquette">Nom du groupe</span>
                                <input
                                    className="champ"
                                    maxLength={80}
                                    value={nomGroupe}
                                    onChange={(e) => setNomGroupe(e.target.value)}
                                    placeholder="Ex : Équipe matin"
                                />
                            </label>
                        )}

                        <p className="etiquette mb-2">
                            {modal === "direct" ? "Destinataire" : "Membres"}
                        </p>
                        <ul className="flex flex-col gap-1">
                            {modal === "direct" ? (
                                autresMembres.map((a) => (
                                    <li key={a.user_id}>
                                        <button
                                            onClick={() => setMembreDirect(a.user_id)}
                                            className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium ${
                                                membreDirect === a.user_id
                                                    ? "bg-green-800 text-white"
                                                    : "bg-slate-50 text-slate-700 active:bg-slate-100"
                                            }`}
                                        >
                                            {a.avatar_url ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={a.avatar_url}
                                                    alt=""
                                                    className="h-9 w-9 shrink-0 rounded-full object-cover"
                                                />
                                            ) : (
                                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-green-800">
                                                    {a.label.slice(0, 2).toUpperCase()}
                                                </span>
                                            )}
                                            <span className="flex-1 truncate">
                                                @{a.label}
                                            </span>
                                            <span
                                                className={`text-xs ${
                                                    membreDirect === a.user_id
                                                        ? "text-green-200"
                                                        : "text-slate-500"
                                                }`}
                                            >
                                                {a.detail}
                                            </span>
                                        </button>
                                    </li>
                                ))
                            ) : (
                                autresMembres.map((a) => {
                                    const coche = membresChoisis.has(a.user_id);
                                    return (
                                        <li key={a.user_id}>
                                            <button
                                                onClick={() =>
                                                    setMembresChoisis((s) => {
                                                        const n = new Set(s);
                                                        if (n.has(a.user_id))
                                                            n.delete(a.user_id);
                                                        else n.add(a.user_id);
                                                        return n;
                                                    })
                                                }
                                                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium ${
                                                    coche
                                                        ? "bg-green-800 text-white"
                                                        : "bg-slate-50 text-slate-700 active:bg-slate-100"
                                                }`}
                                            >
                                                {a.avatar_url ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={a.avatar_url}
                                                        alt=""
                                                        className="h-9 w-9 shrink-0 rounded-full object-cover"
                                                    />
                                                ) : (
                                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-green-800">
                                                        {a.label.slice(0, 2).toUpperCase()}
                                                    </span>
                                                )}
                                                <span className="flex-1 truncate">
                                                    @{a.label}
                                                </span>
                                                <span
                                                    className={`text-xs ${
                                                        coche
                                                            ? "text-green-200"
                                                            : "text-slate-500"
                                                    }`}
                                                >
                                                    {a.detail}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })
                            )}
                        </ul>

                        <button
                            onClick={creerConversation}
                            disabled={
                                modal === "direct"
                                    ? !membreDirect
                                    : !nomGroupe.trim() || membresChoisis.size === 0
                            }
                            className="btn-primaire mt-4 w-full"
                        >
                            {modal === "direct"
                                ? "Ouvrir la discussion"
                                : "Créer le groupe"}
                        </button>
                        </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

// ---------- Rendu des médias (URL signée chargée à la demande) ----------
function useMedia(path: string, urlFn: (p: string) => Promise<string>) {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        let actif = true;
        void urlFn(path).then((u) => {
            if (actif) setUrl(u);
        });
        return () => {
            actif = false;
        };
    }, [path, urlFn]);
    return url;
}

function MediaImage({
    path,
    url,
}: {
    path: string;
    url: (p: string) => Promise<string>;
}) {
    const src = useMedia(path, url);
    if (!src) return <div className="h-32 w-48 animate-pulse rounded-lg bg-slate-200" />;
    // eslint-disable-next-line @next/next/no-img-element
    return (
        <a href={src} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="Photo" className="mb-1 max-h-64 rounded-lg" />
        </a>
    );
}

function MediaVideo({
    path,
    url,
    nom,
}: {
    path: string;
    url: (p: string) => Promise<string>;
    nom: string | null;
}) {
    const src = useMedia(path, url);
    if (!src)
        return <div className="h-32 w-48 animate-pulse rounded-lg bg-slate-200" />;
    return (
        <video
            src={src}
            controls
            className="mb-1 max-h-64 max-w-full rounded-lg"
            aria-label={nom ?? "Vidéo"}
        />
    );
}

function MediaAudio({
    path,
    url,
}: {
    path: string;
    url: (p: string) => Promise<string>;
}) {
    const src = useMedia(path, url);
    if (!src)
        return <div className="h-10 w-44 animate-pulse rounded-lg bg-slate-200" />;
    return (
        <audio
            src={src}
            controls
            preload="metadata"
            className="mb-1 h-10 w-52 max-w-full"
        />
    );
}

function MediaFichier({
    path,
    url,
    nom,
}: {
    path: string;
    url: (p: string) => Promise<string>;
    nom: string | null;
}) {
    const src = useMedia(path, url);
    return (
        <a
            href={src ?? "#"}
            target="_blank"
            rel="noreferrer"
            className="mb-1 flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-sm font-medium"
        >
            <FileIcon size={18} />
            <span className="truncate">{nom ?? "Fichier"}</span>
        </a>
    );
}
