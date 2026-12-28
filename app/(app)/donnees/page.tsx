"use client";

import { useCallback, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { aujourdHuiISO } from "@/lib/calculs";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { miroirLire, TABLES_MIROIR } from "@/lib/horsligne/miroir";
/** Télécharge une feuille Excel (.xlsx) avec ligne de totaux en formules. */
function telechargerXLSX(
    nomFichier: string,
    feuille: string,
    entetes: string[],
    lignes: unknown[][],
    colonnesTotal: number[] = []
) {
    const wb = XLSX.utils.book_new();
    const aoa: unknown[][] = [entetes, ...lignes];
    if (lignes.length > 0 && colonnesTotal.length > 0) {
        const derniere = lignes.length + 1;
        aoa.push(
            entetes.map((_, i) => {
                if (i === 0) return "TOTAL";
                if (!colonnesTotal.includes(i)) return "";
                const col = XLSX.utils.encode_col(i);
                return {
                    t: "n" as const,
                    f: `SUM(${col}2:${col}${derniere})`,
                    z: "#,##0",
                };
            })
        );
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = entetes.map((h) => ({ wch: Math.min(32, Math.max(10, h.length + 4)) }));
    XLSX.utils.book_append_sheet(wb, ws, feuille);
    XLSX.writeFile(wb, `${nomFichier}.xlsx`);
}
import type { Bande, ProduitVente } from "@/lib/types";

// ---------------------------------------------------------------------
// Connecteurs Excel / Access : import de fichiers .xlsx/.xls/.csv et
// export de la base vers Excel. Access exporte en CSV/Excel — le fichier
// est lu ici, puis chaque ligne passe par les mêmes fonctions sécurisées
// que la saisie manuelle (RPC + file hors-ligne).
// ---------------------------------------------------------------------

type CibleImport = "journal" | "ventes" | "registre";

interface Mapping {
    date: string;
    label: string;
    category: string;
    direction: string;
    amount: string;
    product: string;
    quantity: string;
    unit_price: string;
    amount_paid: string;
    customer: string;
    batch: string;
    payment: string;
    dead_morning: string;
    dead_evening: string;
    feed_kg: string;
    water_l: string;
    eggs_collected: string;
    eggs_broken: string;
    note: string;
}

const CHAMPS_VIDES: Mapping = {
    date: "",
    label: "",
    category: "",
    direction: "",
    amount: "",
    product: "",
    quantity: "",
    unit_price: "",
    amount_paid: "",
    customer: "",
    batch: "",
    payment: "",
    dead_morning: "",
    dead_evening: "",
    feed_kg: "",
    water_l: "",
    eggs_collected: "",
    eggs_broken: "",
    note: "",
};

const CHAMPS_CIBLE: Record<CibleImport, (keyof Mapping)[]> = {
    journal: [
        "date",
        "label",
        "category",
        "direction",
        "amount",
        "batch",
        "payment",
        "note",
    ],
    ventes: [
        "date",
        "product",
        "quantity",
        "unit_price",
        "amount_paid",
        "customer",
        "batch",
        "payment",
    ],
    registre: [
        "batch",
        "date",
        "dead_morning",
        "dead_evening",
        "feed_kg",
        "water_l",
        "eggs_collected",
        "eggs_broken",
        "note",
    ],
};

const LABELS_CHAMPS: Record<keyof Mapping, string> = {
    date: "Date *",
    label: "Libellé *",
    category: "Catégorie",
    direction: "Sens (recette/dépense)",
    amount: "Montant *",
    product: "Produit *",
    quantity: "Quantité *",
    unit_price: "Prix unitaire *",
    amount_paid: "Montant payé",
    customer: "Client",
    batch: "Bande",
    payment: "Paiement",
    dead_morning: "Morts matin",
    dead_evening: "Morts soir",
    feed_kg: "Aliment (kg)",
    water_l: "Eau (L)",
    eggs_collected: "Œufs collectés",
    eggs_broken: "Œufs cassés",
    note: "Note",
};

// Mots-clés pour deviner la colonne correspondante dans le fichier.
const MOTS_CLES: Record<keyof Mapping, string[]> = {
    date: ["date", "jour", "day", "entry_date", "sale_date", "log_date"],
    label: ["libelle", "libellé", "label", "designation", "désignation", "motif", "objet", "description"],
    category: ["categorie", "catégorie", "category", "type_depense", "type"],
    direction: ["sens", "direction", "type", "recette", "depense", "dépense"],
    amount: ["montant", "amount", "total", "somme"],
    product: ["produit", "product", "article", "article_libelle", "designation_produit"],
    quantity: ["quantite", "quantité", "quantity", "qte", "nbr", "nombre"],
    unit_price: ["prix", "price", "pu", "prix_unitaire", "unit_price", "tarif"],
    amount_paid: ["paye", "payé", "amount_paid", "regle", "réglé", "encaisse"],
    customer: ["client", "customer", "acheteur", "nom_client"],
    batch: ["bande", "batch", "code_bande", "lot"],
    payment: ["paiement", "payment", "mode", "moyen", "payment_method"],
    dead_morning: ["morts_matin", "dead_morning", "mortalite_matin", "morts am"],
    dead_evening: ["morts_soir", "dead_evening", "mortalite_soir", "morts pm"],
    feed_kg: ["aliment_kg", "feed_kg", "alimentation", "nourriture", "alimento"],
    water_l: ["eau", "water", "water_l", "litres", "litres_eau"],
    eggs_collected: ["oeufs", "œufs", "eggs", "oeufs_collectes", "eggs_collected", "ponte"],
    eggs_broken: ["casses", "cassés", "broken", "eggs_broken", "oeufs_casses"],
    note: ["note", "observation", "commentaire", "remarque", "notes"],
};

function normaliser(s: string) {
    return s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

/** Devine les colonnes du fichier à partir de leurs en-têtes. */
function devinerMapping(entetes: string[]): Mapping {
    const m = { ...CHAMPS_VIDES };
    const normalises = entetes.map(normaliser);
    for (const champ of Object.keys(MOTS_CLES) as (keyof Mapping)[]) {
        const mots = MOTS_CLES[champ];
        const idx = normalises.findIndex((h) =>
            mots.some((mot) => h === mot || h.includes(mot))
        );
        if (idx >= 0) m[champ] = entetes[idx];
    }
    return m;
}

/** Convertit une date Excel (numéro de série) ou texte FR/ISO en ISO. */
function versISO(v: unknown): string | null {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") {
        // Série Excel : jours depuis le 1899-12-30
        const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
        return d.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
    if (m) {
        const an = m[3].length === 2 ? `20${m[3]}` : m[3];
        return `${an}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function nombre(v: unknown): number {
    if (v === null || v === undefined || v === "") return 0;
    if (typeof v === "number") return v;
    const n = parseFloat(
        String(v).replace(/\s/g, "").replace(",", ".").replace(/[^\d.\-]/g, "")
    );
    return isNaN(n) ? 0 : n;
}

function texte(v: unknown): string {
    return v === null || v === undefined ? "" : String(v).trim();
}

function directionDe(v: unknown): "recette" | "depense" {
    const s = normaliser(texte(v));
    if (/recette|revenu|vente|encaisse|entree|entree/.test(s)) return "recette";
    if (/depense|charge|sortie|dep/.test(s)) return "depense";
    // Montant positif → recette par défaut pour le journal importé
    return nombre(v) >= 0 ? "recette" : "depense";
}

const METHODES_VALIDES = new Set([
    "especes",
    "mobile_money",
    "virement",
    "cheque",
    "depot_banque",
    "livraison",
]);

function methodeDe(v: unknown): string {
    const s = normaliser(texte(v));
    if (s.includes("mobile") || s.includes("orange") || s.includes("moov"))
        return "mobile_money";
    if (s.includes("virement") || s.includes("banque") || s.includes("bank"))
        return s.includes("depot") ? "depot_banque" : "virement";
    if (s.includes("cheque") || s.includes("chèque")) return "cheque";
    return "especes";
}

export default function Donnees() {
    const { ferme, role, user } = useFerme();
    const supabase = createClient();
    const fichierRef = useRef<HTMLInputElement>(null);

    // ---------- Export ----------
    const [exportMsg, setExportMsg] = useState<string | null>(null);
    const [exportErr, setExportErr] = useState<string | null>(null);

    const exporter = useCallback(
        async (quoi: "journal" | "ventes" | "registre" | "stock" | "sante") => {
            if (!ferme) return;
            setExportErr(null);
            setExportMsg(null);
            try {
                if (quoi === "journal") {
                    const { data, error } = await supabase
                        .from("v_journal_balance")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("entry_date", { ascending: false })
                        .limit(5000);
                    if (error) throw error;
                    const lignes = ((data ?? []) as Record<string, unknown>[]).map(
                        (e) => [
                            e.entry_date,
                            e.label,
                            e.category,
                            e.direction === "recette" ? "Recette" : "Dépense",
                            e.direction === "recette"
                                ? e.amount
                                : -Number(e.amount),
                            e.payment_method,
                            e.batch_id ?? "",
                        ]
                    );
                    telechargerXLSX(
                        `journal-${ferme.name}`,
                        "Journal",
                        [
                            "Date",
                            "Libellé",
                            "Catégorie",
                            "Type",
                            "Montant (+ recette / − dépense)",
                            "Paiement",
                            "Bande ID",
                        ],
                        lignes,
                        [4]
                    );
                } else if (quoi === "ventes") {
                    const { data: v, error } = await supabase
                        .from("sales")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .is("cancelled_at", null)
                        .order("sale_date", { ascending: false })
                        .limit(5000);
                    if (error) throw error;
                    const { data: p } = await supabase
                        .from("payments")
                        .select("sale_id, amount")
                        .eq("farm_id", ferme.id);
                    const paye = new Map<string, number>();
                    for (const x of p ?? [])
                        paye.set(
                            x.sale_id,
                            (paye.get(x.sale_id) ?? 0) + Number(x.amount)
                        );
                    telechargerXLSX(
                        `ventes-${ferme.name}`,
                        "Ventes",
                        [
                            "Date",
                            "Produit",
                            "Quantité",
                            "Prix unitaire",
                            "Total",
                            "Encaissé",
                            "Reste dû",
                        ],
                        ((v ?? []) as Record<string, unknown>[]).map((x) => [
                            x.sale_date,
                            x.product,
                            x.quantity,
                            x.unit_price,
                            x.total,
                            paye.get(x.id as string) ?? 0,
                            Math.max(
                                0,
                                Number(x.total) -
                                    (paye.get(x.id as string) ?? 0)
                            ),
                        ]),
                        [4, 5, 6]
                    );
                } else if (quoi === "registre") {
                    const { data, error } = await supabase
                        .from("daily_logs")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("log_date", { ascending: false })
                        .limit(5000);
                    if (error) throw error;
                    telechargerXLSX(
                        `registre-${ferme.name}`,
                        "Registre",
                        [
                            "Date",
                            "Bande ID",
                            "Morts matin",
                            "Morts soir",
                            "Aliment kg",
                            "Eau L",
                            "Œufs collectés",
                            "Œufs cassés",
                            "Taux de ponte %",
                            "Note",
                        ],
                        ((data ?? []) as Record<string, unknown>[]).map(
                            (l) => [
                                l.log_date,
                                l.batch_id,
                                l.dead_morning,
                                l.dead_evening,
                                l.feed_kg,
                                l.water_l,
                                l.eggs_collected,
                                l.eggs_broken,
                                l.laying_rate,
                                l.note,
                            ]
                        ),
                        [2, 3, 4, 5, 6, 7, 8]
                    );
                } else if (quoi === "stock") {
                    const { data, error } = await supabase
                        .from("v_feed_stock")
                        .select("*")
                        .eq("farm_id", ferme.id);
                    if (error) throw error;
                    telechargerXLSX(
                        `stock-${ferme.name}`,
                        "Stock",
                        ["Aliment", "Stock (kg)", "Sac (kg)", "Jours restants"],
                        ((data ?? []) as Record<string, unknown>[]).map(
                            (s) => [
                                s.name,
                                s.stock_kg,
                                s.bag_weight_kg,
                                s.days_left,
                            ]
                        ),
                        [1]
                    );
                } else {
                    const { data, error } = await supabase
                        .from("health_logs")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("done_at", { ascending: false })
                        .limit(5000);
                    if (error) throw error;
                    telechargerXLSX(
                        `sante-${ferme.name}`,
                        "Santé",
                        [
                            "Date",
                            "Type",
                            "Produit",
                            "Lot",
                            "Quantité",
                            "Retrait jusqu'au",
                            "Coût",
                            "Notes",
                        ],
                        ((data ?? []) as Record<string, unknown>[]).map(
                            (h) => [
                                h.done_at,
                                h.kind,
                                h.product,
                                h.lot_number,
                                h.quantity,
                                h.withdrawal_until,
                                h.cost,
                                h.notes,
                            ]
                        ),
                        [6]
                    );
                }
                setExportMsg("Fichier Excel/CSV téléchargé.");
            } catch (e) {
                setExportErr(
                    e instanceof Error
                        ? e.message
                        : "Export impossible. Vérifiez la connexion."
                );
            }
        },
        [ferme, supabase]
    );

    // ---------- Classeur Excel complet (multi-feuilles + formules) ----------
    const exporterClasseur = useCallback(async () => {
        if (!ferme) return;
        setExportErr(null);
        setExportMsg(null);
        setProgression("Préparation du classeur Excel…");
        try {
            const [{ data: journal }, { data: ventes }, { data: paiements }, { data: logs }, { data: stock }, { data: sante }, { data: bandes }] =
                await Promise.all([
                    supabase
                        .from("v_journal_balance")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("entry_date", { ascending: false })
                        .limit(5000),
                    supabase
                        .from("sales")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .is("cancelled_at", null)
                        .order("sale_date", { ascending: false })
                        .limit(5000),
                    supabase
                        .from("payments")
                        .select("sale_id, amount")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("daily_logs")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("log_date", { ascending: false })
                        .limit(5000),
                    supabase
                        .from("v_feed_stock")
                        .select("*")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("health_logs")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("done_at", { ascending: false })
                        .limit(5000),
                    supabase
                        .from("batches")
                        .select("id, code")
                        .eq("farm_id", ferme.id),
                ]);
            if (journal === null || ventes === null)
                throw new Error("Données incomplètes");

            const wb = XLSX.utils.book_new();
            const codeBande = new Map(
                (bandes ?? []).map((b) => [b.id as string, b.code as string])
            );
            const fmt = "#,##0";
            const nf = (f: string) => ({ t: "n" as const, f });
            const payeParVente = new Map<string, number>();
            for (const p of paiements ?? [])
                payeParVente.set(
                    p.sale_id,
                    (payeParVente.get(p.sale_id) ?? 0) + Number(p.amount)
                );

            // ----- Feuille Journal (montants signés + total) -----
            const jr = (journal ?? []) as Record<string, unknown>[];
            const ja: unknown[][] = [
                [
                    "Date",
                    "Libellé",
                    "Catégorie",
                    "Type",
                    "Montant",
                    "Signé (+ recette / − dépense)",
                    "Paiement",
                    "Bande",
                ],
            ];
            jr.forEach((e, i) => {
                const r = i + 2;
                ja.push([
                    e.entry_date,
                    e.label,
                    e.category,
                    e.direction === "recette" ? "Recette" : "Dépense",
                    { t: "n", v: Number(e.amount), z: fmt },
                    nf(`IF(D${r}="Recette",E${r},-E${r})`),
                    e.payment_method,
                    e.batch_id
                        ? (codeBande.get(e.batch_id as string) ?? "")
                        : "",
                ]);
            });
            const jLast = jr.length + 1;
            ja.push([
                "",
                "",
                "",
                "",
                "",
                { t: "n", f: `SUM(F2:F${jLast})`, z: fmt },
                "",
                "",
            ]);
            const wj = XLSX.utils.aoa_to_sheet(ja);
            wj["!cols"] = [
                { wch: 11 },
                { wch: 34 },
                { wch: 18 },
                { wch: 9 },
                { wch: 12 },
                { wch: 22 },
                { wch: 14 },
                { wch: 8 },
            ];
            XLSX.utils.book_append_sheet(wb, wj, "Journal");

            // ----- Feuille Ventes (total = qté × PU, reste = total − payé) -----
            const vr = (ventes ?? []) as Record<string, unknown>[];
            const va: unknown[][] = [
                [
                    "Date",
                    "Produit",
                    "Quantité",
                    "Prix unitaire",
                    "Total",
                    "Encaissé",
                    "Reste dû",
                    "Client",
                ],
            ];
            vr.forEach((x, i) => {
                const r = i + 2;
                const paye = payeParVente.get(x.id as string) ?? 0;
                va.push([
                    x.sale_date,
                    x.product,
                    Number(x.quantity),
                    { t: "n", v: Number(x.unit_price), z: fmt },
                    nf(`C${r}*D${r}`),
                    { t: "n", v: paye, z: fmt },
                    nf(`E${r}-F${r}`),
                    x.customer_id ?? "",
                ]);
            });
            const vLast = vr.length + 1;
            va.push([
                "",
                `=${vr.length} ventes`,
                "",
                "",
                { t: "n", f: `SUM(E2:E${vLast})`, z: fmt },
                { t: "n", f: `SUM(F2:F${vLast})`, z: fmt },
                { t: "n", f: `SUM(G2:G${vLast})`, z: fmt },
                "",
            ]);
            const wv = XLSX.utils.aoa_to_sheet(va);
            wv["!cols"] = [
                { wch: 11 },
                { wch: 22 },
                { wch: 9 },
                { wch: 12 },
                { wch: 12 },
                { wch: 12 },
                { wch: 12 },
                { wch: 22 },
            ];
            XLSX.utils.book_append_sheet(wb, wv, "Ventes");

            // ----- Feuille Registre (morts total calculé) -----
            const lr = (logs ?? []) as Record<string, unknown>[];
            const la: unknown[][] = [
                [
                    "Date",
                    "Bande",
                    "Morts matin",
                    "Morts soir",
                    "Morts total",
                    "Aliment (kg)",
                    "Eau (L)",
                    "Œufs collectés",
                    "Œufs cassés",
                    "Taux de ponte %",
                    "Note",
                ],
            ];
            lr.forEach((l, i) => {
                const r = i + 2;
                la.push([
                    l.log_date,
                    codeBande.get(l.batch_id as string) ?? "",
                    Number(l.dead_morning ?? 0),
                    Number(l.dead_evening ?? 0),
                    nf(`C${r}+D${r}`),
                    Number(l.feed_kg ?? 0),
                    Number(l.water_l ?? 0),
                    Number(l.eggs_collected ?? 0),
                    Number(l.eggs_broken ?? 0),
                    Number(l.laying_rate ?? 0),
                    l.note ?? "",
                ]);
            });
            const lLast = lr.length + 1;
            la.push([
                "",
                "TOTAL",
                { t: "n", f: `SUM(C2:C${lLast})`, z: "0" },
                { t: "n", f: `SUM(D2:D${lLast})`, z: "0" },
                { t: "n", f: `SUM(E2:E${lLast})`, z: "0" },
                { t: "n", f: `SUM(F2:F${lLast})`, z: "0" },
                { t: "n", f: `SUM(G2:G${lLast})`, z: "0" },
                { t: "n", f: `SUM(H2:H${lLast})`, z: "0" },
                { t: "n", f: `SUM(I2:I${lLast})`, z: "0" },
                "",
                "",
            ]);
            const wl = XLSX.utils.aoa_to_sheet(la);
            wl["!cols"] = [
                { wch: 11 },
                { wch: 8 },
                { wch: 11 },
                { wch: 11 },
                { wch: 11 },
                { wch: 11 },
                { wch: 8 },
                { wch: 13 },
                { wch: 11 },
                { wch: 13 },
                { wch: 30 },
            ];
            XLSX.utils.book_append_sheet(wb, wl, "Registre");

            // ----- Feuille Stock (jours restants = stock / sac) -----
            const sr = (stock ?? []) as Record<string, unknown>[];
            const sa: unknown[][] = [
                ["Aliment", "Stock (kg)", "Sac (kg)", "Jours restants"],
            ];
            sr.forEach((s, i) => {
                const r = i + 2;
                sa.push([
                    s.name,
                    { t: "n", v: Number(s.stock_kg), z: "0.0" },
                    { t: "n", v: Number(s.bag_weight_kg), z: "0.0" },
                    nf(`IF(C${r}>0,B${r}/C${r},"")`),
                ]);
            });
            const ws = XLSX.utils.aoa_to_sheet(sa);
            ws["!cols"] = [{ wch: 26 }, { wch: 11 }, { wch: 10 }, { wch: 14 }];
            XLSX.utils.book_append_sheet(wb, ws, "Stock");

            // ----- Feuille Santé -----
            const ha: unknown[][] = [
                [
                    "Date",
                    "Type",
                    "Produit",
                    "Lot",
                    "Quantité",
                    "Retrait jusqu'au",
                    "Coût",
                    "Bande",
                    "Notes",
                ],
            ];
            for (const h of (sante ?? []) as Record<string, unknown>[])
                ha.push([
                    h.done_at,
                    h.kind,
                    h.product,
                    h.lot_number,
                    h.quantity,
                    h.withdrawal_until,
                    { t: "n", v: Number(h.cost ?? 0), z: fmt },
                    codeBande.get(h.batch_id as string) ?? "",
                    h.notes,
                ]);
            const wh = XLSX.utils.aoa_to_sheet(ha);
            wh["!cols"] = [
                { wch: 11 },
                { wch: 12 },
                { wch: 22 },
                { wch: 10 },
                { wch: 10 },
                { wch: 16 },
                { wch: 10 },
                { wch: 8 },
                { wch: 30 },
            ];
            XLSX.utils.book_append_sheet(wb, wh, "Santé");

            // ----- Feuille Synthèse (renvoie vers les autres feuilles) -----
            const sa2: unknown[][] = [
                ["AVICULTPRO — SYNTHÈSE", ""],
                [],
                ["Indicateur", "Valeur"],
                [
                    "Recettes totales (FCFA)",
                    { t: "n", f: `SUM(Journal!F2:F${jLast})`, z: fmt },
                ],
                [
                    "Dépenses totales (FCFA)",
                    {
                        t: "n",
                        f: `-SUMIF(Journal!D2:D${jLast},"Dépense",Journal!E2:E${jLast})`,
                        z: fmt,
                    },
                ],
                [
                    "Solde du journal (FCFA)",
                    { t: "n", f: `SUM(Journal!F2:F${jLast})`, z: fmt },
                ],
                [
                    "Chiffre d'affaires ventes (FCFA)",
                    { t: "n", f: `SUM(Ventes!E2:E${vLast})`, z: fmt },
                ],
                [
                    "Encaissé sur ventes (FCFA)",
                    { t: "n", f: `SUM(Ventes!F2:F${vLast})`, z: fmt },
                ],
                [
                    "Reste dû clients (FCFA)",
                    { t: "n", f: `SUM(Ventes!G2:G${vLast})`, z: fmt },
                ],
                [
                    "Œufs collectés",
                    { t: "n", f: `SUM(Registre!H2:H${lLast})`, z: "0" },
                ],
                [
                    "Morts enregistrés",
                    { t: "n", f: `SUM(Registre!E2:E${lLast})`, z: "0" },
                ],
                [
                    "Aliment distribué (kg)",
                    { t: "n", f: `SUM(Registre!F2:F${lLast})`, z: "0.0" },
                ],
            ];
            const wy = XLSX.utils.aoa_to_sheet(sa2);
            wy["!cols"] = [{ wch: 34 }, { wch: 18 }];
            XLSX.utils.book_append_sheet(wb, wy, "Synthèse");

            XLSX.writeFile(wb, `AvicultPro-${ferme.name}-classeur.xlsx`);
            setExportMsg(
                "Classeur Excel téléchargé : onglets Journal, Ventes, Registre, Stock, Santé et Synthèse avec formules."
            );
        } catch (e) {
            setExportErr(
                e instanceof Error
                    ? e.message
                    : "Export impossible. Vérifiez la connexion."
            );
        } finally {
            setProgression(null);
        }
    }, [ferme, supabase]);

    // ---------- Sauvegarde locale (miroir IndexedDB) ----------
    const exporterMiroir = useCallback(async () => {
        if (!ferme) return;
        setExportErr(null);
        setExportMsg(null);
        try {
            const wb = XLSX.utils.book_new();
            let total = 0;
            for (const table of TABLES_MIROIR) {
                const rows = await miroirLire<Record<string, unknown>>(
                    table,
                    ferme.id
                );
                total += rows.length;
                if (rows.length === 0) continue;
                const cols = [
                    ...new Set(rows.flatMap((r) => Object.keys(r))),
                ].sort();
                const ws = XLSX.utils.aoa_to_sheet([
                    cols,
                    ...rows.map((r) =>
                        cols.map((c) => {
                            const v = r[c];
                            return v !== null && typeof v === "object"
                                ? JSON.stringify(v)
                                : v;
                        })
                    ),
                ]);
                ws["!cols"] = cols.map((c) => ({ wch: 16 }));
                XLSX.utils.book_append_sheet(
                    wb,
                    ws,
                    table.slice(0, 31)
                );
            }
            XLSX.writeFile(
                wb,
                `AvicultPro-${ferme.name}-sauvegarde-locale.xlsx`
            );
            setExportMsg(
                total === 0
                    ? "Le miroir local est vide : ouvrez l'app en ligne une fois pour synchroniser, puis réessayez."
                    : `Sauvegarde locale exportée : ${total} lignes dans ${wb.SheetNames.length} onglets.`
            );
        } catch (e) {
            setExportErr(
                e instanceof Error ? e.message : "Export impossible."
            );
        }
    }, [ferme]);

    // ---------- Import ----------
    const [classeur, setClasseur] = useState<XLSX.WorkBook | null>(null);
    const [feuille, setFeuille] = useState<string>("");
    const [entetes, setEntetes] = useState<string[]>([]);
    const [lignesBrutes, setLignesBrutes] = useState<unknown[][]>([]);
    const [cible, setCible] = useState<CibleImport>("journal");
    const [mapping, setMapping] = useState<Mapping>(CHAMPS_VIDES);
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [produits, setProduits] = useState<ProduitVente[]>([]);
    const [progression, setProgression] = useState<string | null>(null);
    const [resultat, setResultat] = useState<{
        ok: number;
        erreurs: string[];
    } | null>(null);

    async function chargerFichier(f: File) {
        setResultat(null);
        setProgression("Lecture du fichier…");
        try {
            const buf = await f.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            setClasseur(wb);
            const premiere = wb.SheetNames[0];
            setFeuille(premiere);
            analyserFeuille(wb, premiere);
            // Données de référence pour résoudre bandes/produits
            if (ferme) {
                const [{ data: bs }, { data: ps }] = await Promise.all([
                    supabase
                        .from("batches")
                        .select("*")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("products")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .eq("active", true),
                ]);
                setBandes((bs as Bande[]) ?? []);
                setProduits((ps as ProduitVente[]) ?? []);
            }
        } catch {
            setExportErr("Fichier illisible. Utilisez .xlsx, .xls ou .csv.");
        } finally {
            setProgression(null);
        }
    }

    function analyserFeuille(wb: XLSX.WorkBook, nom: string) {
        const ws = wb.Sheets[nom];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            defval: "",
        });
        // La première ligne non vide = en-têtes
        const enteteIdx = rows.findIndex((r) =>
            r.some((c) => texte(c) !== "")
        );
        const ent = (rows[enteteIdx] ?? []).map((c) => texte(c));
        setEntetes(ent);
        setLignesBrutes(rows.slice(enteteIdx + 1));
        setMapping(devinerMapping(ent));
        setFeuille(nom);
    }

    function valeurLigne(
        ligne: unknown[],
        champ: keyof Mapping
    ): unknown {
        const col = mapping[champ];
        if (!col) return "";
        const idx = entetes.indexOf(col);
        return idx >= 0 ? ligne[idx] : "";
    }

    async function lancerImport() {
        if (!ferme || !user || lignesBrutes.length === 0) return;
        setResultat(null);
        const erreurs: string[] = [];
        let ok = 0;
        let i = 0;
        for (const ligne of lignesBrutes) {
            i++;
            if (!ligne.some((c) => texte(c) !== "")) continue;
            setProgression(`Ligne ${i}/${lignesBrutes.length}…`);
            const r = await importerLigne(ligne);
            if (r === null) ok++;
            else erreurs.push(`Ligne ${i} : ${r}`);
        }
        setResultat({ ok, erreurs: erreurs.slice(0, 20) });
        setProgression(null);
    }

    /** Retourne null si la ligne est importée (ou mise en file), sinon l'erreur. */
    async function importerLigne(ligne: unknown[]): Promise<string | null> {
        const opId = crypto.randomUUID();
        const date = versISO(valeurLigne(ligne, "date")) ?? aujourdHuiISO();
        const bandeTexte = texte(valeurLigne(ligne, "batch"));
        const bande = bandes.find(
            (b) =>
                b.id === bandeTexte ||
                normaliser(b.code) === normaliser(bandeTexte)
        );
        const paiement = methodeDe(valeurLigne(ligne, "payment"));

        if (cible === "journal") {
            const label = texte(valeurLigne(ligne, "label"));
            const montant = nombre(valeurLigne(ligne, "amount"));
            if (!label || montant <= 0)
                return "libellé ou montant manquant/invalide";
            const direction =
                mapping.direction && texte(valeurLigne(ligne, "direction"))
                    ? directionDe(valeurLigne(ligne, "direction"))
                    : montant >= 0
                      ? "recette"
                      : "depense";
            const r = await envoyerOuFile({
                userId: user!.id,
                farmId: ferme!.id,
                type: "expense",
                opId,
                payload: {
                    date,
                    label,
                    category: texte(valeurLigne(ligne, "category")) || "divers",
                    direction,
                    amount: Math.abs(montant),
                    payment_method: METHODES_VALIDES.has(paiement)
                        ? paiement
                        : "especes",
                    batch_id: bande?.id ?? null,
                },
                enLigne: () =>
                    supabase.rpc("record_journal_entry", {
                        p_op: opId,
                        p_farm: ferme!.id,
                        p_date: date,
                        p_label: label,
                        p_category:
                            texte(valeurLigne(ligne, "category")) || "divers",
                        p_direction: direction,
                        p_amount: Math.abs(montant),
                        p_method: METHODES_VALIDES.has(paiement)
                            ? paiement
                            : "especes",
                        p_batch: bande?.id ?? null,
                        p_attachment: null,
                    }),
            });
            return r.statut === "erreur" ? (r.erreur ?? "refusé") : null;
        }

        if (cible === "ventes") {
            const produitTexte = texte(valeurLigne(ligne, "product"));
            const qte = nombre(valeurLigne(ligne, "quantity"));
            const prix = nombre(valeurLigne(ligne, "unit_price"));
            if (!produitTexte || qte <= 0 || prix <= 0)
                return "produit, quantité ou prix manquant/invalide";
            const produit = produits.find(
                (p) =>
                    normaliser(p.slug) === normaliser(produitTexte) ||
                    normaliser(p.label) === normaliser(produitTexte)
            );
            const total = qte * prix;
            const paye =
                mapping.amount_paid &&
                texte(valeurLigne(ligne, "amount_paid")) !== ""
                    ? nombre(valeurLigne(ligne, "amount_paid"))
                    : total;
            const r = await envoyerOuFile({
                userId: user!.id,
                farmId: ferme!.id,
                type: "sale",
                opId,
                payload: {
                    customer_name:
                        texte(valeurLigne(ligne, "customer")) || null,
                    batch_id: bande?.id ?? null,
                    date,
                    product: produit?.slug ?? produitTexte,
                    quantity: qte,
                    unit_price: prix,
                    amount_paid: Math.min(paye, total),
                    payment_method: METHODES_VALIDES.has(paiement)
                        ? paiement
                        : "especes",
                },
                enLigne: () =>
                    supabase.rpc("record_sale", {
                        p_op: opId,
                        p_farm: ferme!.id,
                        p_customer: null,
                        p_batch: bande?.id ?? null,
                        p_date: date,
                        p_product: produit?.slug ?? produitTexte,
                        p_qty: qte,
                        p_price: prix,
                        p_paid: Math.min(paye, total),
                        p_due: null,
                        p_method: METHODES_VALIDES.has(paiement)
                            ? paiement
                            : "especes",
                    }),
            });
            return r.statut === "erreur" ? (r.erreur ?? "refusé") : null;
        }

        // cible === "registre"
        if (!bande) return "bande introuvable (code à préciser exactement)";
        const oeufs = nombre(valeurLigne(ligne, "eggs_collected"));
        const r = await envoyerOuFile({
            userId: user!.id,
            farmId: ferme!.id,
            type: "daily_log",
            opId,
            payload: {
                batch_id: bande.id,
                log_date: date,
                dead_morning: nombre(valeurLigne(ligne, "dead_morning")),
                dead_evening: nombre(valeurLigne(ligne, "dead_evening")),
                feed_kg: nombre(valeurLigne(ligne, "feed_kg")),
                water_l:
                    mapping.water_l &&
                    texte(valeurLigne(ligne, "water_l")) !== ""
                        ? nombre(valeurLigne(ligne, "water_l"))
                        : null,
                eggs_collected: oeufs,
                eggs_broken: nombre(valeurLigne(ligne, "eggs_broken")),
                note: texte(valeurLigne(ligne, "note")) || null,
            },
            enLigne: () =>
                supabase.rpc("upsert_daily_log", {
                    p_op: opId,
                    p_farm: ferme!.id,
                    p_batch: bande.id,
                    p_date: date,
                    p_dead_morning: nombre(valeurLigne(ligne, "dead_morning")),
                    p_dead_evening: nombre(valeurLigne(ligne, "dead_evening")),
                    p_feed_id: null,
                    p_feed_kg: nombre(valeurLigne(ligne, "feed_kg")),
                    p_water_l:
                        mapping.water_l &&
                        texte(valeurLigne(ligne, "water_l")) !== ""
                            ? nombre(valeurLigne(ligne, "water_l"))
                            : null,
                    p_eggs_collected: oeufs,
                    p_eggs_broken: nombre(valeurLigne(ligne, "eggs_broken")),
                    p_note: texte(valeurLigne(ligne, "note")) || null,
                }),
        });
        return r.statut === "erreur" ? (r.erreur ?? "refusé") : null;
    }

    const apercu = lignesBrutes.filter((l) => l.some((c) => texte(c) !== "")).slice(0, 5);
    const nbLignes = lignesBrutes.filter((l) =>
        l.some((c) => texte(c) !== "")
    ).length;

    if (!ferme) return null;
    const peutImporter = role !== "ouvrier";

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Données — Excel &amp; Access</h1>
            <p className="text-sm text-slate-500">
                Exportez votre base vers Excel, ou importez un fichier
                .xlsx / .csv (y compris un export Access) : chaque ligne
                passe par les mêmes contrôles que la saisie manuelle et est
                gardée hors-ligne si besoin.
            </p>

            {/* ---------- EXPORT ---------- */}
            <section className="carte">
                <h2 className="mb-2 font-bold">Exporter vers Excel</h2>
                <button
                    onClick={() => void exporterClasseur()}
                    className="btn-primaire mb-3 w-full"
                >
                    ⬇ Classeur Excel complet — 6 onglets avec formules
                </button>
                <p className="mb-2 text-xs text-slate-500">
                    Le classeur contient Journal, Ventes, Registre, Stock,
                    Santé et une Synthèse : les totaux, soldes et restes dus
                    sont des <b>vraies formules Excel</b> — modifiez une
                    cellule et tout se recalcule.
                </p>
                <button
                    onClick={() => void exporterMiroir()}
                    className="btn-secondaire mb-3 w-full"
                    title="Télécharge la copie locale IndexedDB de toutes les données — fonctionne même hors-ligne"
                >
                    💾 Sauvegarde locale complète (toutes les tables, hors-ligne)
                </button>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {(
                        [
                            ["journal", "Journal (argent)"],
                            ["ventes", "Ventes"],
                            ["registre", "Registre journalier"],
                            ["stock", "Stock aliment"],
                            ["sante", "Santé"],
                        ] as const
                    ).map(([q, l]) => (
                        <button
                            key={q}
                            onClick={() => void exporter(q)}
                            className="btn-secondaire"
                        >
                            ⬇ {l}
                        </button>
                    ))}
                </div>
                {exportMsg && (
                    <p className="mt-2 text-sm font-medium text-green-700">
                        {exportMsg}
                    </p>
                )}
                {exportErr && (
                    <p className="mt-2 rounded-xl bg-red-50 p-2 text-sm font-medium text-red-700">
                        {exportErr}
                    </p>
                )}
            </section>

            {/* ---------- IMPORT ---------- */}
            <section className="carte flex flex-col gap-3">
                <h2 className="font-bold">Importer depuis Excel / Access</h2>
                {!peutImporter ? (
                    <p className="text-sm text-slate-500">
                        Votre rôle ne permet pas l&apos;import.
                    </p>
                ) : (
                    <>
                        <input
                            ref={fichierRef}
                            type="file"
                            accept=".xlsx,.xls,.csv"
                            className="hidden"
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void chargerFichier(f);
                                e.target.value = "";
                            }}
                        />
                        <button
                            onClick={() => fichierRef.current?.click()}
                            className="btn-secondaire"
                        >
                            📂 Choisir un fichier (.xlsx, .xls, .csv)
                        </button>

                        {classeur && (
                            <>
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">Feuille</span>
                                    <select
                                        className="champ"
                                        value={feuille}
                                        onChange={(e) =>
                                            analyserFeuille(
                                                classeur,
                                                e.target.value
                                            )
                                        }
                                    >
                                        {classeur.SheetNames.map((n) => (
                                            <option key={n} value={n}>
                                                {n}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">
                                        Importer dans
                                    </span>
                                    <select
                                        className="champ"
                                        value={cible}
                                        onChange={(e) =>
                                            setCible(
                                                e.target.value as CibleImport
                                            )
                                        }
                                    >
                                        <option value="journal">
                                            Journal (recettes / dépenses)
                                        </option>
                                        <option value="ventes">
                                            Ventes
                                        </option>
                                        <option value="registre">
                                            Registre journalier
                                        </option>
                                    </select>
                                </label>

                                <p className="text-xs font-semibold text-slate-600">
                                    Colonnes du fichier → champs
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    {CHAMPS_CIBLE[cible].map((champ) => (
                                        <label
                                            key={champ}
                                            className="flex flex-col gap-0.5"
                                        >
                                            <span className="text-[11px] text-slate-500">
                                                {LABELS_CHAMPS[champ]}
                                            </span>
                                            <select
                                                className="champ min-h-9! px-2! text-xs!"
                                                value={mapping[champ]}
                                                onChange={(e) =>
                                                    setMapping((m) => ({
                                                        ...m,
                                                        [champ]:
                                                            e.target.value,
                                                    }))
                                                }
                                            >
                                                <option value="">
                                                    — ignorer —
                                                </option>
                                                {entetes.map((h) => (
                                                    <option key={h} value={h}>
                                                        {h || "(vide)"}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    ))}
                                </div>

                                {apercu.length > 0 && (
                                    <div className="overflow-x-auto">
                                        <p className="mb-1 text-xs font-semibold text-slate-600">
                                            Aperçu ({nbLignes} lignes)
                                        </p>
                                        <table className="w-full min-w-[480px] text-[11px]">
                                            <thead>
                                                <tr className="border-b border-slate-200 text-left text-slate-500">
                                                    {entetes.map((h, i) => (
                                                        <th
                                                            key={i}
                                                            className="py-1 pr-2"
                                                        >
                                                            {h || `Col. ${i + 1}`}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {apercu.map((l, i) => (
                                                    <tr
                                                        key={i}
                                                        className="border-b border-slate-100"
                                                    >
                                                        {entetes.map(
                                                            (_, j) => (
                                                                <td
                                                                    key={j}
                                                                    className="max-w-32 truncate py-1 pr-2"
                                                                >
                                                                    {texte(
                                                                        l[j]
                                                                    )}
                                                                </td>
                                                            )
                                                        )}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                {progression && (
                                    <p className="text-sm font-medium text-sky-700">
                                        {progression}
                                    </p>
                                )}
                                {resultat && (
                                    <div className="rounded-xl bg-slate-50 p-3 text-sm">
                                        <p className="font-bold text-green-700">
                                            {resultat.ok} ligne(s) importée(s)
                                        </p>
                                        {resultat.erreurs.length > 0 && (
                                            <ul className="mt-1 list-inside list-disc text-red-700">
                                                {resultat.erreurs.map(
                                                    (e, i) => (
                                                        <li key={i}>{e}</li>
                                                    )
                                                )}
                                                {nbLignes -
                                                    resultat.ok -
                                                    resultat.erreurs.length >
                                                    0 && (
                                                    <li>
                                                        … et d&apos;autres
                                                        erreurs
                                                    </li>
                                                )}
                                            </ul>
                                        )}
                                    </div>
                                )}

                                <button
                                    onClick={() => void lancerImport()}
                                    disabled={!progression || nbLignes === 0}
                                    className="btn-primaire"
                                >
                                    {progression
                                        ? "Import en cours…"
                                        : `Importer ${nbLignes} ligne(s)`}
                                </button>
                                <p className="text-[11px] text-slate-400">
                                    Les lignes passent par les mêmes fonctions
                                    que la saisie : prix et totaux sont
                                    recalculés côté serveur, et si vous êtes
                                    hors-ligne elles sont mises en file
                                    d&apos;attente.
                                </p>
                            </>
                        )}
                    </>
                )}
            </section>
        </div>
    );
}
