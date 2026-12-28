"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { ageEnSemaines, formatDate, formatMontant, aujourdHuiISO } from "@/lib/calculs";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";
import type { Bande } from "@/lib/types";

const vide = {
    code: "",
    kind: "pondeuses" as Bande["kind"],
    breed: "",
    arrival_date: aujourdHuiISO(),
    age_days_at_arrival: "0",
    initial_count: "",
    purchase_total: "",
    amount_paid: "",
    supplier_name: "",
    payment_method: "especes",
};

export default function Bandes() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [form, setForm] = useState(vide);
    const [ouvert, setOuvert] = useState(false);
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);

    const peutEcrire = role === "proprietaire" || role === "gestionnaire";

    const charger = useCallback(async () => {
        if (!ferme) return;
        let d = await avecCache<Bande[]>(`bandes:${ferme.id}`, async () => {
            const { data } = await supabase
                .from("batches")
                .select("*")
                .eq("farm_id", ferme.id)
                .order("arrival_date", { ascending: false });
            return (data as Bande[]) ?? [];
        });
        // Repli hors-ligne : miroir local IndexedDB.
        if (!d) {
            d = (await miroirLire<Bande>("batches", ferme.id)).sort((a, b) =>
                String(b.arrival_date).localeCompare(String(a.arrival_date))
            );
        }
        if (d) setBandes(d);
    }, [ferme, supabase]);

    useEffect(() => {
        void charger();
    }, [charger]);

    async function creer(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        const total = Number(form.purchase_total) || 0;
        const paye = Number(form.amount_paid) || 0;
        if (!form.code.trim() || !Number(form.initial_count)) {
            setErreur("Code et quantité obligatoires.");
            return;
        }
        if (paye > total && total > 0) {
            setErreur("Le montant payé dépasse le prix d'achat.");
            return;
        }
        setEnvoi(true);
        try {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) throw new Error("Session expirée, reconnectez-vous.");
            const opId = crypto.randomUUID();

            // fournisseur : recherche ou création par nom (en ligne) ;
            // hors-ligne le nom est conservé et résolu à l'envoi.
            let supplierId: string | null = null;
            let supplierName: string | null = null;
            if (form.supplier_name.trim()) {
                supplierName = form.supplier_name.trim();
                if (navigator.onLine) {
                    const { data: exist } = await supabase
                        .from("suppliers")
                        .select("id")
                        .eq("farm_id", ferme.id)
                        .eq("name", supplierName)
                        .maybeSingle();
                    if (exist) {
                        supplierId = exist.id;
                    } else {
                        const { data: cree } = await supabase
                            .from("suppliers")
                            .insert({ farm_id: ferme.id, name: supplierName })
                            .select("id")
                            .single();
                        supplierId = cree?.id ?? null;
                    }
                }
            }

            const r = await envoyerOuFile({
                userId: user.id,
                farmId: ferme.id,
                type: "batch",
                opId,
                payload: {
                    code: form.code.trim(),
                    kind: form.kind,
                    breed: form.breed || null,
                    arrival_date: form.arrival_date,
                    age_days_at_arrival:
                        Number(form.age_days_at_arrival) || 0,
                    initial_count: Number(form.initial_count),
                    purchase_total: total,
                    amount_paid: paye,
                    supplier_id: supplierId,
                    supplier_name: supplierName,
                    payment_method: form.payment_method,
                },
                enLigne: () =>
                    supabase.rpc("create_batch_purchase", {
                        p_op: opId,
                        p_farm: ferme.id,
                        p_code: form.code.trim(),
                        p_kind: form.kind,
                        p_breed: form.breed || null,
                        p_arrival: form.arrival_date,
                        p_age_days: Number(form.age_days_at_arrival) || 0,
                        p_count: Number(form.initial_count),
                        p_total: total,
                        p_paid: paye,
                        p_supplier: supplierId,
                        p_method: form.payment_method,
                    }),
            });
            if (r.statut === "erreur") throw new Error(r.erreur);
            setMsg(
                r.statut === "file"
                    ? "Hors ligne : bande gardée, sera créée automatiquement."
                    : "Bande créée."
            );
            setForm(vide);
            setOuvert(false);
            if (r.statut === "envoye") void charger();
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Création impossible.");
        } finally {
            setEnvoi(false);
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Bandes</h1>
                {peutEcrire && (
                    <button onClick={() => setOuvert((o) => !o)} className="btn-primaire min-h-10! px-4!">
                        {ouvert ? "Fermer" : "+ Nouvelle"}
                    </button>
                )}
            </div>

            {ouvert && (
                <form onSubmit={creer} className="carte flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Code *</span>
                            <input
                                required
                                className="champ"
                                value={form.code}
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, code: e.target.value }))
                                }
                                placeholder="B-02"
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Type</span>
                            <select
                                className="champ"
                                value={form.kind}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        kind: e.target.value as Bande["kind"],
                                    }))
                                }
                            >
                                <option value="pondeuses">Pondeuses</option>
                                <option value="chair">Chair</option>
                                <option value="poussins">Poussins</option>
                            </select>
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Race</span>
                        <input
                            className="champ"
                            value={form.breed}
                            onChange={(e) =>
                                setForm((f) => ({ ...f, breed: e.target.value }))
                            }
                            placeholder="ISA Brown, Cobb…"
                        />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Arrivée *</span>
                            <input
                                type="date"
                                required
                                className="champ"
                                value={form.arrival_date}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        arrival_date: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Âge à l'arrivée (jours)</span>
                            <input
                                type="number"
                                min={0}
                                className="champ"
                                value={form.age_days_at_arrival}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        age_days_at_arrival: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Quantité *</span>
                            <input
                                required
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="champ"
                                value={form.initial_count}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        initial_count: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Prix total (F)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                className="champ"
                                value={form.purchase_total}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        purchase_total: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Montant payé (F)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                className="champ"
                                value={form.amount_paid}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        amount_paid: e.target.value,
                                    }))
                                }
                            />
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
                            </select>
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Fournisseur</span>
                        <input
                            className="champ"
                            value={form.supplier_name}
                            onChange={(e) =>
                                setForm((f) => ({
                                    ...f,
                                    supplier_name: e.target.value,
                                }))
                            }
                        />
                    </label>
                    {erreur && (
                        <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                            {erreur}
                        </p>
                    )}
                    <button type="submit" disabled={envoi} className="btn-primaire">
                        {envoi ? "Création…" : "Créer la bande"}
                    </button>
                </form>
            )}

            {msg && (
                <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                    {msg}
                </p>
            )}

            <ul className="flex flex-col gap-2">
                {bandes.length === 0 && (
                    <li className="carte text-slate-600">
                        Aucune bande. Créez la première pour commencer le
                        suivi.
                    </li>
                )}
                {bandes.map((b) => (
                    <li key={b.id} className="carte">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="font-bold">
                                    {b.code}{" "}
                                    <span className="text-sm font-normal text-slate-500">
                                        {b.kind}
                                        {b.breed ? ` · ${b.breed}` : ""}
                                    </span>
                                </p>
                                <p className="text-sm text-slate-500">
                                    Arrivée {formatDate(b.arrival_date)} ·{" "}
                                    {ageEnSemaines(b.arrival_date, b.age_days_at_arrival)} sem.
                                </p>
                            </div>
                            <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${
                                    b.status === "active"
                                        ? "bg-green-100 text-green-800"
                                        : "bg-slate-200 text-slate-700"
                                }`}
                            >
                                {b.status}
                            </span>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
                            <div>
                                <p className="etiquette">Départ</p>
                                <p className="font-semibold">{b.initial_count}</p>
                            </div>
                            <div>
                                <p className="etiquette">Achat</p>
                                <p className="font-semibold">
                                    {formatMontant(b.purchase_total)} F
                                </p>
                            </div>
                            <div>
                                <p className="etiquette">Clôture</p>
                                <p className="font-semibold">
                                    {b.closed_at ? formatDate(b.closed_at) : "—"}
                                </p>
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
}
