"use client";

import { useEffect, useRef, useState } from "react";
import {
    BadgeCheck,
    Bot,
    ImagePlus,
    Mic,
    Send,
    Sparkles,
    Trash2,
    X,
} from "lucide-react";
import { useFerme } from "@/lib/ferme";
import { createClient } from "@/lib/supabase/client";

interface Recu {
    transaction: string;
    date: string;
    customer_name: string;
    payment_method: string;
    note: string;
    total: number;
    items: {
        label: string;
        quantity: number;
        unit_price: number;
        total: number;
    }[];
    farm: {
        name?: string;
        phone?: string;
        address?: string;
        rc_number?: string;
        signature_path?: string;
    };
}

interface Proposition {
    id: string;
    apercu: string;
    etat: "en_attente" | "confirmee" | "refusee" | "erreur";
}

interface Message {
    role: "user" | "assistant";
    contenu: string;
    image?: string;
    proposition?: Proposition;
    recu?: Recu;
    heure: string;
}

const SUGGESTIONS = [
    "Bilan du jour",
    "Quel est mon stock d'aliment ?",
    "Vends 2 plateaux d'œufs à 2600",
    "Ajoute un article « Fientes » à 4000 le sac dans la boutique",
];

function maintenant(): string {
    return new Date().toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** Réduit une image à ≤ 1024 px et la convertit en data URL JPEG. */
async function versDataUrl(fichier: File): Promise<string> {
    const bitmap = await createImageBitmap(fichier);
    const echelle = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * echelle);
    canvas.height = Math.round(bitmap.height * echelle);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponible");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.82);
}

type ResultatReconnaissance = {
    isFinal: boolean;
    0: { transcript: string };
};
type Reconnaissance = {
    lang: string;
    interimResults: boolean;
    continuous: boolean;
    onresult:
        | ((e: { results: { length: number; [k: number]: ResultatReconnaissance } }) => void)
        | null;
    onend: (() => void) | null;
    onerror: (() => void) | null;
    start: () => void;
    stop: () => void;
};

export default function CopiloteIA() {
    const [ouvert, setOuvert] = useState(false);
    const [saisie, setSaisie] = useState("");
    const [image, setImage] = useState<string | null>(null);
    const [nomImage, setNomImage] = useState("");
    const [enregistrement, setEnregistrement] = useState(false);
    const fichierRef = useRef<HTMLInputElement>(null);
    const zoneRef = useRef<HTMLDivElement>(null);
    const recoRef = useRef<Reconnaissance | null>(null);
    const [messages, setMessages] = useState<Message[]>([
        {
            role: "assistant",
            contenu:
                "Bonjour 👋 Je suis Avicult IA, votre conseiller avicole. Posez-moi vos questions, joignez une photo ou dictez votre message. Je peux aussi préparer des actions (registre, ventes, stock, boutique…) — vous confirmez avant exécution. En cas de doute sanitaire, appelez un vétérinaire.",
            heure: maintenant(),
        },
    ]);
    const [envoi, setEnvoi] = useState(false);
    const { ferme } = useFerme();
    const supabase = createClient();

    // Défiler en bas à chaque nouveau message
    useEffect(() => {
        zoneRef.current?.scrollTo({ top: zoneRef.current.scrollHeight });
    }, [messages, envoi]);

    // Arrêter la dictée si le panneau se ferme
    useEffect(() => {
        if (!ouvert) recoRef.current?.stop();
    }, [ouvert]);

    async function choisirImage(f: File | undefined) {
        if (!f || !f.type.startsWith("image/")) return;
        try {
            const dataUrl = await versDataUrl(f);
            setImage(dataUrl);
            setNomImage(f.name);
        } catch {
            setMessages((m) => [
                ...m,
                {
                    role: "assistant",
                    contenu:
                        "Impossible de lire cette image. Essayez une photo JPG ou PNG.",
                    heure: maintenant(),
                },
            ]);
        }
    }

    function basculerDictée() {
        const W = window as unknown as {
            SpeechRecognition?: new () => Reconnaissance;
            webkitSpeechRecognition?: new () => Reconnaissance;
        };
        const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
        if (!Ctor) {
            setMessages((m) => [
                ...m,
                {
                    role: "assistant",
                    contenu:
                        "La dictée vocale n'est pas disponible sur ce navigateur. Utilisez Chrome ou le clavier micro du téléphone.",
                    heure: maintenant(),
                },
            ]);
            return;
        }
        if (enregistrement) {
            recoRef.current?.stop();
            return;
        }
        const reco = new Ctor();
        reco.lang = "fr-FR";
        reco.interimResults = true;
        reco.continuous = false;
        let final = saisie ? saisie + " " : "";
        reco.onresult = (e) => {
            for (let i = 0; i < e.results.length; i++) {
                const r = e.results[i];
                if (r.isFinal) final += r[0].transcript + " ";
            }
            const dernier = e.results[e.results.length - 1];
            const inter =
                dernier && !dernier.isFinal ? dernier[0].transcript : "";
            setSaisie(final + inter);
        };
        reco.onend = () => {
            setEnregistrement(false);
            recoRef.current = null;
        };
        reco.onerror = () => setEnregistrement(false);
        recoRef.current = reco;
        setEnregistrement(true);
        reco.start();
    }

    async function envoyer(texteInitial?: string) {
        const texte = (texteInitial ?? saisie).trim();
        if ((!texte && !image) || envoi || !ferme) return;
        const imageEnvoyee = image;
        setSaisie("");
        setImage(null);
        setNomImage("");
        setMessages((m) => [
            ...m,
            {
                role: "user",
                contenu: texte || "(photo jointe)",
                image: imageEnvoyee ?? undefined,
                heure: maintenant(),
            },
        ]);
        setEnvoi(true);
        try {
            const res = await fetch("/api/assistant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    farm_id: ferme.id,
                    message: texte || "Analyse cette image pour ma ferme.",
                    image: imageEnvoyee,
                    history: messages
                        .filter((m) => m.contenu && m.contenu !== "(photo jointe)")
                        .slice(-10)
                        .map((m) => ({ role: m.role, content: m.contenu })),
                }),
            });
            const data = (await res.json().catch(() => null)) as {
                message?: string;
                type?: string;
                proposal_id?: string;
                apercu?: string;
                receipt?: Recu;
                error?: { message?: string } | string;
            } | null;

            const proposalId = data?.proposal_id;
            if (data?.type === "receipt" && data.receipt) {
                setMessages((m) => [
                    ...m,
                    {
                        role: "assistant",
                        contenu:
                            "Voici votre reçu — appuyez sur « Imprimer » pour l'obtenir en version papier ou PDF.",
                        recu: data.receipt,
                        heure: maintenant(),
                    },
                ]);
            } else if (data?.type === "proposal" && proposalId) {
                setMessages((m) => [
                    ...m,
                    {
                        role: "assistant",
                        contenu:
                            data.apercu ??
                            "Avicult IA propose une action. Confirmez pour l'exécuter.",
                        proposition: {
                            id: proposalId,
                            apercu: data.apercu ?? "",
                            etat: "en_attente",
                        },
                        heure: maintenant(),
                    },
                ]);
            } else {
                const msgErr =
                    typeof data?.error === "string"
                        ? data.error
                        : data?.error?.message;
                setMessages((m) => [
                    ...m,
                    {
                        role: "assistant",
                        contenu:
                            data?.message ??
                            msgErr ??
                            "Avicult IA n'a pas répondu. Réessayez ou utilisez les écrans.",
                        heure: maintenant(),
                    },
                ]);
            }
        } catch {
            setMessages((m) => [
                ...m,
                {
                    role: "assistant",
                    contenu:
                        "Pas de réseau : Avicult IA nécessite une connexion. Vos saisies restent enregistrées localement.",
                    heure: maintenant(),
                },
            ]);
        } finally {
            setEnvoi(false);
        }
    }

    async function trancher(index: number, accepte: boolean) {
        const msg = messages[index];
        const prop = msg?.proposition;
        if (!prop || prop.etat !== "en_attente") return;

        if (!accepte) {
            setMessages((m) =>
                m.map((x, i) =>
                    i === index && x.proposition
                        ? {
                              ...x,
                              proposition: { ...x.proposition, etat: "refusee" },
                          }
                        : x
                )
            );
            return;
        }

        setMessages((m) =>
            m.map((x, i) =>
                i === index && x.proposition
                    ? {
                          ...x,
                          proposition: { ...x.proposition, etat: "en_attente" },
                          contenu: "Exécution en cours…",
                      }
                    : x
            )
        );
        try {
            const res = await fetch("/api/assistant/confirm", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ proposalId: prop.id }),
            });
            const data = (await res.json().catch(() => null)) as {
                error?: string;
            } | null;
            setMessages((m) =>
                m.map((x, i) =>
                    i === index && x.proposition
                        ? {
                              ...x,
                              contenu: data?.error
                                  ? `Action refusée : ${data.error}`
                                  : "C'est fait ✅ — l'action a été enregistrée.",
                              proposition: {
                                  ...x.proposition,
                                  etat: data?.error
                                      ? "erreur"
                                      : "confirmee",
                              },
                          }
                        : x
                )
            );
        } catch {
            setMessages((m) =>
                m.map((x, i) =>
                    i === index && x.proposition
                        ? {
                              ...x,
                              contenu:
                                  "Connexion perdue pendant l'exécution. Vérifiez le registre avant de réessayer.",
                              proposition: { ...x.proposition, etat: "erreur" },
                          }
                        : x
                )
            );
        }
    }

    function echapper(s: string) {
        return s
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    const METHODES_RECU: Record<string, string> = {
        especes: "Espèces",
        mobile_money: "Mobile money",
        virement: "Virement",
        cheque: "Chèque",
        autre: "Autre",
    };

    async function imprimerRecu(r: Recu) {
        let signatureUrl = "";
        if (r.farm.signature_path) {
            const { data } = await supabase.storage
                .from("signatures")
                .createSignedUrl(r.farm.signature_path, 3600);
            signatureUrl = data?.signedUrl ?? "";
        }
        const fmt = (n: number) =>
            `${Math.round(n).toLocaleString("fr-FR")} FCFA`;
        const lignes = r.items
            .map(
                (it) => `<tr>
      <td>${echapper(it.label)}</td>
      <td class="droite">${it.quantity}</td>
      <td class="droite">${fmt(it.unit_price)}</td>
      <td class="droite">${fmt(it.total)}</td>
    </tr>`
            )
            .join("");
        const html = `<!doctype html><html><head><meta charset="utf-8">
<title>Reçu ${r.transaction}</title>
<style>
  body{font-family:Georgia,serif;max-width:80mm;margin:0 auto;padding:16px;color:#1a1a1a}
  .entete{text-align:center;border-bottom:3px double #1d4a38;padding-bottom:10px}
  h1{font-size:20px;margin:0;color:#1d4a38}
  .sous{font-size:12px;color:#555}
  table{width:100%;border-collapse:collapse;margin:14px 0;font-size:13px}
  td,th{padding:6px 4px;border-bottom:1px solid #ddd;text-align:left}
  .droite{text-align:right}
  .total{font-size:17px;font-weight:bold}
  .signature{margin-top:24px;display:flex;justify-content:flex-end}
  .signature img{height:56px}
  .pied{text-align:center;font-size:11px;color:#777;margin-top:18px}
  @media print{body{padding:0}}
</style></head><body>
<div class="entete">
  <h1>${echapper(r.farm.name ?? "")}</h1>
  ${r.farm.address ? `<div class="sous">${echapper(r.farm.address)}</div>` : ""}
  ${r.farm.phone ? `<div class="sous">Tél : ${echapper(r.farm.phone)}</div>` : ""}
  ${r.farm.rc_number ? `<div class="sous">RC : ${echapper(r.farm.rc_number)}</div>` : ""}
</div>
<h2 style="text-align:center;font-size:15px;letter-spacing:2px">REÇU</h2>
<table>
  <tr><td>N° transaction</td><td class="droite"><b>${r.transaction}</b></td></tr>
  <tr><td>Date</td><td class="droite">${new Date(r.date).toLocaleDateString("fr-FR")}</td></tr>
  <tr><td>Client</td><td class="droite">${echapper(r.customer_name || "Comptant")}</td></tr>
  <tr><td>Paiement</td><td class="droite">${METHODES_RECU[r.payment_method] ?? r.payment_method}</td></tr>
  ${r.note ? `<tr><td>Note</td><td class="droite">${echapper(r.note)}</td></tr>` : ""}
</table>
<table>
  <tr><th>Désignation</th><th class="droite">Qté</th><th class="droite">P.U.</th><th class="droite">Total</th></tr>
  ${lignes}
</table>
<table>
  <tr><td>Total</td><td class="droite total">${fmt(r.total)}</td></tr>
</table>
${signatureUrl ? `<div class="signature"><img src="${signatureUrl}" alt="Signature"></div>` : ""}
<div class="pied">Reçu généré par Avicult IA — ${new Date().toLocaleString("fr-FR")}</div>
<script>window.onload=()=>window.print()</script>
</body></html>`;
        const w = window.open("", "_blank", "width=420,height=640");
        if (!w) return;
        w.document.write(html);
        w.document.close();
    }

    function effacerConversation() {
        setMessages([
            {
                role: "assistant",
                contenu:
                    "Nouvelle conversation. Comment puis-je vous aider ?",
                heure: maintenant(),
            },
        ]);
    }

    if (!ferme) return null;

    return (
        <>
            {!ouvert && (
                <button
                    onClick={() => setOuvert(true)}
                    aria-label="Ouvrir Avicult IA"
                    className="group fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-green-700 to-emerald-500 text-white shadow-lg shadow-green-900/30 transition hover:scale-105"
                >
                    <Bot size={26} />
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow">
                        <BadgeCheck size={16} className="text-amber-500" />
                    </span>
                    <span className="pointer-events-none absolute right-16 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-lg transition group-hover:opacity-100">
                        Avicult IA
                    </span>
                </button>
            )}

            {ouvert && (
                <div className="fixed inset-x-3 bottom-20 top-14 z-40 flex flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-300 sm:inset-x-auto sm:right-4 sm:w-[26rem] sm:max-w-[calc(100vw-2rem)]">
                    {/* En-tête */}
                    <div className="flex items-center gap-3 bg-gradient-to-r from-green-800 via-green-700 to-emerald-600 px-4 py-3 text-white">
                        <div className="relative">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 ring-2 ring-white/30">
                                <Bot size={22} />
                            </div>
                            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-green-800 bg-emerald-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 font-bold leading-tight">
                                Avicult IA
                                <BadgeCheck
                                    size={15}
                                    className="text-amber-300"
                                    aria-label="Assistant vérifié"
                                />
                            </p>
                            <p className="text-[11px] text-green-100">
                                En ligne · {ferme.name}
                            </p>
                        </div>
                        <button
                            onClick={effacerConversation}
                            aria-label="Nouvelle conversation"
                            title="Nouvelle conversation"
                            className="rounded-lg p-2 text-green-100 transition hover:bg-white/15 hover:text-white"
                        >
                            <Trash2 size={17} />
                        </button>
                        <button
                            onClick={() => setOuvert(false)}
                            aria-label="Fermer"
                            className="rounded-lg p-2 text-green-100 transition hover:bg-white/15 hover:text-white"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    {/* Messages */}
                    <div
                        ref={zoneRef}
                        className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-4"
                    >
                        {messages.map((m, i) => (
                            <div
                                key={i}
                                className={`flex gap-2 ${
                                    m.role === "user" ? "flex-row-reverse" : ""
                                }`}
                            >
                                {m.role === "assistant" && (
                                    <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-green-700 to-emerald-500 text-white">
                                        <Bot size={14} />
                                    </div>
                                )}
                                <div
                                    className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                                        m.role === "user"
                                            ? "rounded-tr-md bg-green-800 text-white"
                                            : "rounded-tl-md bg-white text-slate-800 ring-1 ring-slate-200"
                                    }`}
                                >
                                    {m.image && (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={m.image}
                                            alt="Image jointe"
                                            className="mb-1.5 max-h-44 rounded-xl"
                                        />
                                    )}
                                    {m.contenu}
                                    <span
                                        className={`mt-1 block text-right text-[10px] ${
                                            m.role === "user"
                                                ? "text-green-200"
                                                : "text-slate-400"
                                        }`}
                                    >
                                        {m.heure}
                                    </span>
                                    {m.recu && (
                                        <span className="mt-2 block rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200">
                                            <span className="mb-1 flex items-center justify-between text-xs font-bold text-slate-700">
                                                <span>🧾 {m.recu.transaction}</span>
                                                <span>
                                                    {Math.round(m.recu.total).toLocaleString("fr-FR")}{" "}
                                                    FCFA
                                                </span>
                                            </span>
                                            <span className="block text-[11px] text-slate-500">
                                                {m.recu.items.length} ligne(s)
                                                {m.recu.customer_name
                                                    ? ` · ${m.recu.customer_name}`
                                                    : ""}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void imprimerRecu(m.recu!)
                                                }
                                                className="mt-2 w-full rounded-lg bg-green-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-green-600"
                                            >
                                                🖨 Imprimer le reçu
                                            </button>
                                        </span>
                                    )}
                                    {m.proposition &&
                                        m.proposition.etat === "en_attente" && (
                                            <span className="mt-2 flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        void trancher(i, true)
                                                    }
                                                    className="rounded-xl bg-green-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-green-600"
                                                >
                                                    ✓ Confirmer
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        void trancher(i, false)
                                                    }
                                                    className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-bold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-200"
                                                >
                                                    ✕ Refuser
                                                </button>
                                            </span>
                                        )}
                                    {m.proposition &&
                                        m.proposition.etat === "confirmee" && (
                                            <span className="mt-1 block text-[11px] font-semibold text-green-700">
                                                ✓ Confirmée et enregistrée
                                            </span>
                                        )}
                                    {m.proposition &&
                                        (m.proposition.etat === "refusee" ||
                                            m.proposition.etat === "erreur") && (
                                            <span className="mt-1 block text-[11px] text-slate-500">
                                                {m.proposition.etat === "refusee"
                                                    ? "✕ Refusée — rien n'a été enregistré"
                                                    : "⚠ Action non aboutie"}
                                            </span>
                                        )}
                                </div>
                            </div>
                        ))}

                        {envoi && (
                            <div className="flex gap-2">
                                <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-green-700 to-emerald-500 text-white">
                                    <Bot size={14} />
                                </div>
                                <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
                                    <span className="h-2 w-2 animate-bounce rounded-full bg-green-600 [animation-delay:-0.3s]" />
                                    <span className="h-2 w-2 animate-bounce rounded-full bg-green-600 [animation-delay:-0.15s]" />
                                    <span className="h-2 w-2 animate-bounce rounded-full bg-green-600" />
                                </div>
                            </div>
                        )}

                        {/* Suggestions */}
                        {messages.length <= 2 && !envoi && (
                            <div className="flex flex-wrap gap-2 pl-9">
                                {SUGGESTIONS.map((s) => (
                                    <button
                                        key={s}
                                        onClick={() => void envoyer(s)}
                                        className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-green-800 ring-1 ring-green-200 transition hover:bg-green-50"
                                    >
                                        <Sparkles size={12} className="text-amber-500" />
                                        {s}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Image jointe */}
                    {image && (
                        <div className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={image}
                                alt={nomImage}
                                className="h-10 w-10 rounded-lg object-cover"
                            />
                            <span className="min-w-0 flex-1 truncate text-xs text-slate-600">
                                {nomImage}
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setImage(null);
                                    setNomImage("");
                                }}
                                aria-label="Retirer l'image"
                                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                            >
                                <X size={16} />
                            </button>
                        </div>
                    )}

                    {/* Saisie */}
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void envoyer();
                        }}
                        className="flex items-end gap-2 border-t border-slate-200 bg-white p-2.5"
                    >
                        <input
                            ref={fichierRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => void choisirImage(e.target.files?.[0])}
                        />
                        <button
                            type="button"
                            onClick={() => fichierRef.current?.click()}
                            aria-label="Joindre une photo"
                            className="btn-secondaire min-h-11! w-11! shrink-0 px-0!"
                        >
                            <ImagePlus size={20} />
                        </button>
                        <input
                            value={saisie}
                            onChange={(e) => setSaisie(e.target.value)}
                            placeholder={
                                enregistrement
                                    ? "Écoute en cours…"
                                    : "Écrivez ou dictez votre message…"
                            }
                            className={`champ min-h-11! flex-1 ${enregistrement ? "ring-2 ring-red-400" : ""}`}
                        />
                        <button
                            type="button"
                            onClick={basculerDictée}
                            aria-label={
                                enregistrement ? "Arrêter la dictée" : "Dicter"
                            }
                            className={`flex min-h-11! w-11! shrink-0 items-center justify-center rounded-xl transition ${
                                enregistrement
                                    ? "animate-pulse bg-red-500 text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                        >
                            <Mic size={19} />
                        </button>
                        <button
                            type="submit"
                            disabled={envoi || (!saisie.trim() && !image)}
                            className="btn-primaire min-h-11! px-3.5!"
                            aria-label="Envoyer"
                        >
                            <Send size={18} />
                        </button>
                    </form>
                    <p className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-center text-[10px] text-slate-400">
                        Avicult IA est une aide, pas un vétérinaire — en cas de
                        doute sanitaire, appelez un professionnel.
                    </p>
                </div>
            )}
        </>
    );
}
