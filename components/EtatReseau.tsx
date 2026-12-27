"use client";

import { useEffect, useState } from "react";
import { useFerme } from "@/lib/ferme";
import {
    compterEnAttente,
    flushOutbox,
    listerEnAttente,
} from "@/lib/horsligne/db";
import { createClient } from "@/lib/supabase/client";

/** Badge en ligne / hors ligne + nombre de saisies en attente. */
export default function EtatReseau() {
    const [enLigne, setEnLigne] = useState(true);
    const [enAttente, setEnAttente] = useState(0);
    const [syncMsg, setSyncMsg] = useState<string | null>(null);
    const { ferme } = useFerme();
    const supabase = createClient();

    async function maj() {
        const {
            data: { user },
        } = await supabase.auth.getUser();
        if (user) setEnAttente(await compterEnAttente(user.id));
    }

    async function synchroniser() {
        const {
            data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        setSyncMsg("Envoi…");
        try {
            const { envoyees, restantes } = await flushOutbox(user.id);
            setSyncMsg(
                restantes === 0
                    ? envoyees > 0
                        ? "Saisies envoyées."
                        : "Rien à envoyer."
                    : `${restantes} saisie(s) toujours en attente.`
            );
        } catch {
            setSyncMsg("Envoi impossible. Réessayez plus tard.");
        }
        await maj();
        setTimeout(() => setSyncMsg(null), 4000);
    }

    useEffect(() => {
        const majLigne = () => setEnLigne(navigator.onLine);
        majLigne();
        window.addEventListener("online", majLigne);
        window.addEventListener("offline", majLigne);
        void maj();
        const t = setInterval(() => void maj(), 15000);
        return () => {
            window.removeEventListener("online", majLigne);
            window.removeEventListener("offline", majLigne);
            clearInterval(t);
        };
    }, []);

    // Synchronisation automatique au retour du réseau et à l'ouverture
    useEffect(() => {
        async function auto() {
            if (!navigator.onLine || !ferme) return;
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) return;
            const ops = await listerEnAttente(user.id);
            if (ops.length === 0) return;
            await flushOutbox(user.id);
            await maj();
        }
        window.addEventListener("online", auto);
        void auto();
        return () => window.removeEventListener("online", auto);
    }, [ferme, supabase]);

    return (
        <div className="flex items-center gap-2">
            <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    enLigne
                        ? "bg-green-100 text-green-800"
                        : "bg-amber-100 text-amber-900"
                }`}
            >
                {enLigne ? "En ligne" : "Hors ligne"}
            </span>
            {enAttente > 0 && (
                <button
                    onClick={synchroniser}
                    className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800"
                    title="Saisies en attente d'envoi"
                >
                    {enAttente} en attente
                </button>
            )}
            {syncMsg && (
                <span className="text-xs font-medium text-slate-600">
                    {syncMsg}
                </span>
            )}
        </div>
    );
}
