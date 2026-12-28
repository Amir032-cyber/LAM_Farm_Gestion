"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate, formatMontant } from "@/lib/calculs";
import { miroirLire } from "@/lib/horsligne/miroir";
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
    const [effPondeuses, setEffPondeuses] = useState(0);
    const [effTotal, setEffTotal] = useState(0);
    const [chargement, setChargement] = useState(false);
    const [bilanIA, setBilanIA] = useState<{ envoi: boolean; texte: string | null; erreur: boolean }>({
        envoi: false,
        texte: null,
        erreur: false,
    });

    const charger = useCallback(async () => {
        if (!ferme) return;
        setChargement(true);
        // Hors-ligne : tout vient du miroir local IndexedDB.
        if (!navigator.onLine) {
            const [jM, lM, efM] = await Promise.all([
                peutVoirArgent
                    ? miroirLire<EcritureJournal>(
                          "accounting_journal",
                          ferme.id
                      )
                    : Promise.resolve([]),
                miroirLire<LogJournalier>("daily_logs", ferme.id),
                miroirLire<{
                    effectif_present: number;
                    kind: string;
                    status?: string;
                }>("v_batch_effectif", ferme.id),
            ]);
            setJournal(
                jM
                    .filter(
                        (e) => e.entry_date >= debut && e.entry_date <= fin
                    )
                    .sort((a, b) =>
                        a.entry_date.localeCompare(b.entry_date)
                    )
            );
            setLogs(
                lM.filter(
                    (l) => l.log_date >= debut && l.log_date <= fin
                )
            );
            const effs = efM.filter(
                (e) => !e.status || e.status === "active"
            );
            setEffPondeuses(
                effs
                    .filter((e) => e.kind === "pondeuses")
                    .reduce((s, e) => s + Number(e.effectif_present), 0)
            );
            setEffTotal(
                effs.reduce((s, e) => s + Number(e.effectif_present), 0)
            );
            setChargement(false);
            return;
        }
        const [{ data: j }, { data: l }, { data: ef }] = await Promise.all([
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
            supabase
                .from("v_batch_effectif")
                .select("effectif_present, kind")
                .eq("farm_id", ferme.id)
                .eq("status", "active"),
        ]);
        setJournal((j as EcritureJournal[]) ?? []);
        setLogs((l as LogJournalier[]) ?? []);
        const effs = (ef as { effectif_present: number; kind: string }[] | null) ?? [];
        setEffPondeuses(
            effs
                .filter((e) => e.kind === "pondeuses")
                .reduce((s, e) => s + Number(e.effectif_present), 0)
        );
        setEffTotal(
            effs.reduce((s, e) => s + Number(e.effectif_present), 0)
        );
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
        const nbJours = Math.max(
            1,
            Math.round(
                (new Date(fin).getTime() - new Date(debut).getTime()) /
                    86400000
            ) + 1
        );
        const joursAvecLogs = new Set(logs.map((l) => l.log_date)).size;
        const basePonte = effPondeuses * Math.max(1, joursAvecLogs);
        const tauxPonte =
            effPondeuses > 0 && oeufs > 0
                ? (oeufs / basePonte) * 100
                : null;
        return {
            recettes,
            depenses,
            benefice: recettes - depenses,
            morts,
            oeufs,
            plateaux: pleins,
            alimentKg: aliment,
            nbJours,
            tauxPonte,
            mortalitePct:
                effTotal > 0 ? (morts / effTotal) * 100 : null,
            grammesParOeuf:
                oeufs > 0 ? Math.round((aliment * 1000) / oeufs) : null,
        };
    }, [journal, logs, ferme, debut, fin, effPondeuses, effTotal]);

    async function demanderBilanIA() {
        if (!ferme) return;
        setBilanIA({ envoi: true, texte: null, erreur: false });
        try {
            const res = await fetch("/api/assistant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    farm_id: ferme.id,
                    message: `Fais-moi le bilan de la période du ${debut} au ${fin} : mortalité, œufs, finances, stock et conseils pratiques.`,
                }),
            });
            const data = (await res.json().catch(() => null)) as {
                message?: string;
            } | null;
            setBilanIA({
                envoi: false,
                texte: data?.message ?? "Pas de réponse de Avicult IA.",
                erreur: !data?.message,
            });
        } catch {
            setBilanIA({
                envoi: false,
                texte: "Avicult IA est injoignable. Réessayez plus tard.",
                erreur: true,
            });
        }
    }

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

            <section className="carte">
                <h2 className="mb-3 font-bold">Performance d'élevage</h2>
                <dl className="flex flex-col gap-3 text-sm">
                    <div>
                        <div className="mb-1 flex justify-between">
                            <dt className="text-slate-600">Taux de ponte moyen</dt>
                            <dd className="font-bold">
                                {chiffres.tauxPonte === null
                                    ? "—"
                                    : `${chiffres.tauxPonte.toFixed(1)} %`}
                            </dd>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                            <div
                                className={`h-full rounded-full ${
                                    chiffres.tauxPonte !== null &&
                                    chiffres.tauxPonte >= 90
                                        ? "bg-green-700"
                                        : chiffres.tauxPonte !== null &&
                                            chiffres.tauxPonte >= 80
                                          ? "bg-amber-400"
                                          : "bg-red-600"
                                }`}
                                style={{
                                    width: `${Math.min(100, chiffres.tauxPonte ?? 0)}%`,
                                }}
                            />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                            Référence pondeuses : 85–95 %. Objectif : ≥ 90 %.
                        </p>
                    </div>
                    <div>
                        <div className="mb-1 flex justify-between">
                            <dt className="text-slate-600">
                                Mortalité sur la période
                            </dt>
                            <dd className="font-bold">
                                {chiffres.mortalitePct === null
                                    ? "—"
                                    : `${chiffres.mortalitePct.toFixed(2)} %`}
                            </dd>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                            <div
                                className={`h-full rounded-full ${
                                    chiffres.mortalitePct !== null &&
                                    chiffres.mortalitePct <= 1
                                        ? "bg-green-700"
                                        : chiffres.mortalitePct !== null &&
                                            chiffres.mortalitePct <= 3
                                          ? "bg-amber-400"
                                          : "bg-red-600"
                                }`}
                                style={{
                                    width: `${Math.min(
                                        100,
                                        (chiffres.mortalitePct ?? 0) * 10
                                    )}%`,
                                }}
                            />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                            Vigilance au-delà de 1 % de l'effectif par période.
                        </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-slate-50 p-3">
                            <dt className="etiquette">Aliment / œuf</dt>
                            <dd className="text-lg font-bold">
                                {chiffres.grammesParOeuf === null
                                    ? "—"
                                    : `${chiffres.grammesParOeuf} g`}
                            </dd>
                            <p className="text-xs text-slate-500">
                                Référence : 110–130 g
                            </p>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3">
                            <dt className="etiquette">Durée</dt>
                            <dd className="text-lg font-bold">
                                {chiffres.nbJours} j
                            </dd>
                            <p className="text-xs text-slate-500">
                                {formatDate(debut)} → {formatDate(fin)}
                            </p>
                        </div>
                    </div>
                </dl>
            </section>

            <section className="carte">
                <div className="mb-2 flex items-center justify-between">
                    <div>
                        <h2 className="font-bold">Bilan commenté par Avicult IA</h2>
                        <p className="text-xs text-slate-500">
                            Analyse IA des chiffres de la période — indicative,
                            pas un avis vétérinaire.
                        </p>
                    </div>
                    <button
                        onClick={demanderBilanIA}
                        disabled={bilanIA.envoi}
                        className="btn-primaire min-h-10! shrink-0 px-4! text-sm"
                    >
                        {bilanIA.envoi ? "Analyse…" : "Générer"}
                    </button>
                </div>
                {bilanIA.texte && (
                    <p
                        className={`whitespace-pre-line rounded-xl p-3 text-sm ${
                            bilanIA.erreur
                                ? "bg-red-50 text-red-800"
                                : "bg-green-50 text-green-900"
                        }`}
                    >
                        {bilanIA.texte}
                    </p>
                )}
            </section>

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
