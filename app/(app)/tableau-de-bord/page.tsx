"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import {
    AlertTriangle,
    BookOpen,
    Coins,
    Egg,
    HandCoins,
    Package,
    Sparkles,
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
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";

const ACTIONS = [
    { href: "/registre", label: "Registre", icon: BookOpen, teinte: "from-green-700 to-green-900" },
    { href: "/ventes", label: "Vendre", icon: HandCoins, teinte: "from-amber-500 to-amber-600" },
    { href: "/stock", label: "Aliment", icon: Package, teinte: "from-sky-600 to-sky-800" },
    { href: "/sante", label: "Soin", icon: Stethoscope, teinte: "from-rose-500 to-rose-700" },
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
    const aire = `${coords} ${w},${hauteur} 0,${hauteur}`;
    const gradId = useId().replace(/:/g, "");
    return (
        <svg
            viewBox={`0 0 ${w} ${hauteur}`}
            preserveAspectRatio="none"
            className="w-full"
            style={{ height: hauteur }}
        >
            <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={couleur} stopOpacity="0.35" />
                    <stop offset="100%" stopColor={couleur} stopOpacity="0.02" />
                </linearGradient>
            </defs>
            <polygon points={aire} fill={`url(#${gradId})`} />
            <polyline
                points={coords}
                fill="none"
                stroke={couleur}
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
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
    const [effectifPondeuses, setEffectifPondeuses] = useState(0);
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

        type Brut = {
            bs: Bande[] | null;
            logs: LogJournalier[] | null;
            jb: { balance: number }[] | null;
            st: StockVue[] | null;
            jmois: { direction: string; amount: number }[] | null;
            ventes: { id: string; total: number }[] | null;
            paiements: { sale_id: string; amount: number }[] | null;
            eff: { effectif_present: number; kind: string }[] | null;
            logs30: {
                log_date: string;
                eggs_collected: number;
                dead_morning: number;
                dead_evening: number;
            }[] | null;
        };
        const brut = await avecCache<Brut>(`tableau:${ferme.id}`, async () => {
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
                .select("effectif_present, kind")
                .eq("farm_id", ferme.id)
                .eq("status", "active"),
            supabase
                .from("daily_logs")
                .select("log_date, eggs_collected, dead_morning, dead_evening")
                .eq("farm_id", ferme.id)
                .gte("log_date", ilYA30Iso)
                .order("log_date"),
            ]);
            return { bs, logs, jb, st, jmois, ventes, paiements, eff, logs30 };
        });
        // Dernier recours hors-ligne : le miroir local IndexedDB
        // (base de données de l'appareil) quand aucune requête n'a
        // encore été mise en cache.
        let brutFinal = brut;
        if (!brutFinal) {
            const [
                bsM,
                logsM,
                jbM,
                stM,
                ventesM,
                paiementsM,
                effM,
                logs30M,
            ] = await Promise.all([
                miroirLire<Bande>("batches", ferme.id),
                miroirLire<LogJournalier & { log_date: string }>(
                    "daily_logs",
                    ferme.id
                ),
                miroirLire<{ balance: number; entry_date: string; direction?: string; amount?: number; created_at?: string }>(
                    "v_journal_balance",
                    ferme.id
                ),
                miroirLire<StockVue>("v_feed_stock", ferme.id),
                miroirLire<{ id: string; total: number; cancelled_at: string | null }>(
                    "sales",
                    ferme.id
                ),
                miroirLire<{ sale_id: string; amount: number }>(
                    "payments",
                    ferme.id
                ),
                miroirLire<{ effectif_present: number; kind: string; status?: string }>(
                    "v_batch_effectif",
                    ferme.id
                ),
                miroirLire<{
                    log_date: string;
                    eggs_collected: number;
                    dead_morning: number;
                    dead_evening: number;
                }>("daily_logs", ferme.id),
            ]);
            const jbTries = [...jbM].sort((a, b) =>
                (b.entry_date + (b.created_at ?? "")).localeCompare(
                    a.entry_date + (a.created_at ?? "")
                )
            );
            brutFinal = {
                bs: bsM.sort(
                    (a, b) =>
                        String(b.arrival_date).localeCompare(
                            String(a.arrival_date)
                        )
                ),
                logs: logsM.filter((l) => l.log_date === aujourdHuiISO()),
                jb: jbTries.length
                    ? [{ balance: jbTries[0].balance }]
                    : null,
                st: stM,
                jmois: peutVoirArgent
                    ? jbM.filter((e) => (e.entry_date ?? "") >= moisIso)
                          .map((e) => ({
                              direction: e.direction ?? "",
                              amount: Number(e.amount ?? 0),
                          }))
                    : null,
                ventes: ventesM
                    .filter((v) => !v.cancelled_at)
                    .map((v) => ({ id: v.id, total: v.total })),
                paiements: paiementsM,
                eff: effM.filter((e) => !e.status || e.status === "active"),
                logs30: logs30M.filter((l) => l.log_date >= ilYA30Iso),
            };
        }
        if (!brutFinal) {
            setChargement(false);
            return;
        }
        const { bs, logs, jb, st, jmois, ventes, paiements, eff, logs30 } = brutFinal;

        setBandes((bs ?? []) as Bande[]);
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
        const effs = (eff as { effectif_present: number; kind: string }[] | null) ?? [];
        setEffectifTotal(
            effs.reduce((s, e) => s + Number(e.effectif_present), 0)
        );
        setEffectifPondeuses(
            effs
                .filter((e) => e.kind === "pondeuses")
                .reduce((s, e) => s + Number(e.effectif_present), 0)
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

    // --- Indicateurs de performance ---
    const tauxPonte =
        effectifPondeuses > 0 ? (oeufsJour / effectifPondeuses) * 100 : null;
    const mortalitePct =
        effectifTotal > 0 ? (mortsJour / effectifTotal) * 100 : null;

    // Tendance : 7 derniers jours vs 7 précédents (séries 30 j triées)
    const somme = (arr: number[], debut: number, fin = arr.length) =>
        arr.slice(debut, fin).reduce((s, v) => s + v, 0);
    const deltaOeufs =
        serieOeufs.length >= 8
            ? somme(serieOeufs, -7) - somme(serieOeufs, -14, -7)
            : null;
    const deltaMorts =
        serieMorts.length >= 8
            ? somme(serieMorts, -7) - somme(serieMorts, -14, -7)
            : null;

    // Félicitations / bonnes nouvelles
    const felicitations: string[] = [];
    if (mortsJour === 0 && oeufsJour > 0) {
        felicitations.push("Aucune mortalité aujourd'hui, belle journée !");
    }
    if (tauxPonte !== null && tauxPonte >= 90) {
        felicitations.push(
            `Taux de ponte à ${tauxPonte.toFixed(0)} % — au-dessus de l'objectif (90 %).`
        );
    }
    if (autonomie !== null && autonomie >= 15) {
        felicitations.push("Stock d'aliment confortable pour plus de 15 jours.");
    }
    if (peutVoirArgent && recettesMois - depensesMois > 0) {
        felicitations.push("Mois profitable jusqu'ici, continuez ainsi !");
    }
    if (deltaOeufs !== null && deltaOeufs > 0 && oeufsJour > 0) {
        felicitations.push(
            `Production en hausse : +${deltaOeufs} œufs sur 7 jours vs la semaine précédente.`
        );
    }

    const maintenant = new Date();
    const dateFR = `${JOURS_FR[maintenant.getDay()]} ${maintenant.getDate()} ${MOIS_FR[maintenant.getMonth()]}`;
    const prenom = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0] ?? user?.email?.split("@")[0] ?? "";

    const kpis: {
        label: string;
        valeur: string;
        icon: React.ReactNode;
        chip: string;
        alerte?: boolean;
        sous?: string;
    }[] = [
        ...(peutVoirArgent
            ? [
                  {
                      label: "Solde de caisse",
                      valeur: `${formatMontant(caisse)} F`,
                      icon: <Wallet size={18} />,
                      chip: "bg-emerald-100 text-emerald-800",
                  },
                  {
                      label: "Recettes du mois",
                      valeur: `${formatMontant(recettesMois)} F`,
                      icon: <TrendingUp size={18} />,
                      chip: "bg-green-100 text-green-800",
                  },
                  {
                      label: "Dépenses du mois",
                      valeur: `${formatMontant(depensesMois)} F`,
                      icon: <Coins size={18} />,
                      chip: "bg-rose-100 text-rose-700",
                  },
              ]
            : []),
        {
            label: "Effectif",
            valeur: String(effectifTotal),
            icon: <Users size={18} />,
            chip: "bg-sky-100 text-sky-800",
        },
        {
            label: "Morts du jour",
            valeur: String(mortsJour),
            icon: <AlertTriangle size={18} />,
            chip: "bg-red-100 text-red-700",
            alerte: mortsJour > 0,
            sous:
                mortalitePct !== null
                    ? `${mortalitePct.toFixed(2)} % de l'effectif`
                    : undefined,
        },
        {
            label: "Œufs du jour",
            valeur: String(oeufsJour),
            icon: <Egg size={18} />,
            chip: "bg-amber-100 text-amber-800",
            sous:
                deltaOeufs !== null
                    ? `${deltaOeufs >= 0 ? "▲" : "▼"} ${Math.abs(deltaOeufs)} vs sem. préc.`
                    : undefined,
        },
        {
            label: "Taux de ponte",
            valeur: tauxPonte === null ? "—" : `${tauxPonte.toFixed(0)} %`,
            icon: <Sparkles size={18} />,
            chip: "bg-violet-100 text-violet-800",
            sous: "Objectif ≥ 90 %",
            alerte: tauxPonte !== null && tauxPonte < 80,
        },
        {
            label: "Plateaux du jour",
            valeur: String(plateauxJour),
            icon: <Egg size={18} />,
            chip: "bg-orange-100 text-orange-800",
        },
        ...(peutVoirArgent
            ? [
                  {
                      label: "Créances",
                      valeur: `${formatMontant(creances)} F`,
                      icon: <HandCoins size={18} />,
                      chip: "bg-orange-100 text-orange-800",
                  },
              ]
            : []),
        {
            label: "Autonomie aliment",
            valeur: autonomie === null ? "—" : `${Math.floor(autonomie)} j`,
            icon: <Package size={18} />,
            chip: "bg-lime-100 text-lime-800",
            alerte: autonomie !== null && autonomie < 5,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-green-900 via-green-800 to-emerald-900 p-5 text-white shadow-lg">
                <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber-400/20 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-14 -left-6 h-40 w-40 rounded-full bg-emerald-400/20 blur-2xl" />
                <div className="relative flex items-start justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold text-green-100 backdrop-blur">
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
                                En ligne
                            </span>
                            <span className="text-xs font-medium capitalize text-green-200/80">
                                {dateFR}
                            </span>
                        </div>
                        {prenom && (
                            <h1 className="mt-2 font-display text-3xl font-semibold">
                                Bonjour {prenom}
                            </h1>
                        )}
                        {ferme && (
                            <p className="mt-0.5 text-sm text-green-200/90">
                                {ferme.name}
                                {ferme.location ? ` · ${ferme.location}` : ""}
                            </p>
                        )}
                    </div>
                    <select
                        className="champ w-auto! min-h-10! shrink-0 border-white/20 bg-white/10 text-white backdrop-blur [&>option]:text-slate-800"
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
            </header>

            <div className="grid grid-cols-2 gap-3">
                {kpis.map((k) => (
                    <div
                        key={k.label}
                        className={`carte relative flex flex-col gap-1.5 overflow-hidden ${k.alerte ? "ring-2 ring-amber-400" : ""}`}
                    >
                        <span
                            className={`flex h-9 w-9 items-center justify-center rounded-xl ${k.chip}`}
                        >
                            {k.icon}
                        </span>
                        <span className="text-xs font-medium text-slate-500">
                            {k.label}
                        </span>
                        <span className="font-display text-2xl font-semibold text-slate-900">
                            {k.valeur}
                        </span>
                        {k.sous && (
                            <span
                                className={`text-[11px] font-medium ${
                                    k.sous.startsWith("▼")
                                        ? "text-red-700"
                                        : k.sous.startsWith("▲")
                                          ? "text-green-700"
                                          : "text-slate-500"
                                }`}
                            >
                                {k.sous}
                            </span>
                        )}
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-4 gap-2">
                {ACTIONS.map(({ href, label, icon: Icon, teinte }) => (
                    <Link
                        key={href}
                        href={href}
                        className="group flex flex-col items-center gap-1.5 rounded-2xl bg-white py-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 transition active:scale-95"
                    >
                        <span
                            className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${teinte} text-white shadow-sm transition group-active:scale-95`}
                        >
                            <Icon size={20} />
                        </span>
                        {label}
                    </Link>
                ))}
            </div>

            {felicitations.length > 0 && (
                <section className="carte border-amber-300 bg-amber-50/60">
                    <p className="etiquette mb-1 text-amber-700">
                        Bien joué
                    </p>
                    <ul className="flex flex-col gap-1">
                        {felicitations.slice(0, 3).map((f) => (
                            <li
                                key={f}
                                className="flex items-start gap-2 text-sm font-medium text-slate-700"
                            >
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                                {f}
                            </li>
                        ))}
                    </ul>
                </section>
            )}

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
                        <MiniCourbe points={serieOeufs} couleur="#b45309" />
                    </div>
                    <div className="carte">
                        <p className="mb-1 text-xs font-semibold text-slate-500">
                            Mortalité — 30 jours
                        </p>
                        <MiniCourbe points={serieMorts} couleur="#dc2626" />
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
