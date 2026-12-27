"use client";

import { useRef, useState } from "react";
import {
    BadgeCheck,
    Bot,
    ImagePlus,
    Send,
    X,
} from "lucide-react";
import { useFerme } from "@/lib/ferme";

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

export default function CopiloteIA() {
    const [ouvert, setOuvert] = useState(false);
    const [saisie, setSaisie] = useState("");
    const [image, setImage] = useState<string | null>(null);
    const [nomImage, setNomImage] = useState("");
    const fichierRef = useRef<HTMLInputElement>(null);
    const [messages, setMessages] = useState<Message[]>([
        {
            role: "assistant",
            contenu:
                "Bonjour, je suis Avicult IA, votre conseiller avicole. Posez-moi vos questions, joignez une photo (plume, litière, fiche d'œufs, facture…) et demandez un bilan (« bilan de la semaine »). Attention : je ne remplace pas un avis vétérinaire.",
        },
    ]);
    const [envoi, setEnvoi] = useState(false);
    const { ferme } = useFerme();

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
                },
            ]);
        }
    }

    async function envoyer() {
        const texte = saisie.trim();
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
                error?: { message?: string } | string;
            } | null;

            const proposalId = data?.proposal_id;
            if (data?.type === "proposal" && proposalId) {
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

    if (!ferme) return null;

    return (
        <>
            {!ouvert && (
                <button
                    onClick={() => setOuvert(true)}
                    aria-label="Ouvrir Avicult IA"
                    className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-green-800 text-white shadow-lg hover:bg-green-900"
                >
                    <Bot size={26} />
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow">
                        <BadgeCheck size={16} className="text-amber-500" />
                    </span>
                </button>
            )}

            {ouvert && (
                <div className="fixed inset-x-3 bottom-20 top-16 z-40 flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-300 sm:inset-x-auto sm:right-4 sm:w-96">
                    <div className="flex items-center justify-between bg-green-800 px-4 py-3 text-white">
                        <p className="flex items-center gap-1.5 font-bold">
                            Avicult IA
                            <BadgeCheck
                                size={16}
                                className="text-amber-300"
                                aria-label="Assistant vérifié"
                            />
                        </p>
                        <span className="text-[10px] font-medium uppercase tracking-wide text-green-200">
                            Vérifié
                        </span>
                        <button
                            onClick={() => setOuvert(false)}
                            aria-label="Fermer"
                            className="rounded-lg p-1 hover:bg-green-700"
                        >
                            <X size={20} />
                        </button>
                    </div>
                    <div className="flex-1 space-y-3 overflow-y-auto p-3">
                        {messages.map((m, i) => (
                            <div
                                key={i}
                                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                                    m.role === "user"
                                        ? "ml-auto bg-green-800 text-white"
                                        : "bg-slate-100 text-slate-800"
                                }`}
                            >
                                {m.image && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={m.image}
                                        alt="Image jointe"
                                        className="mb-1 max-h-40 rounded-lg"
                                    />
                                )}
                                {m.contenu}
                                {m.proposition &&
                                    m.proposition.etat === "en_attente" && (
                                        <span className="mt-2 flex gap-2">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void trancher(i, true)
                                                }
                                                className="rounded-lg bg-green-700 px-3 py-1.5 text-xs font-bold text-white"
                                            >
                                                Confirmer
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void trancher(i, false)
                                                }
                                                className="rounded-lg bg-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
                                            >
                                                Refuser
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
                                    m.proposition.etat === "refusee" && (
                                        <span className="mt-1 block text-[11px] text-slate-500">
                                            ✕ Refusée — rien n'a été enregistré
                                        </span>
                                    )}
                            </div>
                        ))}
                        {envoi && (
                            <p className="text-xs text-slate-500">
                                Avicult IA réfléchit…
                            </p>
                        )}
                    </div>

                    {image && (
                        <div className="flex items-center gap-2 border-t border-slate-200 px-3 py-2">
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

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void envoyer();
                        }}
                        className="flex gap-2 border-t border-slate-200 p-2"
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
                            placeholder="Écrivez, dictez ou joignez une photo…"
                            className="champ min-h-11! flex-1"
                        />
                        <button
                            type="submit"
                            disabled={envoi || (!saisie.trim() && !image)}
                            className="btn-primaire min-h-11! px-3!"
                            aria-label="Envoyer"
                        >
                            <Send size={18} />
                        </button>
                    </form>
                    <p className="border-t border-slate-100 px-3 py-1.5 text-center text-[10px] text-slate-400">
                        Avicult IA est un aide, pas un vétérinaire — en cas de
                        doute sanitaire, appelez un professionnel.
                    </p>
                </div>
            )}
        </>
    );
}
