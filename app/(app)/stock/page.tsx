"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatKg, formatMontant, aujourdHuiISO } from "@/lib/calculs";
import { enqueue } from "@/lib/horsligne/db";
import type { Aliment, StockVue } from "@/lib/types";

export default function Stock() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const [stocks, setStocks] = useState<StockVue[]>([]);
    const [aliments, setAliments] = useState<Aliment[]>([]);
    const [onglet, setOnglet] = useState<"achat" | "mouvement">("achat");
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);

    const [achat, setAchat] = useState({
        feed_id: "",
        bags: "",
        unit_price: "",
        amount_paid: "",
        date: aujourdHuiISO(),
        payment_method: "especes",
    });
    const [mvt, setMvt] = useState({
        feed_id: "",
        kind: "perte",
        quantity_kg: "",
        reason: "",
        date: aujourdHuiISO(),
    });

    const peutEcrire = role === "proprietaire" || role === "gestionnaire";

    const charger = useCallback(async () => {
        if (!ferme) return;
        const [{ data: st }, { data: fs }] = await Promise.all([
            supabase.from("v_feed_stock").select("*").eq("farm_id", ferme.id),
            supabase.from("feeds").select("*").eq("farm_id", ferme.id),
        ]);
        setStocks((st as StockVue[]) ?? []);
        setAliments((fs as Aliment[]) ?? []);
        if (!achat.feed_id && fs?.[0])
            setAchat((a) => ({ ...a, feed_id: fs[0].id }));
        if (!mvt.feed_id && fs?.[0])
            setMvt((m) => ({ ...m, feed_id: fs[0].id }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ferme, supabase]);

    useEffect(() => {
        void charger();
    }, [charger]);

    const totalAchat =
        (Number(achat.bags) || 0) * (Number(achat.unit_price) || 0);

    async function envoyerAchat() {
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        if (!achat.feed_id || !Number(achat.bags) || !Number(achat.unit_price)) {
            setErreur("Aliment, sacs et prix obligatoires.");
            return;
        }
        const paye = achat.amount_paid === "" ? totalAchat : Number(achat.amount_paid);
        if (paye > totalAchat) {
            setErreur("Le montant payé dépasse le total.");
            return;
        }
        const opId = crypto.randomUUID();
        const payload = {
            feed_id: achat.feed_id,
            date: achat.date,
            bags: Number(achat.bags),
            unit_price: Number(achat.unit_price),
            amount_paid: paye,
            payment_method: achat.payment_method,
        };
        setEnvoi(true);
        try {
            if (navigator.onLine) {
                const { error } = await supabase.rpc("record_feed_purchase", {
                    p_op: opId,
                    p_farm: ferme.id,
                    p_feed: payload.feed_id,
                    p_date: payload.date,
                    p_bags: payload.bags,
                    p_unit_price: payload.unit_price,
                    p_paid: payload.amount_paid,
                    p_supplier: null,
                    p_method: payload.payment_method,
                });
                if (error) throw error;
                setMsg("Achat enregistré : stock et caisse mis à jour.");
            } else {
                const {
                    data: { user },
                } = await supabase.auth.getUser();
                if (user)
                    await enqueue({
                        id: opId,
                        userId: user.id,
                        farmId: ferme.id,
                        type: "purchase_feed",
                        payload,
                        createdAt: Date.now(),
                        attempts: 0,
                    });
                setMsg("Hors ligne : achat gardé sur ce téléphone.");
            }
            setAchat((a) => ({ ...a, bags: "", unit_price: "", amount_paid: "" }));
            void charger();
        } catch (err) {
            setErreur(err instanceof Error ? err.message : "Enregistrement impossible.");
        } finally {
            setEnvoi(false);
        }
    }

    async function envoyerMouvement() {
        if (!ferme) return;
        setErreur(null);
        if (!mvt.feed_id || !Number(mvt.quantity_kg)) {
            setErreur("Aliment et quantité obligatoires.");
            return;
        }
        if (mvt.kind === "perte" && !mvt.reason.trim()) {
            setErreur("Motif obligatoire pour une perte.");
            return;
        }
        const { error } = await supabase.rpc("record_stock_movement", {
            p_op: crypto.randomUUID(),
            p_farm: ferme.id,
            p_feed: mvt.feed_id,
            p_date: mvt.date,
            p_kind: mvt.kind,
            p_kg: Number(mvt.quantity_kg),
            p_reason: mvt.reason || null,
        });
        if (error) {
            setErreur(error.message);
            return;
        }
        setMsg("Mouvement enregistré.");
        setMvt((m) => ({ ...m, quantity_kg: "", reason: "" }));
        void charger();
    }

    if (!ferme) return null;

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Stock d'aliments</h1>

            <div className="grid grid-cols-2 gap-3">
                <button
                    onClick={() => setOnglet("achat")}
                    className={`btn ${onglet === "achat" ? "btn-primaire" : "btn-secondaire"}`}
                >
                    Achat
                </button>
                <button
                    onClick={() => setOnglet("mouvement")}
                    className={`btn ${onglet === "mouvement" ? "btn-primaire" : "btn-secondaire"}`}
                >
                    Perte / Retour
                </button>
            </div>

            {onglet === "achat" ? (
                <div className="carte flex flex-col gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Aliment</span>
                        <select
                            className="champ"
                            value={achat.feed_id}
                            onChange={(e) =>
                                setAchat((a) => ({ ...a, feed_id: e.target.value }))
                            }
                        >
                            <option value="">Choisir…</option>
                            {aliments.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name} ({a.bag_weight_kg} kg/sac)
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Nombre de sacs</span>
                            <input
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="champ"
                                value={achat.bags}
                                onChange={(e) =>
                                    setAchat((a) => ({ ...a, bags: e.target.value }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Prix par sac (F)</span>
                            <input
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="champ"
                                value={achat.unit_price}
                                onChange={(e) =>
                                    setAchat((a) => ({ ...a, unit_price: e.target.value }))
                                }
                            />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Total : {formatMontant(totalAchat)} F</span>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Montant payé (F)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                className="champ"
                                value={achat.amount_paid}
                                placeholder={String(totalAchat || "")}
                                onChange={(e) =>
                                    setAchat((a) => ({
                                        ...a,
                                        amount_paid: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Paiement</span>
                            <select
                                className="champ"
                                value={achat.payment_method}
                                onChange={(e) =>
                                    setAchat((a) => ({
                                        ...a,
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
                        <span className="etiquette">Date</span>
                        <input
                            type="date"
                            className="champ"
                            value={achat.date}
                            onChange={(e) =>
                                setAchat((a) => ({ ...a, date: e.target.value }))
                            }
                        />
                    </label>
                    {peutEcrire && (
                        <button onClick={envoyerAchat} disabled={envoi} className="btn-primaire">
                            {envoi ? "Enregistrement…" : "Enregistrer l'achat"}
                        </button>
                    )}
                </div>
            ) : (
                <div className="carte flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Aliment</span>
                            <select
                                className="champ"
                                value={mvt.feed_id}
                                onChange={(e) =>
                                    setMvt((m) => ({ ...m, feed_id: e.target.value }))
                                }
                            >
                                <option value="">Choisir…</option>
                                {aliments.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Type</span>
                            <select
                                className="champ"
                                value={mvt.kind}
                                onChange={(e) =>
                                    setMvt((m) => ({
                                        ...m,
                                        kind: e.target.value,
                                    }))
                                }
                            >
                                <option value="perte">Perte</option>
                                <option value="retour">Retour</option>
                                <option value="ajustement">Ajustement</option>
                            </select>
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Quantité (kg)</span>
                        <input
                            type="number"
                            step="0.01"
                            className="champ"
                            value={mvt.quantity_kg}
                            onChange={(e) =>
                                setMvt((m) => ({ ...m, quantity_kg: e.target.value }))
                            }
                        />
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Motif {mvt.kind === "perte" && "*"}</span>
                        <input
                            className="champ"
                            value={mvt.reason}
                            onChange={(e) =>
                                setMvt((m) => ({ ...m, reason: e.target.value }))
                            }
                            placeholder="Ex : sacs mouillés, retour au magasin"
                        />
                    </label>
                    {peutEcrire && (
                        <button onClick={envoyerMouvement} className="btn-primaire">
                            Enregistrer
                        </button>
                    )}
                </div>
            )}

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

            <section className="flex flex-col gap-2">
                <h2 className="font-bold">Niveaux de stock</h2>
                {stocks.length === 0 && (
                    <p className="carte text-slate-600">
                        Aucun aliment enregistré. Ajoutez un achat pour commencer.
                    </p>
                )}
                {stocks.map((s) => (
                    <div key={s.feed_id} className="carte">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="font-semibold">{s.name}</p>
                                <p className="text-sm text-slate-500">
                                    {formatKg(Number(s.stock_kg))}
                                </p>
                            </div>
                            <span className="text-lg font-bold text-green-800">
                                {Math.round(Number(s.stock_kg))} kg
                            </span>
                        </div>
                    </div>
                ))}
            </section>
        </div>
    );
}
