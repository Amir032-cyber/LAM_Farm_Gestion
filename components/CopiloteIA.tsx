"use client";

import { useState } from "react";
import { BadgeCheck, Bot, Send, X } from "lucide-react";
import { useFerme } from "@/lib/ferme";

interface Message {
    role: "user" | "assistant";
    contenu: string;
}

/**
 * Copilote Avicult IA — interface conversationnelle.
 * L'appel au Worker IA (/api/assistant) sera branché à l'étape 4 ;
 * en attendant, l'écran reste fonctionnel et la saisie manuelle prime.
 */
export default function CopiloteIA() {
    const [ouvert, setOuvert] = useState(false);
    const [saisie, setSaisie] = useState("");
    const [messages, setMessages] = useState<Message[]>([
        {
            role: "assistant",
            contenu:
                "Bonjour, je suis Avicult IA. Je peux consulter vos chiffres et préparer des actions (achats, ventes, registre). L'assistant est en cours de déploiement — vous pouvez déjà tout saisir depuis les écrans.",
        },
    ]);
    const [envoi, setEnvoi] = useState(false);
    const { ferme } = useFerme();

    async function envoyer() {
        const texte = saisie.trim();
        if (!texte || envoi || !ferme) return;
        setSaisie("");
        setMessages((m) => [...m, { role: "user", contenu: texte }]);
        setEnvoi(true);
        try {
            const res = await fetch("/api/assistant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    farm_id: ferme.id,
                    message: texte,
                }),
            });
            const data = (await res.json().catch(() => null)) as {
                message?: string;
            } | null;
            setMessages((m) => [
                ...m,
                {
                    role: "assistant",
                    contenu:
                        data?.message ??
                        "Avicult IA n'est pas encore connecté. Utilisez les écrans ou réessayez plus tard.",
                },
            ]);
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

    if (!ferme) return null;

    return (
        <>
            {!ouvert && (
                <button
                    onClick={() => setOuvert(true)}
                    aria-label="Ouvrir Avicult IA"
                    className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-green-700 text-white shadow-lg hover:bg-green-800"
                >
                    <Bot size={26} />
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow">
                        <BadgeCheck size={16} className="text-green-700" />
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
                                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                                    m.role === "user"
                                        ? "ml-auto bg-green-700 text-white"
                                        : "bg-slate-100 text-slate-800"
                                }`}
                            >
                                {m.contenu}
                            </div>
                        ))}
                        {envoi && (
                            <p className="text-xs text-slate-500">
                                Avicult IA réfléchit…
                            </p>
                        )}
                    </div>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void envoyer();
                        }}
                        className="flex gap-2 border-t border-slate-200 p-2"
                    >
                        <input
                            value={saisie}
                            onChange={(e) => setSaisie(e.target.value)}
                            placeholder="Écrivez ou dictez votre demande…"
                            className="champ min-h-11! flex-1"
                        />
                        <button
                            type="submit"
                            disabled={envoi}
                            className="btn-primaire min-h-11! px-3!"
                            aria-label="Envoyer"
                        >
                            <Send size={18} />
                        </button>
                    </form>
                </div>
            )}
        </>
    );
}
