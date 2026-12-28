"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { aujourdHuiISO } from "@/lib/calculs";
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";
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
        <div className="flex items-center justify-between rounded-xl border border-[#ded9cf] bg-white px-3 py-2">
            <span className="text-sm font-medium">{label}</span>
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={() => onChange(Math.max(0, valeur - 1))}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-xl font-bold text-slate-700 transition active:scale-95 active:bg-slate-200"
                    aria-label={`Moins ${label}`}
                >
                    −
                </button>
                <span className="w-10 text-center font-display text-2xl font-semibold">
                    {valeur}
                </span>
                <button
                    type="button"
                    onClick={() => onChange(valeur + 1)}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-green-800 text-xl font-bold text-white transition active:scale-95 active:bg-green-900"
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
    const [effectifs, setEffectifs] = useState<Map<string, number>>(new Map());
    const [dernieresFiches, setDernieresFiches] = useState<LogJournalier[]>([]);
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [envoi, setEnvoi] = useState(false);
    const [aUneFiche, setAUneFiche] = useState(false);
    const [saveEtat, setSaveEtat] = useState<"repos" | "brouillon" | "ok">("repos");
    const opIdRef = useRef("");
    const timerSave = useRef<ReturnType<typeof setTimeout> | null>(null);

    const chargerBandes = useCallback(async () => {
        if (!ferme) return;
        type CacheRegistre = {
            bs: Bande[];
            fs: Aliment[];
            ef: { batch_id: string; effectif_present: number }[];
            lf: LogJournalier[];
        };
        let data = await avecCache<CacheRegistre>(`registre:${ferme.id}`, async () => {
            const [{ data: bs }, { data: fs }, { data: ef }, { data: lf }] =
                await Promise.all([
                    supabase
                        .from("batches")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("arrival_date", { ascending: false }),
                    supabase
                        .from("feeds")
                        .select("*")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("v_batch_effectif")
                        .select("batch_id, effectif_present")
                        .eq("farm_id", ferme.id),
                    supabase
                        .from("daily_logs")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .order("log_date", { ascending: false })
                        .limit(10),
                ]);
            return {
                bs: (bs ?? []) as Bande[],
                fs: (fs ?? []) as Aliment[],
                ef: (ef ?? []) as {
                    batch_id: string;
                    effectif_present: number;
                }[],
                lf: (lf ?? []) as LogJournalier[],
            };
        });
        // Repli hors-ligne : miroir local IndexedDB quand rien n'est
        // encore en cache (première ouverture sans réseau).
        if (!data) {
            const [bsM, fsM, efM, lfM] = await Promise.all([
                miroirLire<Bande>("batches", ferme.id),
                miroirLire<Aliment>("feeds", ferme.id),
                miroirLire<{
                    batch_id: string;
                    effectif_present: number;
                }>("v_batch_effectif", ferme.id),
                miroirLire<LogJournalier>("daily_logs", ferme.id),
            ]);
            data = {
                bs: bsM.sort((a, b) =>
                    String(b.arrival_date).localeCompare(
                        String(a.arrival_date)
                    )
                ),
                fs: fsM,
                ef: efM,
                lf: lfM
                    .sort((a, b) =>
                        String(b.log_date).localeCompare(String(a.log_date))
                    )
                    .slice(0, 10),
            };
        }
        if (!data) return;
        const { bs, fs, ef, lf } = data;
        setBandes(bs);
        const actives = bs.filter((b) => b.status === "active");
        setBandesActives(actives);
        if (actives.length === 1) setBandeId(actives[0].id);
        setAliments(fs);
        setEffectifs(
            new Map(
                ef.map((e) => [e.batch_id, Number(e.effectif_present)])
            )
        );
        setDernieresFiches(lf);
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
        (async () => {
            let l: LogJournalier | null = null;
            if (navigator.onLine) {
                const { data } = await supabase
                    .from("daily_logs")
                    .select("*")
                    .eq("batch_id", bandeId)
                    .eq("log_date", date)
                    .maybeSingle();
                l = (data as LogJournalier | null) ?? null;
            }
            if (!l) {
                const logs = await miroirLire<LogJournalier>(
                    "daily_logs",
                    ferme.id
                );
                l =
                    logs.find(
                        (x) => x.batch_id === bandeId && x.log_date === date
                    ) ?? null;
            }
            setExistant(l);
            setAUneFiche(!!l);
            opIdRef.current = l?.id ?? crypto.randomUUID();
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
        })();
    }, [bandeId, date, ferme, supabase]);

    const oeufsCollectes =
        (Number(plateauxSaisis) || 0) * (ferme?.eggs_per_tray ?? 30) +
        (Number(isoles) || 0);
    const bandeChoisie = bandesActives.find((b) => b.id === bandeId);
    const effectifPresent = effectifs.get(bandeId) ?? bandeChoisie?.initial_count ?? 0;
    const tauxPonteLive =
        bandeChoisie?.kind === "pondeuses" &&
        effectifPresent > 0 &&
        oeufsCollectes > 0
            ? Math.round((oeufsCollectes / effectifPresent) * 100)
            : null;

    async function sauvegarder(silencieux = false) {
        if (!ferme || !bandeChoisie) return;
        if (!silencieux) {
            setErreur(null);
            setMsg(null);
        }

        if (date > aujourdHuiISO()) {
            setErreur("La date ne peut pas être dans le futur.");
            return;
        }
        if (date < bandeChoisie.arrival_date) {
            setErreur("Cette date est avant l'arrivée de la bande.");
            return;
        }
        const nbMorts = mortsMatin + mortsSoir;
        if (nbMorts > effectifPresent) {
            setErreur("Ce nombre dépasse les oiseaux présents. Vérifiez la saisie.");
            return;
        }
        if ((Number(casses) || 0) > oeufsCollectes) {
            setErreur("Il y a plus d'œufs cassés que d'œufs collectés.");
            return;
        }
        if (
            !silencieux &&
            oeufsCollectes > effectifPresent - nbMorts &&
            !window.confirm("Plus d'œufs que de poules. Confirmez le nombre ?")
        ) {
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

        if (!opIdRef.current) opIdRef.current = crypto.randomUUID();
        const opId = opIdRef.current;
        if (!silencieux) setEnvoi(true);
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
            setAUneFiche(true);
            setSaveEtat("ok");
            if (!silencieux) {
                setMsg(existant ? "Fiche mise à jour." : "Fiche enregistrée.");
            }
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
                setSaveEtat("brouillon");
                if (!silencieux) {
                    setMsg(
                        "Réseau indisponible : saisie gardée, sera envoyée au retour."
                    );
                }
            } else if (!silencieux) {
                setErreur(
                    err instanceof Error
                        ? err.message
                        : "Enregistrement impossible."
                );
            }
        } finally {
            if (!silencieux) setEnvoi(false);
        }
    }

    // ---------- Enregistrement automatique (brouillon) ----------
    const champsRemplis = !!(
        mortsMatin ||
        mortsSoir ||
        alimentKg !== "" ||
        eau !== "" ||
        plateauxSaisis !== "" ||
        isoles !== "" ||
        casses !== "" ||
        note ||
        feedId
    );

    useEffect(() => {
        if (!bandeId || !champsRemplis) {
            setSaveEtat("repos");
            return;
        }
        setSaveEtat("brouillon");
        if (timerSave.current) clearTimeout(timerSave.current);
        timerSave.current = setTimeout(() => {
            void sauvegarder(true);
        }, 1500);
        return () => {
            if (timerSave.current) clearTimeout(timerSave.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        bandeId,
        date,
        champsRemplis,
        mortsMatin,
        mortsSoir,
        alimentKg,
        eau,
        plateauxSaisis,
        isoles,
        casses,
        note,
        feedId,
    ]);

    if (!ferme) return null;

    const codeBande = (id: string) =>
        bandes.find((b) => b.id === id)?.code ?? "?";

    return (
        <div className="flex flex-col gap-5">
            <h1 className="text-xl font-bold">Registre du jour</h1>

            {bandesActives.length === 0 ? (
                <div className="carte flex flex-col gap-3">
                    <p className="text-slate-600">
                        Il faut d&apos;abord une bande active pour saisir le
                        registre.
                    </p>
                    <a href="/bandes" className="btn-primaire text-center">
                        Créer une bande
                    </a>
                </div>
            ) : (
                <div className="carte flex flex-col gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Bande</span>
                        <select
                            className="champ"
                            value={bandeId}
                            onChange={(e) => setBandeId(e.target.value)}
                        >
                            <option value="">Choisir une bande</option>
                            {bandesActives.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.code} —{" "}
                                    {effectifs.get(b.id) ?? b.initial_count}{" "}
                                    oiseaux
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

                    {aUneFiche && (
                        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                            Une fiche existe déjà ce jour : votre saisie la
                            complète.
                        </p>
                    )}

                    {bandeId && (
                        <>
                            <Compteur
                                label="Morts matin"
                                valeur={mortsMatin}
                                onChange={setMortsMatin}
                            />
                            <Compteur
                                label="Morts soir"
                                valeur={mortsSoir}
                                onChange={setMortsSoir}
                            />

                            {aliments.length > 0 && (
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">
                                        Aliment distribué
                                    </span>
                                    <select
                                        className="champ"
                                        value={feedId}
                                        onChange={(e) =>
                                            setFeedId(e.target.value)
                                        }
                                    >
                                        <option value="">
                                            Choisir l&apos;aliment
                                        </option>
                                        {aliments.map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.name}
                                            </option>
                                        ))}
                                    </select>
                                    <span className="text-xs text-slate-500">
                                        Le stock diminue de la quantité
                                        distribuée.
                                    </span>
                                </label>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <label className="flex flex-col gap-1">
                                    <span className="text-sm font-medium">
                                        Aliment (kg)
                                    </span>
                                    <input
                                        type="number"
                                        min={0}
                                        inputMode="decimal"
                                        className="champ"
                                        value={alimentKg}
                                        onChange={(e) =>
                                            setAlimentKg(e.target.value)
                                        }
                                    />
                                </label>
                                <label className="flex flex-col gap-1">
                                    <span className="text-sm font-medium">
                                        Eau (litres)
                                    </span>
                                    <input
                                        type="number"
                                        min={0}
                                        inputMode="decimal"
                                        className="champ"
                                        value={eau}
                                        onChange={(e) => setEau(e.target.value)}
                                    />
                                </label>
                                <label className="flex flex-col gap-1">
                                    <span className="text-sm font-medium">
                                        Plateaux
                                    </span>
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
                                    <span className="text-sm font-medium">
                                        Œufs isolés
                                    </span>
                                    <input
                                        type="number"
                                        min={0}
                                        inputMode="numeric"
                                        className="champ"
                                        value={isoles}
                                        onChange={(e) => setIsoles(e.target.value)}
                                    />
                                </label>
                            </div>

                            <label className="flex flex-col gap-1">
                                <span className="text-sm font-medium">
                                    Œufs cassés
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    inputMode="numeric"
                                    className="champ"
                                    value={casses}
                                    onChange={(e) => setCasses(e.target.value)}
                                />
                                <span className="text-xs text-slate-500">
                                    {oeufsCollectes} œufs collectés
                                    {tauxPonteLive !== null &&
                                        ` · taux de ponte ≈ ${tauxPonteLive} %`}
                                </span>
                            </label>

                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Observation</span>
                                <MentionInput
                                    multiline
                                    rows={3}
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

                            {saveEtat === "ok" && (
                                <p className="text-center text-xs font-medium text-green-700">
                                    ✓ Fiche enregistrée automatiquement
                                </p>
                            )}
                            {saveEtat === "brouillon" && (
                                <p className="text-center text-xs text-slate-400">
                                    Brouillon — enregistrement automatique…
                                </p>
                            )}

                            <button
                                onClick={() => sauvegarder()}
                                disabled={envoi}
                                className="btn-primaire w-full"
                            >
                                {envoi
                                    ? "Enregistrement…"
                                    : aUneFiche
                                      ? "Mettre à jour la fiche"
                                      : "Enregistrer"}
                            </button>
                        </>
                    )}
                </div>
            )}

            {dernieresFiches.length > 0 && (
                <div>
                    <h2 className="mb-2 text-base font-semibold">
                        Dernières fiches
                    </h2>
                    <div className="flex flex-col gap-2">
                        {dernieresFiches.map((f) => {
                            const nbMorts =
                                (f.dead_morning || 0) + (f.dead_evening || 0);
                            return (
                                <button
                                    key={f.id}
                                    onClick={() => {
                                        setBandeId(f.batch_id);
                                        setDate(f.log_date);
                                        window.scrollTo({
                                            top: 0,
                                            behavior: "smooth",
                                        });
                                    }}
                                    className="flex w-full items-center justify-between rounded-xl border border-[#ded9cf] bg-white p-3 text-left text-sm transition active:bg-slate-50"
                                >
                                    <span className="font-medium">
                                        <b>
                                            {new Date(
                                                f.log_date + "T00:00:00"
                                            ).toLocaleDateString("fr-FR", {
                                                day: "numeric",
                                                month: "short",
                                            })}
                                        </b>{" "}
                                        · {codeBande(f.batch_id)}
                                    </span>
                                    <span className="text-slate-500">
                                        {nbMorts} morts · {f.eggs_collected || 0}{" "}
                                        œufs
                                        {f.laying_rate != null &&
                                            ` · ${f.laying_rate} %`}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
