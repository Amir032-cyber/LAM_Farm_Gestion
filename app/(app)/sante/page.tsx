"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate, aujourdHuiISO } from "@/lib/calculs";
import MentionInput from "@/components/MentionInput";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";
import type { Bande, Soin } from "@/lib/types";

const TYPES = [
    ["vaccin", "Vaccin"],
    ["traitement", "Traitement"],
    ["vitamine", "Vitamine"],
    ["desinfection", "Désinfection"],
] as const;

export default function Sante() {
    const { ferme, role, annuaire } = useFerme();
    const supabase = createClient();
    const [soins, setSoins] = useState<Soin[]>([]);
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [form, setForm] = useState({
        batch_id: "",
        kind: "vaccin" as Soin["kind"],
        product: "",
        lot_number: "",
        expiry_date: "",
        quantity: "",
        withdrawal_until: "",
        cost: "",
        performed_by: "",
        notes: "",
        date: aujourdHuiISO(),
    });
    const [ouvert, setOuvert] = useState(false);
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);

    const peutEcrire =
        role === "proprietaire" ||
        role === "gestionnaire" ||
        role === "veterinaire";

    const charger = useCallback(async () => {
        if (!ferme) return;
        type CacheSante = { hs: Soin[]; bs: Bande[] };
        let d = await avecCache<CacheSante>(`sante:${ferme.id}`, async () => {
            const [{ data: hs }, { data: bs }] = await Promise.all([
                supabase
                    .from("health_logs")
                    .select("*")
                    .eq("farm_id", ferme.id)
                    .order("done_at", { ascending: false })
                    .limit(100),
                supabase
                    .from("batches")
                    .select("*")
                    .eq("farm_id", ferme.id)
                    .eq("status", "active"),
            ]);
            return {
                hs: (hs as Soin[]) ?? [],
                bs: (bs as Bande[]) ?? [],
            };
        });
        // Repli hors-ligne : miroir local IndexedDB.
        if (!d) {
            const [hsM, bsM] = await Promise.all([
                miroirLire<Soin>("health_logs", ferme.id),
                miroirLire<Bande>("batches", ferme.id),
            ]);
            d = {
                hs: hsM
                    .sort((a, b) =>
                        String(b.done_at).localeCompare(String(a.done_at))
                    )
                    .slice(0, 100),
                bs: bsM.filter((b) => b.status === "active"),
            };
        }
        if (!d) return;
        setSoins(d.hs);
        setBandes(d.bs);
        if (!form.batch_id && d.bs[0])
            setForm((f) => ({ ...f, batch_id: d.bs[0].id }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ferme, supabase]);

    useEffect(() => {
        void charger();
    }, [charger]);

    async function enregistrer(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        if (!form.batch_id || !form.product.trim()) {
            setErreur("Bande et produit obligatoires.");
            return;
        }
        if (form.expiry_date && form.expiry_date < form.date) {
            setErreur("Le produit est périmé à cette date.");
            return;
        }
        setEnvoi(true);
        try {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) throw new Error("Session expirée, reconnectez-vous.");
            const opId = crypto.randomUUID();
            const r = await envoyerOuFile({
                userId: user.id,
                farmId: ferme.id,
                type: "health_event",
                opId,
                payload: {
                    batch_id: form.batch_id,
                    date: form.date,
                    kind: form.kind,
                    product: form.product.trim(),
                    lot_number: form.lot_number || null,
                    expiry_date: form.expiry_date || null,
                    quantity: form.quantity || null,
                    withdrawal_until: form.withdrawal_until || null,
                    cost: Number(form.cost) || 0,
                    performed_by: form.performed_by || null,
                    notes: form.notes || null,
                },
                enLigne: () =>
                    supabase.rpc("record_health_event", {
                        p_op: opId,
                        p_farm: ferme.id,
                        p_batch: form.batch_id,
                        p_date: form.date,
                        p_kind: form.kind,
                        p_product: form.product.trim(),
                        p_plan: null,
                        p_lot: form.lot_number || null,
                        p_expiry: form.expiry_date || null,
                        p_quantity: form.quantity || null,
                        p_withdrawal: form.withdrawal_until || null,
                        p_cost: Number(form.cost) || 0,
                        p_performed_by: form.performed_by || null,
                        p_notes: form.notes || null,
                    }),
            });
            if (r.statut === "erreur") throw new Error(r.erreur);
            setMsg(
                r.statut === "file"
                    ? "Hors ligne : soin gardé, sera envoyé automatiquement."
                    : "Soin enregistré."
            );
            setForm((f) => ({
                ...f,
                product: "",
                lot_number: "",
                expiry_date: "",
                quantity: "",
                withdrawal_until: "",
                cost: "",
                notes: "",
            }));
            setOuvert(false);
            if (r.statut === "envoye") void charger();
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Enregistrement impossible.");
        } finally {
            setEnvoi(false);
        }
    }

    const codeBande = (id: string) =>
        bandes.find((b) => b.id === id)?.code ?? "—";

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Santé et traitements</h1>
                {peutEcrire && (
                    <button onClick={() => setOuvert((o) => !o)} className="btn-primaire min-h-10! px-4!">
                        {ouvert ? "Fermer" : "+ Soin"}
                    </button>
                )}
            </div>

            {ouvert && (
                <form onSubmit={enregistrer} className="carte flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Bande *</span>
                            <select
                                className="champ"
                                value={form.batch_id}
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, batch_id: e.target.value }))
                                }
                            >
                                <option value="">Choisir…</option>
                                {bandes.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.code}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Type</span>
                            <select
                                className="champ"
                                value={form.kind}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        kind: e.target.value as Soin["kind"],
                                    }))
                                }
                            >
                                {TYPES.map(([v, l]) => (
                                    <option key={v} value={v}>
                                        {l}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Produit *</span>
                        <input
                            required
                            className="champ"
                            value={form.product}
                            onChange={(e) =>
                                setForm((f) => ({ ...f, product: e.target.value }))
                            }
                            placeholder="Ex : Newcastle, Avishield IBD…"
                            list="suggestions-produits-sante"
                        />
                        <datalist id="suggestions-produits-sante">
                            {[
                                "Newcastle",
                                "Avishield IBD",
                                "AVI ND HB1+IB",
                                "Aliseryl WS",
                                "Amprolium",
                                "Vigosine",
                                "Enrovet",
                                "ED3 ek + C",
                                "Labicox",
                            ].map((s) => (
                                <option key={s} value={s} />
                            ))}
                        </datalist>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">N° de lot</span>
                            <input
                                className="champ"
                                value={form.lot_number}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        lot_number: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Péremption</span>
                            <input
                                type="date"
                                className="champ"
                                value={form.expiry_date}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        expiry_date: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Quantité / doses</span>
                            <input
                                className="champ"
                                value={form.quantity}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        quantity: e.target.value,
                                    }))
                                }
                                placeholder="Ex : 1000 doses"
                            />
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
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Délai d'attente avant vente (jusqu'au)</span>
                        <input
                            type="date"
                            className="champ"
                            value={form.withdrawal_until}
                            onChange={(e) =>
                                setForm((f) => ({
                                    ...f,
                                    withdrawal_until: e.target.value,
                                }))
                            }
                        />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Coût (F)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                className="champ"
                                value={form.cost}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        cost: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Administré par</span>
                            <MentionInput
                                className="champ"
                                annuaire={annuaire}
                                value={form.performed_by}
                                onChange={(v) =>
                                    setForm((f) => ({
                                        ...f,
                                        performed_by: v,
                                    }))
                                }
                                placeholder="Tapez @ pour mentionner l'équipe…"
                            />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Notes</span>
                        <MentionInput
                            multiline
                            rows={2}
                            maxLength={500}
                            className="champ"
                            annuaire={annuaire}
                            value={form.notes}
                            onChange={(v) => setForm((f) => ({ ...f, notes: v }))}
                            placeholder="Observations… (@ pour mentionner)"
                        />
                    </label>
                    {erreur && (
                        <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                            {erreur}
                        </p>
                    )}
                    <button type="submit" disabled={envoi} className="btn-primaire">
                        {envoi ? "Enregistrement…" : "Enregistrer le soin"}
                    </button>
                </form>
            )}

            {msg && (
                <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                    {msg}
                </p>
            )}

            <section className="flex flex-col gap-2">
                <h2 className="font-bold">Historique des soins</h2>
                {soins.length === 0 && (
                    <p className="carte text-slate-600">Aucun soin enregistré.</p>
                )}
                {soins.map((s) => (
                    <div key={s.id} className="carte">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="font-semibold">{s.product}</p>
                                <p className="text-sm text-slate-500">
                                    {TYPES.find(([v]) => v === s.kind)?.[1] ?? s.kind}
                                    {" · "}
                                    {formatDate(s.done_at)}
                                    {s.batch_id ? ` · ${codeBande(s.batch_id)}` : ""}
                                </p>
                            </div>
                            {s.expiry_date && (
                                <span
                                    className={`rounded-full px-2 py-1 text-xs font-bold ${
                                        s.expiry_date < aujourdHuiISO()
                                            ? "bg-red-100 text-red-800"
                                            : "bg-slate-100 text-slate-700"
                                    }`}
                                >
                                    Périmé {s.expiry_date < aujourdHuiISO() ? "!" : formatDate(s.expiry_date)}
                                </span>
                            )}
                        </div>
                        {(s.quantity || s.withdrawal_until) && (
                            <p className="mt-1 text-sm text-slate-600">
                                {s.quantity}
                                {s.withdrawal_until
                                    ? ` · pas de vente avant le ${formatDate(s.withdrawal_until)}`
                                    : ""}
                            </p>
                        )}
                    </div>
                ))}
            </section>
        </div>
    );
}
