"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatKg, formatMontant, aujourdHuiISO } from "@/lib/calculs";
import { envoyerOuFile, enqueue } from "@/lib/horsligne/db";
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";
import type { Aliment, Outil, StockVue, Fournisseur } from "@/lib/types";

const ETATS_OUTIL: Record<string, string> = {
    neuf: "Neuf",
    bon: "Bon état",
    a_reparer: "À réparer",
    hors_service: "Hors service",
};

export default function Stock() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const [stocks, setStocks] = useState<StockVue[]>([]);
    const [aliments, setAliments] = useState<Aliment[]>([]);
    const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
    const [outils, setOutils] = useState<Outil[]>([]);
    const [onglet, setOnglet] = useState<"achat" | "mouvement" | "materiel">("achat");
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);

    const [achat, setAchat] = useState({
        feed_id: "",
        feed_name: "",
        bag_weight: "50",
        bags: "",
        unit_price: "",
        amount_paid: "",
        date: aujourdHuiISO(),
        payment_method: "especes",
        supplier_name: "",
    });
    const [mvt, setMvt] = useState({
        feed_id: "",
        kind: "perte",
        quantity_kg: "",
        reason: "",
        date: aujourdHuiISO(),
    });
    const [outil, setOutil] = useState({
        name: "",
        quantity: "1",
        unit_price: "",
        condition: "neuf",
        useful_months: "",
        amount_paid: "",
        date: aujourdHuiISO(),
        payment_method: "especes",
    });

    const peutEcrire = role === "proprietaire" || role === "gestionnaire";

    const charger = useCallback(async () => {
        if (!ferme) return;
        type CacheStock = {
            st: StockVue[];
            fs: Aliment[];
            ts: Outil[];
            fsu: Fournisseur[];
        };
        let d = await avecCache<CacheStock>(`stock:${ferme.id}`, async () => {
            const [{ data: st }, { data: fs }, { data: ts }, { data: fsu }] =
                await Promise.all([
                    supabase
                        .from("v_feed_stock")
                        .select("*")
                        .eq("farm_id", ferme.id),
                    supabase.from("feeds").select("*").eq("farm_id", ferme.id),
                    supabase
                        .from("tools_equipment")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("purchase_date", { ascending: false }),
                    supabase
                        .from("suppliers")
                        .select("*")
                        .eq("farm_id", ferme.id),
                ]);
            return {
                st: (st as StockVue[]) ?? [],
                fs: (fs as Aliment[]) ?? [],
                ts: (ts as Outil[]) ?? [],
                fsu: (fsu as Fournisseur[]) ?? [],
            };
        });
        // Repli hors-ligne : miroir local IndexedDB.
        if (!d) {
            const [stM, fsM, tsM, fsuM] = await Promise.all([
                miroirLire<StockVue>("v_feed_stock", ferme.id),
                miroirLire<Aliment>("feeds", ferme.id),
                miroirLire<Outil>("tools_equipment", ferme.id),
                miroirLire<Fournisseur>("suppliers", ferme.id),
            ]);
            d = {
                st: stM,
                fs: fsM,
                ts: tsM.sort((a, b) =>
                    String(b.purchase_date).localeCompare(
                        String(a.purchase_date)
                    )
                ),
                fsu: fsuM,
            };
        }
        if (!d) return;
        setStocks(d.st);
        setAliments(d.fs);
        setFournisseurs(d.fsu);
        setOutils(d.ts);
        if (!achat.feed_id && d.fs[0])
            setAchat((a) => ({ ...a, feed_id: d.fs[0].id }));
        if (!mvt.feed_id && d.fs[0])
            setMvt((m) => ({ ...m, feed_id: d.fs[0].id }));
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
        setEnvoi(true);
        let feedId = achat.feed_id;
        let supplierId: string | null = null;
        try {
            const nomFournisseur = achat.supplier_name.trim();
            if (nomFournisseur) {
                const { data: existF } = await supabase
                    .from("suppliers")
                    .select("id")
                    .eq("farm_id", ferme.id)
                    .eq("name", nomFournisseur)
                    .maybeSingle();
                if (existF) {
                    supplierId = existF.id;
                } else {
                    const { data: creeF, error: errF } = await supabase
                        .from("suppliers")
                        .insert({ farm_id: ferme.id, name: nomFournisseur })
                        .select("id")
                        .single();
                    if (errF) throw errF;
                    supplierId = creeF.id;
                }
            }
            if (feedId === "nouveau") {
                const nom = achat.feed_name.trim();
                if (!nom) {
                    setErreur("Nom de l'ingrédient obligatoire.");
                    setEnvoi(false);
                    return;
                }
                const { data: exist } = await supabase
                    .from("feeds")
                    .select("id")
                    .eq("farm_id", ferme.id)
                    .eq("name", nom)
                    .maybeSingle();
                if (exist) {
                    feedId = exist.id;
                } else {
                    const { data: cree, error: errFeed } = await supabase
                        .from("feeds")
                        .insert({
                            farm_id: ferme.id,
                            name: nom,
                            bag_weight_kg: Number(achat.bag_weight) || 50,
                        })
                        .select("id")
                        .single();
                    if (errFeed) throw errFeed;
                    feedId = cree.id;
                }
            }
        } catch (err) {
            setErreur(
                err instanceof Error
                    ? err.message
                    : "Création de l'ingrédient impossible."
            );
            setEnvoi(false);
            return;
        }
        const opId = crypto.randomUUID();
        const payload = {
            feed_id: feedId,
            date: achat.date,
            bags: Number(achat.bags),
            unit_price: Number(achat.unit_price),
            amount_paid: paye,
            payment_method: achat.payment_method,
            supplier_id: supplierId,
        };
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
                    p_supplier: payload.supplier_id,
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
            setAchat((a) => ({
                ...a,
                bags: "",
                unit_price: "",
                amount_paid: "",
                feed_name: "",
                supplier_name: "",
            }));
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
        const {
            data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user ?? null;
        if (!user) {
            setErreur("Session expirée, reconnectez-vous.");
            return;
        }
        const r = await envoyerOuFile({
            userId: user.id,
            farmId: ferme.id,
            type: "stock_movement",
            payload: {
                feed_id: mvt.feed_id,
                date: mvt.date,
                kind: mvt.kind,
                quantity_kg: Number(mvt.quantity_kg),
                reason: mvt.reason || null,
            },
            enLigne: () =>
                supabase.rpc("record_stock_movement", {
                    p_op: crypto.randomUUID(),
                    p_farm: ferme.id,
                    p_feed: mvt.feed_id,
                    p_date: mvt.date,
                    p_kind: mvt.kind,
                    p_kg: Number(mvt.quantity_kg),
                    p_reason: mvt.reason || null,
                }),
        });
        if (r.statut === "erreur") {
            setErreur(r.erreur ?? "Enregistrement impossible.");
            return;
        }
        setMsg(
            r.statut === "file"
                ? "Hors ligne : mouvement gardé, sera envoyé automatiquement."
                : "Mouvement enregistré."
        );
        setMvt((m) => ({ ...m, quantity_kg: "", reason: "" }));
        void charger();
    }

    async function envoyerOutil() {
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        const qte = Number(outil.quantity);
        const prix = Number(outil.unit_price);
        if (!outil.name.trim() || !qte || prix < 0) {
            setErreur("Nom, quantité et prix obligatoires.");
            return;
        }
        const total = qte * prix;
        const paye =
            outil.amount_paid === "" ? total : Number(outil.amount_paid);
        if (paye > total) {
            setErreur("Le montant payé dépasse le total.");
            return;
        }
        const {
            data: { session: sessO },
        } = await supabase.auth.getSession();
        const userO = sessO?.user ?? null;
        if (!userO) {
            setErreur("Session expirée, reconnectez-vous.");
            return;
        }
        const opId = crypto.randomUUID();
        const r = await envoyerOuFile({
            userId: userO.id,
            farmId: ferme.id,
            type: "tool_purchase",
            opId,
            payload: {
                name: outil.name.trim(),
                quantity: qte,
                unit_price: prix,
                date: outil.date,
                condition: outil.condition,
                useful_months: outil.useful_months
                    ? Number(outil.useful_months)
                    : null,
                amount_paid: paye,
                payment_method: outil.payment_method,
            },
            enLigne: () =>
                supabase.rpc("record_tool_purchase", {
                    p_op: opId,
                    p_farm: ferme.id,
                    p_name: outil.name.trim(),
                    p_quantity: qte,
                    p_unit_price: prix,
                    p_date: outil.date,
                    p_condition: outil.condition,
                    p_useful_months: outil.useful_months
                        ? Number(outil.useful_months)
                        : null,
                    p_supplier: null,
                    p_paid: paye,
                    p_method: outil.payment_method,
                }),
        });
        if (r.statut === "erreur") {
            setErreur(r.erreur ?? "Enregistrement impossible.");
            return;
        }
        setMsg(
            r.statut === "file"
                ? "Hors ligne : matériel gardé, sera envoyé automatiquement."
                : "Matériel enregistré : écriture comptable créée."
        );
        setOutil((o) => ({ ...o, name: "", unit_price: "", amount_paid: "" }));
        void charger();
    }

    if (!ferme) return null;

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Stock & matériel</h1>

            <div className="grid grid-cols-3 gap-2">
                {(
                    [
                        ["achat", "Achat aliment"],
                        ["mouvement", "Perte / Retour"],
                        ["materiel", "Matériel"],
                    ] as const
                ).map(([k, label]) => (
                    <button
                        key={k}
                        onClick={() => setOnglet(k)}
                        className={`btn min-h-10! px-2! text-sm ${onglet === k ? "btn-primaire" : "btn-secondaire"}`}
                    >
                        {label}
                    </button>
                ))}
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
                            <option value="nouveau">+ Nouvel aliment</option>
                        </select>
                    </label>
                    {achat.feed_id === "nouveau" && (
                        <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">
                                    Nom de l'ingrédient *
                                </span>
                                <input
                                    className="champ"
                                    value={achat.feed_name}
                                    onChange={(e) =>
                                        setAchat((a) => ({
                                            ...a,
                                            feed_name: e.target.value,
                                        }))
                                    }
                                    placeholder="Maïs"
                                    list="suggestions-aliments"
                                />
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                    {[
                                        "Maïs",
                                        "Tourteau de soja",
                                        "Son de blé",
                                        "Coquillages",
                                        "CMV",
                                    ].map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() =>
                                                setAchat((a) => ({
                                                    ...a,
                                                    feed_id: "nouveau",
                                                    feed_name: s,
                                                }))
                                            }
                                            className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                                                achat.feed_name === s &&
                                                achat.feed_id === "nouveau"
                                                    ? "bg-green-800 text-white ring-green-800"
                                                    : "bg-white text-slate-600 ring-slate-300 active:bg-slate-100"
                                            }`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                                <datalist id="suggestions-aliments">
                                    {[
                                        "Maïs",
                                        "Tourteau de soja",
                                        "Son de blé",
                                        "Coquillages",
                                        "CMV",
                                        "Provende pondeuse",
                                    ].map((s) => (
                                        <option key={s} value={s} />
                                    ))}
                                </datalist>
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">
                                    Poids du sac (kg)
                                </span>
                                <input
                                    type="number"
                                    min={1}
                                    className="champ"
                                    value={achat.bag_weight}
                                    onChange={(e) =>
                                        setAchat((a) => ({
                                            ...a,
                                            bag_weight: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                        </div>
                    )}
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
                            {achat.amount_paid !== "" &&
                                Number(achat.amount_paid) < totalAchat && (
                                    <span className="text-xs text-slate-500">
                                        Reste à payer :{" "}
                                        {formatMontant(totalAchat - Number(achat.amount_paid))}{" "}
                                        F
                                    </span>
                                )}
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
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Fournisseur</span>
                            <input
                                className="champ"
                                value={achat.supplier_name}
                                onChange={(e) =>
                                    setAchat((a) => ({
                                        ...a,
                                        supplier_name: e.target.value,
                                    }))
                                }
                                placeholder="Nom du fournisseur"
                                list="fournisseurs"
                            />
                            <datalist id="fournisseurs">
                                {fournisseurs.map((f) => (
                                    <option key={f.id} value={f.name} />
                                ))}
                            </datalist>
                        </label>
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
                    </div>
                    {peutEcrire && (
                        <button onClick={envoyerAchat} disabled={envoi} className="btn-primaire">
                            {envoi ? "Enregistrement…" : "Enregistrer l'achat"}
                        </button>
                    )}
                </div>
            ) : onglet === "mouvement" ? (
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
            ) : onglet === "materiel" ? (
                <div className="flex flex-col gap-3">
                    <div className="carte flex flex-col gap-3">
                        <p className="font-bold">Nouvel achat de matériel</p>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Désignation</span>
                            <input
                                className="champ"
                                value={outil.name}
                                onChange={(e) =>
                                    setOutil((o) => ({ ...o, name: e.target.value }))
                                }
                                placeholder="Ex : 10 mangeoires, thermomètre…"
                            />
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Quantité</span>
                                <input
                                    type="number"
                                    min={1}
                                    className="champ"
                                    value={outil.quantity}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
                                            quantity: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Prix unitaire (F)</span>
                                <input
                                    type="number"
                                    min={0}
                                    className="champ"
                                    value={outil.unit_price}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
                                            unit_price: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">État</span>
                                <select
                                    className="champ"
                                    value={outil.condition}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
                                            condition: e.target.value,
                                        }))
                                    }
                                >
                                    <option value="neuf">Neuf</option>
                                    <option value="bon">Bon état</option>
                                    <option value="a_reparer">À réparer</option>
                                </select>
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Durée d'usage (mois)</span>
                                <input
                                    type="number"
                                    min={1}
                                    className="champ"
                                    value={outil.useful_months}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
                                            useful_months: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">
                                    Montant payé (F) — total{" "}
                                    {formatMontant(
                                        (Number(outil.quantity) || 0) *
                                            (Number(outil.unit_price) || 0)
                                    )}
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    className="champ"
                                    value={outil.amount_paid}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
                                            amount_paid: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Paiement</span>
                                <select
                                    className="champ"
                                    value={outil.payment_method}
                                    onChange={(e) =>
                                        setOutil((o) => ({
                                            ...o,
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
                        {peutEcrire && (
                            <button onClick={envoyerOutil} className="btn-primaire">
                                Enregistrer le matériel
                            </button>
                        )}
                    </div>

                    <section className="flex flex-col gap-2">
                        <h2 className="font-bold">Matériel de la ferme</h2>
                        {outils.length === 0 && (
                            <p className="carte text-slate-600">
                                Aucun matériel enregistré.
                            </p>
                        )}
                        {outils.map((t) => (
                            <div key={t.id} className="carte">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <p className="font-semibold">{t.name}</p>
                                        <p className="text-sm text-slate-500">
                                            {t.quantity} ×{" "}
                                            {formatMontant(t.unit_price)} F ·{" "}
                                            {ETATS_OUTIL[t.condition] ?? t.condition}
                                            {t.useful_months
                                                ? ` · ~${t.useful_months} mois d'usage`
                                                : ""}
                                        </p>
                                    </div>
                                    <span className="text-lg font-bold text-green-800">
                                        {formatMontant(t.total_price)} F
                                    </span>
                                </div>
                            </div>
                        ))}
                    </section>
                </div>
            ) : null}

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
                {stocks.map((s) => {
                    const kg = Number(s.stock_kg);
                    const sacs =
                        s.bag_weight_kg > 0 ? kg / Number(s.bag_weight_kg) : null;
                    const valeur =
                        s.price_per_kg != null ? kg * Number(s.price_per_kg) : null;
                    return (
                        <div key={s.feed_id} className="carte">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-semibold">{s.name}</p>
                                    <p className="text-sm text-slate-500">
                                        {sacs !== null
                                            ? `≈ ${sacs.toFixed(1)} sac(s) de ${s.bag_weight_kg} kg`
                                            : formatKg(kg)}
                                        {s.price_per_kg != null &&
                                            ` · ${formatMontant(Number(s.price_per_kg))} F/kg`}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className="text-lg font-bold text-green-800">
                                        {Math.round(kg)} kg
                                    </p>
                                    {valeur !== null && (
                                        <p className="text-xs text-slate-500">
                                            ≈ {formatMontant(valeur)} F
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </section>
        </div>
    );
}
