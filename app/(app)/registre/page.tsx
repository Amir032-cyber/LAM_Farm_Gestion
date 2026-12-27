"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { aujourdHuiISO, plateaux } from "@/lib/calculs";
import { enqueue } from "@/lib/horsligne/db";
import MentionInput from "@/components/MentionInput";
import type { Aliment, Bande, LogJournalier } from "@/lib/types";

function Compteur({
    valeur,
    onChange,
    label,
}: {
    valeur: number;
    onChange: (v: number) => void;
    label: string;
}) {
    return (
        <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
            <span className="font-medium">{label}</span>
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={() => onChange(Math.max(0, valeur - 1))}
                    className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-2xl font-bold ring-1 ring-slate-300 active:bg-slate-100"
                    aria-label={`Moins ${label}`}
                >
                    −
                </button>
                <span className="w-10 text-center text-xl font-bold">
                    {valeur}
                </span>
                <button
                    type="button"
                    onClick={() => onChange(valeur + 1)}
                    className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-2xl font-bold ring-1 ring-slate-300 active:bg-slate-100"
                    aria-label={`Plus ${label}`}
                >
                    +
                </button>
            </div>
        </div>
    );
}

export default function Registre() {
    const { ferme, role, annuaire } = useFerme();
    const supabase = createClient();
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [bandesActives, setBandesActives] = useState<Bande[]>([]);
    const [bandeId, setBandeId] = useState("");
    const [date, setDate] = useState(aujourdHuiISO());
    const [mortsMatin, setMortsMatin] = useState(0);
    const [mortsSoir, setMortsSoir] = useState(0);
    const [alimentKg, setAlimentKg] = useState("");
    const [eau, setEau] = useState("");
    const [plateauxSaisis, setPlateauxSaisis] = useState("");
    const [isoles, setIsoles] = useState("");
    const [casses, setCasses] = useState("");
    const [note, setNote] = useState("");
    const [aliments, setAliments] = useState<Aliment[]>([]);
    const [feedId, setFeedId] = useState("");
    const [existant, setExistant] = useState<LogJournalier | null>(null);
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);

    const chargerBandes = useCallback(async () => {
        if (!ferme) return;
        const { data } = await supabase
            .from("batches")
            .select("*")
            .eq("farm_id", ferme.id)
            .order("arrival_date", { ascending: false });
        const bs = (data ?? []) as Bande[];
        setBandes(bs);
        const actives = bs.filter((b) => b.status === "active");
        setBandesActives(actives);
        if (actives.length === 1) setBandeId(actives[0].id);
        const { data: fs } = await supabase
            .from("feeds")
            .select("*")
            .eq("farm_id", ferme.id);
        setAliments((fs ?? []) as Aliment[]);
    }, [ferme, supabase]);

    useEffect(() => {
        void chargerBandes();
    }, [chargerBandes]);

    // Charger la fiche existante du jour pour la bande choisie
    useEffect(() => {
        if (!bandeId || !ferme) {
            setExistant(null);
            return;
        }
        supabase
            .from("daily_logs")
            .select("*")
            .eq("batch_id", bandeId)
            .eq("log_date", date)
            .maybeSingle()
            .then(({ data }) => {
                const l = data as LogJournalier | null;
                setExistant(l);
                if (l) {
                    setMortsMatin(l.dead_morning);
                    setMortsSoir(l.dead_evening);
                    setAlimentKg(String(l.feed_kg || ""));
                    setEau(l.water_l ? String(l.water_l) : "");
                    const taille = ferme.eggs_per_tray;
                    const intacts = l.eggs_collected;
                    const pleins = Math.floor(intacts / taille);
                    const rest = intacts % taille;
                    setPlateauxSaisis(String(pleins));
                    setIsoles(String(rest));
                    setCasses(String(l.eggs_broken || ""));
                    setNote(l.note ?? "");
                    setFeedId(l.feed_id ?? "");
                }
            });
    }, [bandeId, date, ferme, supabase]);

    const oeufsCollectes =
        (Number(plateauxSaisis) || 0) * (ferme?.eggs_per_tray ?? 30) +
        (Number(isoles) || 0);
    const { pleins, intacts } = plateaux(
        oeufsCollectes,
        Number(casses) || 0,
        ferme?.eggs_per_tray ?? 30
    );

    async function enregistrer() {
        if (!ferme || !bandeId) return;
        setErreur(null);
        setMsg(null);

        const nbMorts = mortsMatin + mortsSoir;
        if (nbMorts < 0 || oeufsCollectes < 0) {
            setErreur("Valeurs invalides.");
            return;
        }
        if ((Number(casses) || 0) > oeufsCollectes) {
            setErreur("Plus d'œufs cassés que collectés.");
            return;
        }

        const payload = {
            batch_id: bandeId,
            log_date: date,
            dead_morning: mortsMatin,
            dead_evening: mortsSoir,
            feed_id: feedId || null,
            feed_kg: Number(alimentKg) || 0,
            water_l: eau === "" ? null : Number(eau),
            eggs_collected: oeufsCollectes,
            eggs_broken: Number(casses) || 0,
            note: note || null,
        };

        const opId = existant?.id ?? crypto.randomUUID();
        setEnvoi(true);
        try {
            if (!navigator.onLine) {
                const {
                    data: { user },
                } = await supabase.auth.getUser();
                if (user) {
                    await enqueue({
                        id: opId,
                        userId: user.id,
                        farmId: ferme.id,
                        type: "daily_log",
                        payload,
                        createdAt: Date.now(),
                        attempts: 0,
                    });
                    setMsg("Hors ligne : saisie gardée sur ce téléphone.");
                    return;
                }
            }
            const { error } = await supabase.rpc("upsert_daily_log", {
                p_op: opId,
                p_farm: ferme.id,
                p_batch: payload.batch_id,
                p_date: payload.log_date,
                p_dead_morning: payload.dead_morning,
                p_dead_evening: payload.dead_evening,
                p_feed_id: payload.feed_id,
                p_feed_kg: payload.feed_kg,
                p_water_l: payload.water_l,
                p_eggs_collected: payload.eggs_collected,
                p_eggs_broken: payload.eggs_broken,
                p_note: payload.note,
            });
            if (error) throw error;
            setMsg(existant ? "Fiche mise à jour." : "Fiche enregistrée.");
        } catch (err) {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (user) {
                await enqueue({
                    id: opId,
                    userId: user.id,
                    farmId: ferme.id,
                    type: "daily_log",
                    payload,
                    createdAt: Date.now(),
                    attempts: 0,
                });
                setMsg(
                    "Réseau indisponible : saisie gardée, sera envoyée au retour."
                );
            } else {
                setErreur(
                    err instanceof Error
                        ? err.message
                        : "Enregistrement impossible."
                );
            }
        } finally {
            setEnvoi(false);
        }
    }

    if (!ferme) return null;

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Registre du jour</h1>

            <div className="carte flex flex-col gap-3">
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Bande</span>
                    <select
                        className="champ"
                        value={bandeId}
                        onChange={(e) => setBandeId(e.target.value)}
                    >
                        <option value="">Choisir…</option>
                        {bandesActives.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.code} — {b.initial_count} oiseaux
                            </option>
                        ))}
                    </select>
                </label>
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Date</span>
                    <input
                        type="date"
                        className="champ"
                        value={date}
                        max={aujourdHuiISO()}
                        onChange={(e) => setDate(e.target.value)}
                    />
                </label>
            </div>

            {bandeId && (
                <div className="flex flex-col gap-3">
                    <div className="carte flex flex-col gap-1">
                        <span className="etiquette">Mortalité</span>
                        <div className="flex flex-col gap-2">
                            <Compteur
                                label="Morts le matin"
                                valeur={mortsMatin}
                                onChange={setMortsMatin}
                            />
                            <Compteur
                                label="Morts le soir"
                                valeur={mortsSoir}
                                onChange={setMortsSoir}
                            />
                        </div>
                    </div>

                    <div className="carte flex flex-col gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Aliment distribué</span>
                            <select
                                className="champ"
                                value={feedId}
                                onChange={(e) => setFeedId(e.target.value)}
                            >
                                <option value="">Choisir l'aliment</option>
                                {aliments.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Aliment (kg)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="decimal"
                                className="champ"
                                value={alimentKg}
                                onChange={(e) => setAlimentKg(e.target.value)}
                            />
                            <span className="text-xs text-slate-500">
                                Le stock diminue de la quantité distribuée.
                            </span>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Eau (litres)</span>
                            <input
                                type="number"
                                min={0}
                                inputMode="decimal"
                                className="champ"
                                value={eau}
                                onChange={(e) => setEau(e.target.value)}
                            />
                        </label>
                    </div>

                    <div className="carte">
                        <p className="etiquette mb-2">Œufs du jour</p>
                        <div className="grid grid-cols-3 gap-3">
                            <label className="flex flex-col gap-1">
                                <span className="text-sm">Plateaux</span>
                                <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    className="champ"
                                    value={plateauxSaisis}
                                    onChange={(e) =>
                                        setPlateauxSaisis(e.target.value)
                                    }
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="text-sm">Œufs isolés</span>
                                <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    className="champ"
                                    value={isoles}
                                    onChange={(e) => setIsoles(e.target.value)}
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="text-sm">Œufs cassés</span>
                                <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    className="champ"
                                    value={casses}
                                    onChange={(e) => setCasses(e.target.value)}
                                />
                            </label>
                        </div>
                        <p className="mt-2 text-sm font-medium text-slate-700">
                            {oeufsCollectes} œufs collectés → {pleins} plateau
                            {pleins > 1 ? "x" : ""} +{" "}
                            {intacts % (ferme.eggs_per_tray)} isolé
                            {intacts % (ferme.eggs_per_tray) > 1 ? "s" : ""}
                            {(Number(casses) || 0) > 0 &&
                                ` · ${casses} cassé${Number(casses) > 1 ? "s" : ""}`}
                        </p>
                    </div>

                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Observation</span>
                        <MentionInput
                            multiline
                            rows={2}
                            maxLength={500}
                            className="champ"
                            annuaire={annuaire}
                            value={note}
                            onChange={setNote}
                            placeholder="Ce qui est anormal aujourd'hui… (@ pour mentionner)"
                        />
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

                    <button
                        onClick={enregistrer}
                        disabled={envoi}
                        className="btn-primaire w-full"
                    >
                        {envoi
                            ? "Enregistrement…"
                            : existant
                              ? "Mettre à jour la fiche"
                              : "Enregistrer"}
                    </button>
                </div>
            )}

            {bandesActives.length === 0 && (
                <p className="text-center text-slate-600">
                    Aucune bande active. Les bandes clôturées ou vendues
                    n&apos;apparaissent plus ici.
                </p>
            )}
        </div>
    );
}
