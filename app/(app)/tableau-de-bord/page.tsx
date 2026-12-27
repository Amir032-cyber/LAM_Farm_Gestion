"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
    AlertTriangle,
    BookOpen,
    Egg,
    Package,
    Stethoscope,
    TrendingUp,
    Users,
    Wallet,
} from "lucide-react";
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

const ACTIONS = [
    { href: "/registre", label: "Registre", icon: BookOpen },
    { href: "/ventes", label: "Vendre", icon: TrendingUp },
    { href: "/stock", label: "Aliment", icon: Package },
    { href: "/sante", label: "Soin", icon: Stethoscope },
];

function MiniCourbe({
    points,
    couleur = "#2e6b4f",
    hauteur = 56,
}: {
    points: number[];
    couleur?: string;
    hauteur?: number;
}) {
    if (points.length < 2) {
        return (
            <div
                className="flex items-end justify-center rounded-lg bg-slate-50 text-xs text-slate-400"
                style={{ height: hauteur }}
            >
                Pas encore de données
            </div>
        );
    }
    const max = Math.max(...points, 1);
    const w = 100;
    const coords = points
        .map((p, i) => {
            const x = (i / (points.length - 1)) * w;
            const y = hauteur - (p / max) * (hauteur - 6) - 3;
            return `${x},${y}`;
        })
        .join(" ");
    return (
        <svg
            viewBox={`0 0 ${w} ${hauteur}`}
            preserveAspectRatio="none"
            className="w-full"
            style={{ height: hauteur }}
        >
            <polyline
                points={coords}
                fill="none"
                stroke={couleur}
                strokeWidth="1.6"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}

const JOURS_FR = [
    "dimanche",
    "lundi",
    "mardi",
    "mercredi",
    "jeudi",
    "vendredi",
    "samedi",
];
const MOIS_FR = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

export default function TableauDeBord() {
    const { ferme, role, user, peutVoirArgent } = useFerme();
    const supabase = createClient();
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [bandeSel, setBandeSel] = useState<string>("toutes");
    const [aujourdhui, setAujourdhui] = useState<LogJournalier[]>([]);
    const [caisse, setCaisse] = useState<number | null>(null);
    const [stocks, setStocks] = useState<StockVue[]>([]);
    const [consoMoy, setConsoMoy] = useState(0);
    const [chargement, setChargement] = useState(true);

    // Nouveaux KPIs
    const [recettesMois, setRecettesMois] = useState(0);
    const [depensesMois, setDepensesMois] = useState(0);
    const [creances, setCreances] = useState(0);
    const [effectifTotal, setEffectifTotal] = useState(0);
    const [serieOeufs, setSerieOeufs] = useState<number[]>([]);
    const [serieMorts, setSerieMorts] = useState<number[]>([]);

    const charger = useCallback(async () => {
        if (!ferme) return;
        setChargement(true);
        const debutMois = new Date();
        debutMois.setDate(1);
        const moisIso = debutMois.toISOString().slice(0, 10);
        const ilYA30 = new Date();
        ilYA30.setDate(ilYA30.getDate() - 30);
        const ilYA30Iso = ilYA30.toISOString().slice(0, 10);

        const [
            { data: bs },
            { data: logs },
            { data: jb },
            { data: st },
            { data: jmois },
            { data: ventes },
            { data: paiements },
            { data: eff },
            { data: logs30 },
        ] = await Promise.all([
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
            peutVoirArgent
                ? supabase
                      .from("v_journal_balance")
                      .select("direction, amount")
                      .eq("farm_id", ferme.id)
                      .gte("entry_date", moisIso)
                : Promise.resolve({ data: null }),
            supabase
                .from("sales")
                .select("id, total")
                .eq("farm_id", ferme.id)
                .is("cancelled_at", null),
            supabase
                .from("payments")
                .select("sale_id, amount")
                .eq("farm_id", ferme.id),
            supabase
                .from("v_batch_effectif")
                .select("effectif_present")
                .eq("farm_id", ferme.id)
                .eq("status", "active"),
            supabase
                .from("daily_logs")
                .select("log_date, eggs_collected, dead_morning, dead_evening")
                .eq("farm_id", ferme.id)
                .gte("log_date", ilYA30Iso)
                .order("log_date"),
        ]);

        setBandes(bs ?? []);
        setAujourdhui((logs ?? []) as LogJournalier[]);
        const dernier = (jb as { balance: number }[] | null)?.[0];
        setCaisse(dernier ? dernier.balance : (ferme.opening_balance ?? 0));
        setStocks((st as StockVue[] | null) ?? []);

        let rM = 0;
        let dM = 0;
        for (const e of (jmois as { direction: string; amount: number }[] | null) ?? []) {
            if (e.direction === "recette") rM += Number(e.amount);
            else dM += Number(e.amount);
        }
        setRecettesMois(rM);
        setDepensesMois(dM);

        const payeParVente = new Map<string, number>();
        for (const p of (paiements as { sale_id: string; amount: number }[] | null) ?? []) {
            payeParVente.set(p.sale_id, (payeParVente.get(p.sale_id) ?? 0) + Number(p.amount));
        }
        const reste = ((ventes as { id: string; total: number }[] | null) ?? []).reduce(
            (s, v) => s + Math.max(0, Number(v.total) - (payeParVente.get(v.id) ?? 0)),
            0
        );
        setCreances(reste);
        setEffectifTotal(
            ((eff as { effectif_present: number }[] | null) ?? []).reduce(
                (s, e) => s + Number(e.effectif_present),
                0
            )
        );

        // Séries 30 jours agrégées par date
        const parJour = new Map<string, { oeufs: number; morts: number }>();
        for (const l of (logs30 as {
            log_date: string;
            eggs_collected: number;
            dead_morning: number;
            dead_evening: number;
        }[] | null) ?? []) {
            const cur = parJour.get(l.log_date) ?? { oeufs: 0, morts: 0 };
            cur.oeufs += Number(l.eggs_collected || 0);
            cur.morts += Number(l.dead_morning || 0) + Number(l.dead_evening || 0);
            parJour.set(l.log_date, cur);
        }
        const joursTries = [...parJour.keys()].sort();
        setSerieOeufs(joursTries.map((j) => parJour.get(j)!.oeufs));
        setSerieMorts(joursTries.map((j) => parJour.get(j)!.morts));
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

    const stockTotalKg = stocks.reduce((s, x) => s + Number(x.stock_kg || 0), 0);
    const autonomie = autonomieJours(stockTotalKg, consoMoy);

    const maintenant = new Date();
    const dateFR = `${JOURS_FR[maintenant.getDay()]} ${maintenant.getDate()} ${MOIS_FR[maintenant.getMonth()]}`;
    const prenom = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0] ?? user?.email?.split("@")[0] ?? "";

    const kpis: { label: string; valeur: string; icon: React.ReactNode; alerte?: boolean }[] = [
        ...(peutVoirArgent
            ? [
                  {
                      label: "Solde de caisse",
                      valeur: `${formatMontant(caisse)} F`,
                      icon: <Wallet size={18} />,
                  },
                  {
                      label: "Recettes du mois",
                      valeur: `${formatMontant(recettesMois)} F`,
                      icon: <TrendingUp size={18} />,
                  },
                  {
                      label: "Dépenses du mois",
                      valeur: `${formatMontant(depensesMois)} F`,
                      icon: <Wallet size={18} />,
                  },
              ]
            : []),
        { label: "Effectif", valeur: String(effectifTotal), icon: <Users size={18} /> },
        { label: "Morts du jour", valeur: String(mortsJour), icon: <AlertTriangle size={18} />, alerte: mortsJour > 0 },
        { label: "Plateaux du jour", valeur: String(plateauxJour), icon: <Egg size={18} /> },
        ...(peutVoirArgent
            ? [
                  {
                      label: "Créances",
                      valeur: `${formatMontant(creances)} F`,
                      icon: <Wallet size={18} />,
                  },
              ]
            : []),
        {
            label: "Autonomie aliment",
            valeur: autonomie === null ? "—" : `${Math.floor(autonomie)} j`,
            icon: <Package size={18} />,
            alerte: autonomie !== null && autonomie < 5,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-end justify-between">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">
                            <span className="h-1.5 w-1.5 rounded-full bg-green-600" />
                            En ligne
                        </span>
                    </div>
                    <p className="mt-1 text-sm capitalize text-slate-500">{dateFR}</p>
                    {prenom && (
                        <h1 className="text-3xl font-semibold">Bonjour {prenom}</h1>
                    )}
                </div>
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
                    <div
                        key={k.label}
                        className={`carte flex flex-col gap-1 ${k.alerte ? "ring-2 ring-amber-400" : ""}`}
                    >
                        <span className="flex items-center gap-1 text-slate-500">
                            {k.icon}
                            <span className="text-xs font-medium">{k.label}</span>
                        </span>
                        <span className="font-display text-2xl font-semibold text-slate-900">
                            {k.valeur}
                        </span>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-4 gap-2">
                {ACTIONS.map(({ href, label, icon: Icon }) => (
                    <Link
                        key={href}
                        href={href}
                        className="flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 active:bg-green-50"
                    >
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-700 text-white">
                            <Icon size={20} />
                        </span>
                        {label}
                    </Link>
                ))}
            </div>

            <section className="carte">
                <h2 className="mb-1 font-bold">Bandes actives</h2>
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
                            const oeufsB = logs.reduce((s, l) => s + l.eggs_collected, 0);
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
                                            {oeufsB} œufs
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
                    <div className="mb-2 flex items-center justify-between">
                        <h2 className="font-bold">Aliment en stock</h2>
                        <Link href="/stock" className="text-sm font-semibold text-green-700">
                            Gérer →
                        </Link>
                    </div>
                    <div className="mb-2">
                        <div className="flex justify-between text-sm">
                            <span>{formatKg(stockTotalKg)}</span>
                            <span className="text-slate-500">
                                {autonomie === null
                                    ? "Autonomie : données insuffisantes"
                                    : `Autonomie : ${Math.floor(autonomie)} jours`}
                            </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
                            <div
                                className={`h-full rounded-full ${
                                    autonomie !== null && autonomie < 5
                                        ? "bg-red-500"
                                        : autonomie !== null && autonomie < 10
                                          ? "bg-amber-400"
                                          : "bg-green-600"
                                }`}
                                style={{
                                    width: `${Math.min(100, (autonomie ?? 0) * 10)}%`,
                                }}
                            />
                        </div>
                    </div>
                    <ul className="flex flex-col gap-2">
                        {stocks.map((s) => {
                            const aut = autonomieJours(
                                Number(s.stock_kg),
                                consoMoy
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

            {(serieOeufs.length > 1 || serieMorts.length > 1) && (
                <section className="grid grid-cols-2 gap-3">
                    <div className="carte">
                        <p className="mb-1 text-xs font-semibold text-slate-500">
                            Œufs collectés — 30 jours
                        </p>
                        <MiniCourbe points={serieOeufs} couleur="#2e6b4f" />
                    </div>
                    <div className="carte">
                        <p className="mb-1 text-xs font-semibold text-slate-500">
                            Mortalité — 30 jours
                        </p>
                        <MiniCourbe points={serieMorts} couleur="#b3402f" />
                    </div>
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
