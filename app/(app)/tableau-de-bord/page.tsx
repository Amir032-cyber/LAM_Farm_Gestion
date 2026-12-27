"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Egg, Users, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import {
    ageEnSemaines,
    autonomieJours,
    formatKg,
    formatMontant,
    aujourdHuiISO,
    plateaux,
} from "@/lib/calculs";
import type { Bande, LogJournalier, StockVue } from "@/lib/types";

export default function TableauDeBord() {
    const { ferme, role, peutVoirArgent } = useFerme();
    const supabase = createClient();
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [bandeSel, setBandeSel] = useState<string>("toutes");
    const [aujourdhui, setAujourdhui] = useState<LogJournalier[]>([]);
    const [caisse, setCaisse] = useState<number | null>(null);
    const [stocks, setStocks] = useState<StockVue[]>([]);
    const [consoMoy, setConsoMoy] = useState(0);
    const [chargement, setChargement] = useState(true);

    const charger = useCallback(async () => {
        if (!ferme) return;
        setChargement(true);
        const [{ data: bs }, { data: logs }, { data: jb }, { data: st }] =
            await Promise.all([
                supabase
                    .from("batches")
                    .select("*")
                    .eq("farm_id", ferme.id)
                    .order("arrival_date", { ascending: false }),
                supabase
                    .from("daily_logs")
                    .select("*")
                    .eq("farm_id", ferme.id)
                    .eq("log_date", aujourdHuiISO()),
                peutVoirArgent
                    ? supabase
                          .from("v_journal_balance")
                          .select("balance, entry_date")
                          .eq("farm_id", ferme.id)
                          .order("entry_date", { ascending: false })
                          .order("created_at", { ascending: false })
                          .limit(1)
                    : Promise.resolve({ data: null }),
                supabase.from("v_feed_stock").select("*").eq("farm_id", ferme.id),
            ]);
        setBandes(bs ?? []);
        setAujourdhui(logs ?? []);
        const dernier = (jb as { balance: number }[] | null)?.[0];
        setCaisse(
            dernier
                ? dernier.balance
                : (ferme.opening_balance ?? 0)
        );
        setStocks((st as StockVue[] | null) ?? []);
        setChargement(false);
    }, [ferme, supabase, peutVoirArgent]);

    useEffect(() => {
        void charger();
    }, [charger]);

    // Consommation moyenne d'aliment sur 7 jours (toutes bandes)
    useEffect(() => {
        if (!ferme) return;
        const debut = new Date();
        debut.setDate(debut.getDate() - 7);
        const iso = debut.toISOString().slice(0, 10);
        supabase
            .from("daily_logs")
            .select("feed_kg")
            .eq("farm_id", ferme.id)
            .gte("log_date", iso)
            .then(({ data }) => {
                const total = (data ?? []).reduce(
                    (s, l) => s + Number(l.feed_kg || 0),
                    0
                );
                setConsoMoy(total / 7);
            });
    }, [ferme, supabase]);

    const actives = bandes.filter((b) => b.status === "active");
    const logsFiltrees =
        bandeSel === "toutes"
            ? aujourdhui
            : aujourdhui.filter((l) => l.batch_id === bandeSel);

    const mortsJour = logsFiltrees.reduce(
        (s, l) => s + l.dead_morning + l.dead_evening,
        0
    );
    const oeufsJour = logsFiltrees.reduce((s, l) => s + l.eggs_collected, 0);
    const { pleins: plateauxJour } = plateaux(
        oeufsJour,
        logsFiltrees.reduce((s, l) => s + l.eggs_broken, 0),
        ferme?.eggs_per_tray ?? 30
    );
    const effectifTotal = actives.length; // détail par bande ci-dessous

    const stockTotalKg = stocks.reduce((s, x) => s + Number(x.stock_kg || 0), 0);
    const autonomie = autonomieJours(stockTotalKg, consoMoy);

    const kpis: { label: string; valeur: string; icon: React.ReactNode }[] = [
        ...(peutVoirArgent
            ? [
                  {
                      label: "Caisse",
                      valeur: `${formatMontant(caisse)} F`,
                      icon: <Wallet size={20} />,
                  },
              ]
            : []),
        {
            label: "Bandes actives",
            valeur: String(effectifTotal),
            icon: <Users size={20} />,
        },
        { label: "Morts aujourd'hui", valeur: String(mortsJour), icon: <AlertTriangle size={20} /> },
        { label: "Plateaux du jour", valeur: String(plateauxJour), icon: <Egg size={20} /> },
        {
            label: "Stock aliment",
            valeur:
                autonomie === null
                    ? "—"
                    : `${Math.floor(autonomie)} j`,
            icon: <Egg size={20} />,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Tableau de bord</h1>
                <select
                    className="champ w-auto! min-h-10!"
                    value={bandeSel}
                    onChange={(e) => setBandeSel(e.target.value)}
                >
                    <option value="toutes">Toutes les bandes</option>
                    {bandes.map((b) => (
                        <option key={b.id} value={b.id}>
                            {b.code}
                        </option>
                    ))}
                </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
                {kpis.map((k) => (
                    <div key={k.label} className="carte flex flex-col gap-1">
                        <span className="flex items-center gap-1 text-slate-500">
                            {k.icon}
                            <span className="text-xs font-medium">{k.label}</span>
                        </span>
                        <span className="text-xl font-bold text-slate-900">
                            {k.valeur}
                        </span>
                    </div>
                ))}
            </div>

            <Link href="/registre" className="btn-primaire w-full">
                Saisir le registre du jour
            </Link>

            <section className="carte">
                <h2 className="mb-2 font-bold">Bandes</h2>
                {chargement ? (
                    <p className="text-slate-500">Chargement…</p>
                ) : actives.length === 0 ? (
                    <p className="text-slate-600">
                        Aucune bande active.{" "}
                        <Link href="/bandes" className="font-semibold text-green-700 underline">
                            Créer une bande
                        </Link>
                        .
                    </p>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {bandes.map((b) => {
                            const logs = aujourdhui.filter(
                                (l) => l.batch_id === b.id
                            );
                            const morts = logs.reduce(
                                (s, l) => s + l.dead_morning + l.dead_evening,
                                0
                            );
                            return (
                                <li
                                    key={b.id}
                                    className="flex items-center justify-between rounded-xl bg-slate-50 p-3"
                                >
                                    <div>
                                        <p className="font-semibold">
                                            {b.code}{" "}
                                            <span className="text-sm font-normal text-slate-500">
                                                {b.kind}
                                            </span>
                                        </p>
                                        <p className="text-sm text-slate-500">
                                            {ageEnSemaines(
                                                b.arrival_date,
                                                b.age_days_at_arrival
                                            )}
                                            {" sem."} · {b.initial_count} départ ·{" "}
                                            {b.status}
                                        </p>
                                    </div>
                                    <span
                                        className={`rounded-full px-2 py-1 text-xs font-bold ${
                                            morts > 0
                                                ? "bg-red-100 text-red-800"
                                                : "bg-green-100 text-green-800"
                                        }`}
                                    >
                                        {morts} mort(s)
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>

            {stocks.length > 0 && (
                <section className="carte">
                    <h2 className="mb-2 font-bold">Stock d'aliment</h2>
                    <ul className="flex flex-col gap-2">
                        {stocks.map((s) => {
                            const conso = consoMoy;
                            const aut = autonomieJours(
                                Number(s.stock_kg),
                                conso
                            );
                            const alerte =
                                aut !== null && aut < 5
                                    ? "bg-red-100 text-red-800"
                                    : aut !== null && aut < 10
                                      ? "bg-amber-100 text-amber-900"
                                      : "bg-green-100 text-green-800";
                            return (
                                <li
                                    key={s.feed_id}
                                    className="flex items-center justify-between rounded-xl bg-slate-50 p-3"
                                >
                                    <div>
                                        <p className="font-semibold">{s.name}</p>
                                        <p className="text-sm text-slate-500">
                                            {formatKg(Number(s.stock_kg))}
                                        </p>
                                    </div>
                                    <span
                                        className={`rounded-full px-2 py-1 text-xs font-bold ${alerte}`}
                                    >
                                        {aut === null
                                            ? "—"
                                            : `${Math.floor(aut)} j`}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            {role === "ouvrier" && (
                <p className="text-center text-xs text-slate-500">
                    Les montants et la comptabilité ne sont pas visibles avec
                    votre rôle.
                </p>
            )}
        </div>
    );
}
