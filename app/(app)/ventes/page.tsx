"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate, formatMontant, aujourdHuiISO } from "@/lib/calculs";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { miroirLire } from "@/lib/horsligne/miroir";
import { avecCache } from "@/lib/horsligne/cache";
import { telechargerCSV } from "@/lib/export";
import type { Bande, ProduitVente, Vente } from "@/lib/types";

/** Produits proposés à la première utilisation — le propriétaire les ajuste ensuite. */
const PRODUITS_DEFAUT: {
    slug: string;
    label: string;
    unit_label: string;
    kind: ProduitVente["kind"];
    default_price: number;
    sort_order: number;
}[] = [
    { slug: "plateaux_oeufs", label: "Plateau d'œufs (30)", unit_label: "plateau", kind: "oeufs", default_price: 2600, sort_order: 1 },
    { slug: "oeufs_comptant", label: "Œufs au comptant", unit_label: "pièce", kind: "oeufs", default_price: 100, sort_order: 2 },
    { slug: "oeufs_blancs", label: "Œufs blancs", unit_label: "plateau", kind: "oeufs", default_price: 2600, sort_order: 3 },
    { slug: "oeufs_rouges", label: "Œufs rouges", unit_label: "plateau", kind: "oeufs", default_price: 2800, sort_order: 4 },
    { slug: "oeufs_casses", label: "Œufs cassés", unit_label: "kg", kind: "oeufs", default_price: 500, sort_order: 5 },
    { slug: "volailles", label: "Volailles", unit_label: "tête", kind: "volaille", default_price: 2500, sort_order: 6 },
    { slug: "poulets_reformes", label: "Poulets réformés", unit_label: "tête", kind: "volaille", default_price: 2000, sort_order: 7 },
    { slug: "fientes", label: "Fientes", unit_label: "sac", kind: "fumier", default_price: 4000, sort_order: 8 },
    { slug: "autres", label: "Autre", unit_label: "unité", kind: "autre", default_price: 0, sort_order: 9 },
];

const LABELS: Record<string, string> = {
    plateaux_oeufs: "Plateaux d'œufs",
    oeufs_comptant: "Œufs au comptant",
    oeufs_blancs: "Œufs blancs",
    oeufs_rouges: "Œufs rouges",
    oeufs_casses: "Œufs cassés",
    volailles: "Volailles",
    volailles_vives: "Volailles",
    poulets_reformes: "Poulets réformés",
    fumier: "Fientes",
    fientes: "Fientes",
    autres: "Autre",
};

export default function Ventes() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const [ventes, setVentes] = useState<Vente[]>([]);
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [produits, setProduits] = useState<ProduitVente[]>([]);
    const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
    const [encaisse, setEncaisse] = useState<Map<string, number>>(new Map());
    const [methodes, setMethodes] = useState<Map<string, string>>(new Map());
    const [form, setForm] = useState({
        product: "plateaux_oeufs",
        quantity: "",
        unit_price: "",
        amount_paid: "",
        payment_method: "especes",
        date: aujourdHuiISO(),
        customer_id: "",
        customer_name: "",
        batch_id: "",
    });
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);
    const [preuve, setPreuve] = useState<File | null>(null);

    const peutEcrire =
        role === "proprietaire" ||
        role === "gestionnaire" ||
        role === "comptable";

    const charger = useCallback(async () => {
        if (!ferme) return;
        type CacheVentes = {
            vs: Vente[];
            bs: Bande[];
            cs: { id: string; name: string }[];
            ps: {
                sale_id: string;
                amount: number;
                payment_method: string;
            }[];
            pr: ProduitVente[];
        };
        let d = await avecCache<CacheVentes>(`ventes:${ferme.id}`, async () => {
            const [{ data: vs }, { data: bs }, { data: cs }, { data: ps }, { data: pr }] =
                await Promise.all([
                    supabase
                        .from("sales")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .is("cancelled_at", null)
                        .order("sale_date", { ascending: false })
                        .limit(100),
                    supabase
                        .from("batches")
                        .select("id, code")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("customers")
                        .select("id, name")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("payments")
                        .select("sale_id, amount, payment_method")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("products")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .eq("active", true)
                        .order("sort_order"),
                ]);
            return {
                vs: (vs as Vente[]) ?? [],
                bs: (bs as Bande[]) ?? [],
                cs: (cs as { id: string; name: string }[]) ?? [],
                ps: (ps as CacheVentes["ps"]) ?? [],
                pr: (pr as ProduitVente[]) ?? [],
            };
        });
        // Repli hors-ligne : miroir local IndexedDB quand rien n'est
        // encore en cache (première ouverture sans réseau).
        if (!d) {
            const [vsM, bsM, csM, psM, prM] = await Promise.all([
                miroirLire<Vente>("sales", ferme.id),
                miroirLire<Bande>("batches", ferme.id),
                miroirLire<{ id: string; name: string }>(
                    "customers",
                    ferme.id
                ),
                miroirLire<CacheVentes["ps"][number]>(
                    "payments",
                    ferme.id
                ),
                miroirLire<ProduitVente>("products", ferme.id),
            ]);
            d = {
                vs: vsM
                    .filter((v) => !v.cancelled_at)
                    .sort((a, b) =>
                        String(b.sale_date).localeCompare(
                            String(a.sale_date)
                        )
                    )
                    .slice(0, 100),
                bs: bsM,
                cs: csM,
                ps: psM,
                pr: prM
                    .filter((p) => p.active !== false)
                    .sort(
                        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
                    ),
            };
        }
        if (!d) return;
        const { vs, bs, cs, ps, pr } = d;
        setVentes(vs);
        setBandes(bs);
        setClients(cs);
        const m = new Map<string, number>();
        const meth = new Map<string, string>();
        for (const p of ps) {
            m.set(p.sale_id, (m.get(p.sale_id) ?? 0) + Number(p.amount));
            meth.set(p.sale_id, p.payment_method);
        }
        setEncaisse(m);
        setMethodes(meth);

        // Première utilisation : proposer les produits standards
        // (en ligne uniquement — nécessite une écriture).
        let listeProduits = pr;
        if (listeProduits.length === 0 && peutEcrire && navigator.onLine) {
            await supabase.from("products").insert(
                PRODUITS_DEFAUT.map((p) => ({ ...p, farm_id: ferme.id }))
            );
            const { data: pr2 } = await supabase
                .from("products")
                .select("*")
                .eq("farm_id", ferme.id)
                .eq("active", true)
                .order("sort_order");
            listeProduits = (pr2 as ProduitVente[]) ?? [];
            setProduits(listeProduits);
        } else {
            setProduits(listeProduits);
        }
        if (
            listeProduits.length > 0 &&
            !listeProduits.some((p) => p.slug === form.product)
        ) {
            const premier = listeProduits[0];
            setForm((f) => ({
                ...f,
                product: premier.slug,
                unit_price: String(premier.default_price || ""),
            }));
        }
    }, [ferme, supabase, peutEcrire]);

    useEffect(() => {
        void charger();
    }, [charger]);

    const total = (Number(form.quantity) || 0) * (Number(form.unit_price) || 0);
    const paye = form.amount_paid === "" ? total : Number(form.amount_paid) || 0;
    const resteDu = Math.max(0, total - paye);
    const totalACreancer = ventes.reduce(
        (s, v) => s + Math.max(0, Number(v.total) - (encaisse.get(v.id) ?? 0)),
        0
    );

    async function vendre(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        const qte = Number(form.quantity);
        const prix = Number(form.unit_price);
        const paye = form.amount_paid === "" ? total : Number(form.amount_paid);
        if (!qte || !prix || paye < 0 || paye > total) {
            setErreur("Quantité, prix et montant reçu invalides.");
            return;
        }

        const opId = crypto.randomUUID();
        setEnvoi(true);
        try {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) throw new Error("Session expirée, reconnectez-vous.");

            // Résolution du client : seulement en ligne (sinon le nom est
            // conservé dans la file et le client sera créé à l'envoi).
            let customerId = form.customer_id || null;
            let customerName: string | null = null;
            if (!customerId && form.customer_name.trim()) {
                customerName = form.customer_name.trim();
                if (navigator.onLine) {
                    const { data: exist } = await supabase
                        .from("customers")
                        .select("id")
                        .eq("farm_id", ferme.id)
                        .eq("name", customerName)
                        .maybeSingle();
                    if (exist) {
                        customerId = exist.id;
                    } else {
                        const { data: cree } = await supabase
                            .from("customers")
                            .insert({ farm_id: ferme.id, name: customerName })
                            .select("id")
                            .single();
                        customerId = cree?.id ?? null;
                    }
                }
            }

            const r = await envoyerOuFile({
                userId: user.id,
                farmId: ferme.id,
                type: "sale",
                opId,
                payload: {
                    customer_id: customerId,
                    customer_name: customerName,
                    batch_id: form.batch_id || null,
                    date: form.date,
                    product: form.product,
                    quantity: qte,
                    unit_price: prix,
                    amount_paid: paye,
                    payment_method: form.payment_method,
                },
                enLigne: () =>
                    supabase.rpc("record_sale", {
                        p_op: opId,
                        p_farm: ferme.id,
                        p_customer: customerId,
                        p_batch: form.batch_id || null,
                        p_date: form.date,
                        p_product: form.product,
                        p_qty: qte,
                        p_price: prix,
                        p_paid: paye,
                        p_due: null,
                        p_method: form.payment_method,
                    }),
            });
            if (r.statut === "erreur") throw new Error(r.erreur);

            // Photo de preuve : seulement si la vente est déjà en ligne
            // (le stockage exige le réseau).
            if (r.statut === "envoye" && preuve) {
                const ext =
                    preuve.name.split(".").pop()?.toLowerCase() || "jpg";
                const chemin = `${ferme.id}/ventes/${opId}.${ext}`;
                const { error: upErr } = await supabase.storage
                    .from("preuves")
                    .upload(chemin, preuve, {
                        contentType: preuve.type || "image/jpeg",
                    });
                if (upErr) throw upErr;
                await supabase
                    .from("sales")
                    .update({ attachment_path: chemin })
                    .eq("id", opId);
            }

            const reste = total - paye;
            setMsg(
                r.statut === "file"
                    ? "Hors ligne : vente gardée, sera envoyée automatiquement."
                    : reste > 0
                      ? `Vente enregistrée. Créance : ${formatMontant(reste)} F.`
                      : "Vente encaissée."
            );
            setForm((f) => ({
                ...f,
                quantity: "",
                unit_price: "",
                amount_paid: "",
                customer_name: "",
            }));
            setPreuve(null);
            if (r.statut === "envoye") void charger();
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Vente impossible.");
        } finally {
            setEnvoi(false);
        }
    }

    const METHODES: Record<string, string> = {
        especes: "Espèces",
        mobile_money: "Mobile money",
        virement: "Virement",
        cheque: "Chèque",
        depot_banque: "Dépôt banque",
    };

    function echapper(s: string) {
        return s
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    async function imprimerRecu(v: Vente) {
        if (!ferme) return;
        let signatureUrl = "";
        if (ferme.signature_path) {
            const { data } = await supabase.storage
                .from("signatures")
                .createSignedUrl(ferme.signature_path, 3600);
            signatureUrl = data?.signedUrl ?? "";
        }
        const produit =
            produits.find((p) => p.slug === v.product)?.label ??
            LABELS[v.product] ??
            v.product;
        const client = clients.find((c) => c.id === v.customer_id)?.name;
        const paye = encaisse.get(v.id) ?? 0;
        const reste = Math.max(0, Number(v.total) - paye);
        const unite =
            produits.find((p) => p.slug === v.product)?.unit_label ?? "";
        const transaction = `AVC-${v.id.slice(0, 8).toUpperCase()}`;

        const html = `<!doctype html><html><head><meta charset="utf-8">
<title>Reçu ${transaction}</title>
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
  <h1>${echapper(ferme.name)}</h1>
  ${ferme.address ? `<div class="sous">${echapper(ferme.address)}</div>` : ""}
  ${ferme.phone ? `<div class="sous">Tél : ${echapper(ferme.phone)}</div>` : ""}
  ${ferme.rc_number ? `<div class="sous">RC : ${echapper(ferme.rc_number)}</div>` : ""}
</div>
<h2 style="text-align:center;font-size:15px;letter-spacing:2px">REÇU DE VENTE</h2>
<table>
  <tr><td>N° transaction</td><td class="droite"><b>${transaction}</b></td></tr>
  <tr><td>Date</td><td class="droite">${formatDate(v.sale_date)}</td></tr>
  <tr><td>Client</td><td class="droite">${echapper(client ?? "Comptant")}</td></tr>
</table>
<table>
  <tr><th>Désignation</th><th class="droite">Qté</th><th class="droite">P.U.</th><th class="droite">Total</th></tr>
  <tr>
    <td>${echapper(produit)}${unite ? ` (${echapper(unite)})` : ""}</td>
    <td class="droite">${v.quantity}</td>
    <td class="droite">${formatMontant(v.unit_price)} F</td>
    <td class="droite">${formatMontant(v.total)} F</td>
  </tr>
</table>
<table>
  <tr><td>Total</td><td class="droite total">${formatMontant(v.total)} F</td></tr>
  <tr><td>Réglé (${METHODES[methodes.get(v.id) ?? ""] ?? ""})</td><td class="droite">${formatMontant(paye)} F</td></tr>
  ${reste > 0 ? `<tr><td>Reste dû</td><td class="droite"><b>${formatMontant(reste)} F</b></td></tr>` : ""}
</table>
${signatureUrl ? `<div class="signature"><img src="${signatureUrl}" alt="Signature"></div>` : ""}
<div class="pied">Reçu généré par AvicultPro — ${new Date().toLocaleString("fr-FR")}</div>
<script>window.onload=()=>window.print()</script>
</body></html>`;

        const w = window.open("", "_blank", "width=420,height=640");
        if (!w) {
            setErreur("Autorisez les fenêtres pop-up pour imprimer le reçu.");
            return;
        }
        w.document.write(html);
        w.document.close();
    }

    async function voirPreuve(chemin: string) {
        const { data, error } = await supabase.storage
            .from("preuves")
            .createSignedUrl(chemin, 3600);
        if (error || !data) {
            setErreur("Impossible d'ouvrir la preuve.");
            return;
        }
        window.open(data.signedUrl, "_blank");
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Ventes et créances</h1>
                <button
                    type="button"
                    onClick={() =>
                        telechargerCSV(
                            `ventes-${aujourdHuiISO()}`,
                            [
                                "Date",
                                "Client",
                                "Produit",
                                "Quantité",
                                "Prix unitaire",
                                "Total",
                                "Encaissé",
                                "Reste dû",
                                "Paiement",
                                "Bande",
                            ],
                            ventes.map((v) => [
                                v.sale_date,
                                v.customer_id
                                    ? (clients.find(
                                          (c) => c.id === v.customer_id
                                      )?.name ?? "")
                                    : "Comptoir",
                                v.product,
                                v.quantity,
                                v.unit_price,
                                v.total,
                                encaisse.get(v.id) ?? 0,
                                Math.max(
                                    0,
                                    Number(v.total) -
                                        (encaisse.get(v.id) ?? 0)
                                ),
                                METHODES[methodes.get(v.id) ?? ""] ?? "",
                                v.batch_id
                                    ? (bandes.find(
                                          (b) => b.id === v.batch_id
                                      )?.code ?? "")
                                    : "",
                            ])
                        )
                    }
                    className="btn-secondaire min-h-10! px-3! text-xs!"
                    title="Exporter en CSV (ouvrable dans Excel)"
                >
                    ⬇ Excel
                </button>
            </div>

            <div className="carte flex items-center justify-between">
                <div>
                    <p className="etiquette">Reste à encaisser</p>
                    <p
                        className={`text-2xl font-bold ${
                            totalACreancer > 0 ? "text-amber-600" : "text-green-700"
                        }`}
                    >
                        {formatMontant(totalACreancer)} F
                    </p>
                </div>
                <p className="max-w-[45%] text-right text-xs text-slate-500">
                    {totalACreancer > 0
                        ? "Somme des ventes non encore encaissées."
                        : "Toutes les ventes sont encaissées."}
                </p>
            </div>

            {peutEcrire && (
                <form onSubmit={vendre} className="carte flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Produit</span>
                            <select
                                className="champ"
                                value={form.product}
                                onChange={(e) => {
                                    const slug = e.target.value;
                                    const p = produits.find((x) => x.slug === slug);
                                    setForm((f) => ({
                                        ...f,
                                        product: slug,
                                        unit_price: p?.default_price
                                            ? String(p.default_price)
                                            : f.unit_price,
                                    }));
                                }}
                            >
                                {produits.length === 0 && (
                                    <option value={form.product}>
                                        {LABELS[form.product] ?? form.product}
                                    </option>
                                )}
                                {produits.map((p) => (
                                    <option key={p.slug} value={p.slug}>
                                        {p.label} — {formatMontant(p.default_price)} F
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Bande d'origine (facultatif)</span>
                            <select
                                className="champ"
                                value={form.batch_id}
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, batch_id: e.target.value }))
                                }
                            >
                                <option value="">—</option>
                                {bandes.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.code}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">
                                Quantité
                                {produits.find((p) => p.slug === form.product)
                                    ?.unit_label
                                    ? ` (${produits.find((p) => p.slug === form.product)!.unit_label})`
                                    : ""}
                            </span>
                            <input
                                required
                                type="number"
                                min={0}
                                step="0.01"
                                className="champ"
                                value={form.quantity}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        quantity: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Prix unitaire (F)</span>
                            <input
                                required
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="champ"
                                value={form.unit_price}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        unit_price: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Client</span>
                            <input
                                className="champ"
                                value={form.customer_name}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        customer_name: e.target.value,
                                    }))
                                }
                                placeholder="Client comptant"
                                list="clients"
                            />
                            <datalist id="clients">
                                {clients.map((c) => (
                                    <option key={c.id} value={c.name} />
                                ))}
                            </datalist>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Date</span>
                            <input
                                type="date"
                                className="champ"
                                value={form.date}
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, date: e.target.value }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">
                                Montant reçu (F)
                            </span>
                            <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                className="champ"
                                value={form.amount_paid}
                                placeholder={total > 0 ? String(total) : "0"}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        amount_paid: e.target.value,
                                    }))
                                }
                            />
                            <span className="text-xs text-slate-500">
                                {resteDu > 0
                                    ? `Reste dû : ${formatMontant(resteDu)} F`
                                    : total > 0
                                      ? "Totalement payé"
                                      : ""}
                            </span>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Paiement</span>
                            <select
                                className="champ"
                                value={form.payment_method}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        payment_method: e.target.value,
                                    }))
                                }
                            >
                                <option value="especes">Espèces</option>
                                <option value="mobile_money">Mobile money</option>
                                <option value="virement">Virement</option>
                                <option value="cheque">Chèque</option>
                                <option value="depot_banque">Dépôt banque</option>
                            </select>
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">
                            Preuve (photo, facultatif)
                        </span>
                        <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="champ file:mr-3 file:rounded-lg file:border-0 file:bg-green-800 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white"
                            onChange={(e) =>
                                setPreuve(e.target.files?.[0] ?? null)
                            }
                        />
                        {preuve && (
                            <span className="text-xs text-green-800">
                                📎 {preuve.name} — sera jointe à la vente
                            </span>
                        )}
                    </label>
                    {erreur && (
                        <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                            {erreur}
                        </p>
                    )}
                    {msg && (
                        <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                            {msg}
                        </p>
                    )}
                    <button type="submit" disabled={envoi} className="btn-primaire">
                        {envoi ? "Enregistrement…" : "Enregistrer la vente"}
                    </button>
                </form>
            )}

            <section className="flex flex-col gap-2">
                <h2 className="font-bold">Ventes récentes</h2>
                {ventes.length === 0 && (
                    <p className="carte text-slate-600">Aucune vente enregistrée.</p>
                )}
                {ventes.map((v) => {
                    const bande = bandes.find((b) => b.id === v.batch_id);
                    const payeV = encaisse.get(v.id) ?? 0;
                    const du = Math.max(0, Number(v.total) - payeV);
                    return (
                        <div key={v.id} className="carte">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-semibold">
                                        {produits.find((p) => p.slug === v.product)
                                            ?.label ??
                                            LABELS[v.product] ??
                                            v.product}{" "}
                                        × {v.quantity}
                                    </p>
                                    <p className="text-sm text-slate-500">
                                        {formatDate(v.sale_date)}
                                        {bande ? ` · ${bande.code}` : ""}
                                    </p>
                                    {v.attachment_path && (
                                        <button
                                            onClick={() =>
                                                void voirPreuve(
                                                    v.attachment_path!
                                                )
                                            }
                                            className="mt-1 text-xs font-semibold text-green-800 underline"
                                        >
                                            📎 Voir la preuve
                                        </button>
                                    )}
                                </div>
                                <div className="text-right">
                                    <p className="font-bold">
                                        {formatMontant(v.total)} F
                                    </p>
                                    <p
                                        className={`text-xs font-medium ${
                                            du > 0 ? "text-amber-600" : "text-green-700"
                                        }`}
                                    >
                                        {du > 0
                                            ? `Reste dû : ${formatMontant(du)} F`
                                            : "Payé"}
                                    </p>
                                    <button
                                        onClick={() => void imprimerRecu(v)}
                                        className="mt-1 text-xs font-semibold text-green-800 underline"
                                    >
                                        🧾 Imprimer le reçu
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </section>
        </div>
    );
}
