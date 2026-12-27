"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate, formatMontant, aujourdHuiISO } from "@/lib/calculs";
import type { Bande, Vente } from "@/lib/types";

const PRODUITS = [
    "plateaux_oeufs",
    "oeufs_casses",
    "volailles_vives",
    "poulets_reformes",
    "fumier",
    "autres",
];

const LABELS: Record<string, string> = {
    plateaux_oeufs: "Plateaux d'œufs",
    oeufs_casses: "Œufs cassés",
    volailles_vives: "Volailles",
    poulets_reformes: "Poulets réformés",
    fumier: "Fientes",
    autres: "Autre",
};

export default function Ventes() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const [ventes, setVentes] = useState<Vente[]>([]);
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
    const [encaisse, setEncaisse] = useState<Map<string, number>>(new Map());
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

    const peutEcrire =
        role === "proprietaire" ||
        role === "gestionnaire" ||
        role === "comptable";

    const charger = useCallback(async () => {
        if (!ferme) return;
        const [{ data: vs }, { data: bs }, { data: cs }, { data: ps }] =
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
                    .select("sale_id, amount")
                    .eq("farm_id", ferme.id),
            ]);
        setVentes((vs as Vente[]) ?? []);
        setBandes((bs as Bande[]) ?? []);
        setClients((cs as { id: string; name: string }[]) ?? []);
        const m = new Map<string, number>();
        for (const p of (ps as { sale_id: string; amount: number }[]) ?? []) {
            m.set(p.sale_id, (m.get(p.sale_id) ?? 0) + Number(p.amount));
        }
        setEncaisse(m);
    }, [ferme, supabase]);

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

        let customerId = form.customer_id || null;
        if (!customerId && form.customer_name.trim()) {
            const nom = form.customer_name.trim();
            const { data: exist } = await supabase
                .from("customers")
                .select("id")
                .eq("farm_id", ferme.id)
                .eq("name", nom)
                .maybeSingle();
            if (exist) {
                customerId = exist.id;
            } else {
                const { data: cree } = await supabase
                    .from("customers")
                    .insert({ farm_id: ferme.id, name: nom })
                    .select("id")
                    .single();
                customerId = cree?.id ?? null;
            }
        }

        setEnvoi(true);
        try {
            const { error } = await supabase.rpc("record_sale", {
                p_op: crypto.randomUUID(),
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
            });
            if (error) throw error;
            const reste = total - paye;
            setMsg(
                reste > 0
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
            void charger();
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Vente impossible.");
        } finally {
            setEnvoi(false);
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Ventes et créances</h1>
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
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, product: e.target.value }))
                                }
                            >
                                {PRODUITS.map((p) => (
                                    <option key={p} value={p}>
                                        {LABELS[p]}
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
                            <span className="etiquette">Quantité</span>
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
                            </select>
                        </label>
                    </div>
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
                                        {LABELS[v.product] ?? v.product} ×{" "}
                                        {v.quantity}
                                    </p>
                                    <p className="text-sm text-slate-500">
                                        {formatDate(v.sale_date)}
                                        {bande ? ` · ${bande.code}` : ""}
                                    </p>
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
                                </div>
                            </div>
                        </div>
                    );
                })}
            </section>
        </div>
    );
}
