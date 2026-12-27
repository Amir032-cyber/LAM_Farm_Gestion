"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate, formatMontant } from "@/lib/calculs";
import type { EcritureJournal, LogJournalier } from "@/lib/types";

export default function Bilans() {
    const { ferme, peutVoirArgent } = useFerme();
    const supabase = createClient();
    const [periode, setPeriode] = useState<"jour" | "semaine" | "mois">("jour");
    const [debut, setDebut] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        return d.toISOString().slice(0, 10);
    });
    const [fin, setFin] = useState(() => new Date().toISOString().slice(0, 10));
    const [journal, setJournal] = useState<EcritureJournal[]>([]);
    const [logs, setLogs] = useState<LogJournalier[]>([]);
    const [chargement, setChargement] = useState(false);

    const charger = useCallback(async () => {
        if (!ferme) return;
        setChargement(true);
        const [{ data: j }, { data: l }] = await Promise.all([
            peutVoirArgent
                ? supabase
                      .from("accounting_journal")
                      .select("*")
                      .eq("farm_id", ferme.id)
                      .gte("entry_date", debut)
                      .lte("entry_date", fin)
                      .order("entry_date")
                : Promise.resolve({ data: null }),
            supabase
                .from("daily_logs")
                .select("*")
                .eq("farm_id", ferme.id)
                .gte("log_date", debut)
                .lte("log_date", fin),
        ]);
        setJournal((j as EcritureJournal[]) ?? []);
        setLogs((l as LogJournalier[]) ?? []);
        setChargement(false);
    }, [ferme, supabase, debut, fin, peutVoirArgent]);

    useEffect(() => {
        void charger();
    }, [charger]);

    const chiffres = useMemo(() => {
        let recettes = 0;
        let depenses = 0;
        for (const e of journal) {
            if (e.direction === "recette") recettes += Number(e.amount);
            else depenses += Number(e.amount);
        }
        const morts = logs.reduce(
            (s, l) => s + l.dead_morning + l.dead_evening,
            0
        );
        const oeufs = logs.reduce((s, l) => s + l.eggs_collected, 0);
        const aliment = logs.reduce((s, l) => s + Number(l.feed_kg || 0), 0);
        const { pleins } = {
            pleins: Math.floor(
                logs.reduce((s, l) => s + l.eggs_collected - l.eggs_broken, 0) /
                    (ferme?.eggs_per_tray ?? 30)
            ),
        };
        return {
            recettes,
            depenses,
            benefice: recettes - depenses,
            morts,
            oeufs,
            plateaux: pleins,
            alimentKg: aliment,
        };
    }, [journal, logs, ferme]);

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Bilans</h1>

            <div className="carte flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2">
                    {(["jour", "semaine", "mois"] as const).map((p) => (
                        <button
                            key={p}
                            onClick={() => setPeriode(p)}
                            className={`btn ${periode === p ? "btn-primaire" : "btn-secondaire"}`}
                        >
                            {p === "jour" ? "Jour" : p === "semaine" ? "Semaine" : "Mois"}
                        </button>
                    ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                    <input
                        type="date"
                        className="champ min-h-10!"
                        value={debut}
                        onChange={(e) => setDebut(e.target.value)}
                    />
                    <input
                        type="date"
                        className="champ min-h-10!"
                        value={fin}
                        onChange={(e) => setFin(e.target.value)}
                    />
                </div>
                <button onClick={charger} className="btn-primaire" disabled={chargement}>
                    {chargement ? "Calcul…" : "Actualiser le bilan"}
                </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
                <div className="carte">
                    <p className="etiquette">Morts</p>
                    <p className="text-xl font-bold">{chiffres.morts}</p>
                </div>
                <div className="carte">
                    <p className="etiquette">Œufs collectés</p>
                    <p className="text-xl font-bold">{chiffres.oeufs}</p>
                </div>
                <div className="carte">
                    <p className="etiquette">Plateaux</p>
                    <p className="text-xl font-bold">{chiffres.plateaux}</p>
                </div>
                <div className="carte">
                    <p className="etiquette">Aliment (kg)</p>
                    <p className="text-xl font-bold">
                        {Math.round(chiffres.alimentKg)}
                    </p>
                </div>
            </div>

            {peutVoirArgent ? (
                <div className="carte">
                    <h2 className="mb-2 font-bold">
                        Résultat {formatDate(debut)} → {formatDate(fin)}
                    </h2>
                    <dl className="flex flex-col gap-1 text-sm">
                        <div className="flex justify-between">
                            <dt className="text-slate-600">Recettes</dt>
                            <dd className="font-semibold text-green-700">
                                {formatMontant(chiffres.recettes)} F
                            </dd>
                        </div>
                        <div className="flex justify-between">
                            <dt className="text-slate-600">Dépenses</dt>
                            <dd className="font-semibold text-red-700">
                                {formatMontant(chiffres.depenses)} F
                            </dd>
                        </div>
                        <div className="flex justify-between border-t border-slate-200 pt-2">
                            <dt className="font-bold">Bénéfice net</dt>
                            <dd
                                className={`font-bold ${
                                    chiffres.benefice >= 0
                                        ? "text-green-700"
                                        : "text-red-700"
                                }`}
                            >
                                {formatMontant(chiffres.benefice)} F
                            </dd>
                        </div>
                    </dl>
                </div>
            ) : (
                <p className="carte text-sm text-slate-600">
                    Les chiffres financiers ne sont pas visibles avec votre rôle.
                </p>
            )}

            <p className="text-xs text-slate-500">
                Les bilans automatiques (commentaire IA, exports PDF) sont
                générés par les tâches planifiées — voir la section Pilotage.
            </p>
        </div>
    );
}
