"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { antiFormule, formatDate, formatMontant } from "@/lib/calculs";
import MentionInput from "@/components/MentionInput";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { avecCache } from "@/lib/horsligne/cache";
import { miroirLire } from "@/lib/horsligne/miroir";
import { telechargerCSV } from "@/lib/export";
import type { Bande, EcritureJournal } from "@/lib/types";

// Liste unifiée inspirée de la référence : les mêmes catégories
// sont proposées pour les recettes comme pour les dépenses.
const CATEGORIES: [string, string][] = [
    ["aliment", "Aliment"],
    ["veterinaire", "Santé"],
    ["achat_poussins", "Poussins"],
    ["main_oeuvre", "Main-d'œuvre"],
    ["eau_electricite", "Eau, électricité"],
    ["outillage", "Matériel"],
    ["salaire", "Salaire"],
    ["vente_oeufs", "Vente d'œufs"],
    ["vente_volailles", "Vente de volailles"],
    ["autre_vente", "Autre vente"],
    ["apport", "Apport du propriétaire"],
    ["retrait", "Retrait du propriétaire"],
    ["divers", "Divers"],
];

const LABELS: Record<string, string> = {
    achat_poussins: "Poussins",
    aliment: "Aliment",
    veterinaire: "Santé",
    outillage: "Matériel",
    salaire: "Salaire",
    main_oeuvre: "Main-d'œuvre",
    eau_electricite: "Eau, électricité",
    vente_oeufs: "Vente d'œufs",
    vente_plateaux: "Vente de plateaux",
    vente_volailles: "Vente de volailles",
    vente_plateaux_oeufs: "Vente d'œufs (plateaux)",
    vente_oeufs_casses: "Vente d'œufs cassés",
    vente_volailles_vives: "Vente de volailles",
    vente_poulets_reformes: "Vente de volailles",
    vente_fumier: "Vente de fumier",
    vente_autres: "Autre vente",
    autre_vente: "Autre vente",
    apport: "Apport du propriétaire",
    retrait: "Retrait du propriétaire",
    divers: "Divers",
};

export default function Journal() {
    const { ferme, role, peutVoirArgent, annuaire } = useFerme();
    const supabase = createClient();
    const [ecritures, setEcritures] = useState<EcritureJournal[]>([]);
    const [bandes, setBandes] = useState<Bande[]>([]);
    const [debut, setDebut] = useState(() => {
        const d = new Date();
        d.setDate(1);
        return d.toISOString().slice(0, 10);
    });
    const [fin, setFin] = useState(() => new Date().toISOString().slice(0, 10));
    const [form, setForm] = useState({
        direction: "depense" as "recette" | "depense",
        label: "",
        category: "divers",
        amount: "",
        method: "especes",
        date: new Date().toISOString().slice(0, 10),
        batch_id: "",
    });
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [annulation, setAnnulation] = useState<EcritureJournal | null>(null);
    const [motif, setMotif] = useState("");
    const [preuve, setPreuve] = useState<File | null>(null);
    const [envoi, setEnvoi] = useState(false);
    const [filtreType, setFiltreType] = useState<"tout" | "recette" | "depense">("tout");
    const [filtreCat, setFiltreCat] = useState("toutes");
    const [recherche, setRecherche] = useState("");
    const [apercu, setApercu] = useState<EcritureJournal | null>(null);

    const peutEcrire =
        role === "proprietaire" ||
        role === "gestionnaire" ||
        role === "comptable";

    const charger = useCallback(async () => {
        if (!ferme || !peutVoirArgent) return;
        type CacheJournal = { ecritures: EcritureJournal[]; bs: Bande[] };
        let d = await avecCache<CacheJournal>(
            `journal:${ferme.id}:${debut}:${fin}`,
            async () => {
                const [{ data }, { data: bs }] = await Promise.all([
                    supabase
                        .from("v_journal_balance")
                        .select("*")
                        .eq("farm_id", ferme.id)
                        .gte("entry_date", debut)
                        .lte("entry_date", fin)
                        .order("entry_date")
                        .order("created_at")
                        .order("id"),
                    supabase
                        .from("batches")
                        .select("id, code")
                        .eq("farm_id", ferme.id),
                ]);
                return {
                    ecritures: (data as EcritureJournal[]) ?? [],
                    bs: (bs as Bande[]) ?? [],
                };
            }
        );
        // Repli hors-ligne : miroir local IndexedDB quand rien n'est
        // encore en cache (première ouverture sans réseau).
        if (!d) {
            const [ejM, bsM] = await Promise.all([
                miroirLire<EcritureJournal>(
                    "v_journal_balance",
                    ferme.id
                ),
                miroirLire<Bande>("batches", ferme.id),
            ]);
            d = {
                ecritures: ejM
                    .filter(
                        (e) =>
                            e.entry_date >= debut && e.entry_date <= fin
                    )
                    .sort(
                        (a, b) =>
                            a.entry_date.localeCompare(b.entry_date) ||
                            String(a.created_at ?? "").localeCompare(
                                String(b.created_at ?? "")
                            ) ||
                            String(a.id).localeCompare(String(b.id)),
                    ),
                bs: bsM,
            };
        }
        if (!d) return;
        setEcritures(d.ecritures);
        setBandes(d.bs);
    }, [ferme, supabase, debut, fin, peutVoirArgent]);

    useEffect(() => {
        void charger();
    }, [charger]);

    const ecrituresFiltrees = useMemo(
        () =>
            ecritures.filter((e) => {
                if (filtreType !== "tout" && e.direction !== filtreType) return false;
                if (filtreCat !== "toutes" && e.category !== filtreCat) return false;
                if (
                    recherche &&
                    !e.label.toLowerCase().includes(recherche.toLowerCase())
                )
                    return false;
                return true;
            }),
        [ecritures, filtreType, filtreCat, recherche]
    );

    const categoriesDisponibles = useMemo(
        () => [...new Set(ecritures.map((e) => e.category))],
        [ecritures]
    );

    const totaux = useMemo(() => {
        let recettes = 0;
        let depenses = 0;
        for (const e of ecritures) {
            if (e.direction === "recette") recettes += Number(e.amount);
            else depenses += Number(e.amount);
        }
        return { recettes, depenses, solde: recettes - depenses };
    }, [ecritures]);

    async function ajouter(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        const montant = Number(form.amount);
        if (!form.label.trim() || !Number.isInteger(montant) || montant <= 0) {
            setErreur("Libellé et montant entier positif obligatoires.");
            return;
        }
        const opId = crypto.randomUUID();
        setEnvoi(true);
        try {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) throw new Error("Session expirée, reconnectez-vous.");

            // Photo de preuve : en ligne uniquement (le stockage exige le réseau)
            let attachment: string | null = null;
            if (preuve && navigator.onLine) {
                const ext =
                    preuve.name.split(".").pop()?.toLowerCase() || "jpg";
                attachment = `${ferme.id}/journal/${opId}.${ext}`;
                const { error: upErr } = await supabase.storage
                    .from("preuves")
                    .upload(attachment, preuve, {
                        contentType: preuve.type || "image/jpeg",
                    });
                if (upErr) {
                    setErreur(upErr.message);
                    return;
                }
            }

            const r = await envoyerOuFile({
                userId: user.id,
                farmId: ferme.id,
                type: "expense",
                opId,
                payload: {
                    date: form.date,
                    label: form.label.trim(),
                    category: form.category,
                    direction: form.direction,
                    amount: montant,
                    payment_method: form.method,
                    batch_id: form.batch_id || null,
                },
                enLigne: () =>
                    supabase.rpc("record_journal_entry", {
                        p_op: opId,
                        p_farm: ferme.id,
                        p_date: form.date,
                        p_label: form.label.trim(),
                        p_category: form.category,
                        p_direction: form.direction,
                        p_amount: montant,
                        p_method: form.method,
                        p_batch: form.batch_id || null,
                        p_attachment: attachment,
                    }),
            });
            if (r.statut === "erreur") throw new Error(r.erreur);

            setMsg(
                r.statut === "file"
                    ? "Hors ligne : écriture gardée, sera envoyée automatiquement."
                    : "Écriture enregistrée."
            );
            setForm((f) => ({ ...f, label: "", amount: "" }));
            setPreuve(null);
            if (r.statut === "envoye") void charger();
        } catch (err) {
            setErreur(
                err instanceof Error ? err.message : "Enregistrement impossible."
            );
        } finally {
            setEnvoi(false);
        }
    }

    async function confirmerAnnulation() {
        if (!ferme || !annulation || !motif.trim()) return;
        const { error } = await supabase.rpc("cancel_entry", {
            p_op: crypto.randomUUID(),
            p_entry: annulation.id,
            p_reason: motif.trim(),
        });
        if (error) {
            setErreur(error.message);
            return;
        }
        setAnnulation(null);
        setMotif("");
        setMsg("Écriture annulée (contre-passation créée).");
        void charger();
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

    function exporterCsv() {
        const lignes = [
            ["Date", "Libellé", "Recettes", "Dépenses", "Solde", "Catégorie"]
                .map(antiFormule)
                .join(";"),
            ...ecrituresFiltrees.map((e) =>
                [
                    e.entry_date,
                    antiFormule(e.label),
                    e.direction === "recette" ? e.amount : "",
                    e.direction === "depense" ? e.amount : "",
                    e.balance ?? "",
                    e.category,
                ].join(";")
            ),
        ];
        const blob = new Blob(["﻿" + lignes.join("\n")], {
            type: "text/csv;charset=utf-8",
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `journal-${debut}_${fin}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    if (!peutVoirArgent) {
        return (
            <p className="carte text-slate-700">
                Votre rôle ne donne pas accès à la comptabilité.
            </p>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Journal des recettes et dépenses</h1>
                <button onClick={exporterCsv} className="btn-secondaire min-h-10! px-3! text-sm">
                    Exporter CSV
                </button>
            </div>

            <div className="carte grid grid-cols-3 gap-2 text-center">
                <button
                    type="button"
                    onClick={() => setFiltreType("recette")}
                    className={`rounded-xl p-1 transition ${filtreType === "recette" ? "bg-green-50 ring-2 ring-green-600" : "hover:bg-slate-50"}`}
                >
                    <p className="etiquette">Recettes</p>
                    <p className="font-bold text-green-700">
                        {formatMontant(totaux.recettes)} F
                    </p>
                </button>
                <button
                    type="button"
                    onClick={() => setFiltreType("depense")}
                    className={`rounded-xl p-1 transition ${filtreType === "depense" ? "bg-red-50 ring-2 ring-red-500" : "hover:bg-slate-50"}`}
                >
                    <p className="etiquette">Dépenses</p>
                    <p className="font-bold text-red-700">
                        {formatMontant(totaux.depenses)} F
                    </p>
                </button>
                <button
                    type="button"
                    onClick={() => setFiltreType("tout")}
                    className={`rounded-xl p-1 transition ${filtreType === "tout" ? "bg-slate-100 ring-2 ring-slate-500" : "hover:bg-slate-50"}`}
                >
                    <p className="etiquette">Solde</p>
                    <p className="font-bold">{formatMontant(totaux.solde)} F</p>
                </button>
            </div>

            <div className="carte flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2">
                    <select
                        className="champ min-h-10!"
                        value={filtreType}
                        onChange={(e) =>
                            setFiltreType(
                                e.target.value as "tout" | "recette" | "depense"
                            )
                        }
                    >
                        <option value="tout">Tout</option>
                        <option value="recette">Recettes</option>
                        <option value="depense">Dépenses</option>
                    </select>
                    <select
                        className="champ min-h-10!"
                        value={filtreCat}
                        onChange={(e) => setFiltreCat(e.target.value)}
                    >
                        <option value="toutes">Catégories</option>
                        {categoriesDisponibles.map((c) => (
                            <option key={c} value={c}>
                                {LABELS[c] ?? c}
                            </option>
                        ))}
                    </select>
                </div>
                <button
                    type="button"
                    onClick={() =>
                        telechargerCSV(
                            `journal-${debut}-${fin}`,
                            [
                                "Date",
                                "Libellé",
                                "Catégorie",
                                "Type",
                                "Montant",
                                "Mode de paiement",
                                "Bande",
                            ],
                            ecrituresFiltrees.map((e) => [
                                e.entry_date,
                                e.label,
                                LABELS[e.category] ?? e.category,
                                e.direction === "recette"
                                    ? "Recette"
                                    : "Dépense",
                                e.direction === "recette"
                                    ? e.amount
                                    : -e.amount,
                                e.payment_method ?? "",
                                e.batch_id
                                    ? (bandes.find(
                                          (b) => b.id === e.batch_id
                                      )?.code ?? "")
                                    : "",
                            ])
                        )
                    }
                    className="btn-secondaire min-h-10! shrink-0 px-3! text-xs!"
                    title="Exporter en CSV (ouvrable dans Excel)"
                >
                    ⬇ Excel
                </button>
                <input
                    className="champ min-h-10!"
                    placeholder="Rechercher un libellé…"
                    value={recherche}
                    onChange={(e) => setRecherche(e.target.value)}
                />
            </div>

            <div className="carte flex gap-2">
                <input
                    type="date"
                    className="champ min-h-10!"
                    value={debut}
                    onChange={(e) => setDebut(e.target.value)}
                />
                <input
                    type="date"
                    className="champ min-h-10!"
                    value={fin}
                    onChange={(e) => setFin(e.target.value)}
                />
            </div>

            <div className="carte overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                    <thead>
                        <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                            <th className="py-2 pr-2">Date</th>
                            <th className="py-2 pr-2">Libellé</th>
                            <th className="py-2 pr-2 text-right">Recette</th>
                            <th className="py-2 pr-2 text-right">Dépense</th>
                            <th className="py-2 text-right">Solde</th>
                            {peutEcrire && <th className="py-2" />}
                        </tr>
                    </thead>
                    <tbody>
                        {ecrituresFiltrees.length === 0 && (
                            <tr>
                                <td
                                    colSpan={peutEcrire ? 6 : 5}
                                    className="py-4 text-center text-slate-500"
                                >
                                    Aucune écriture sur la période.
                                </td>
                            </tr>
                        )}
                        {ecrituresFiltrees.map((e) => (
                            <tr
                                key={e.id}
                                onClick={() => setApercu(e)}
                                className={`cursor-pointer border-b border-slate-100 transition hover:bg-green-50/60 ${
                                    e.reverses_id ? "text-slate-400 italic" : ""
                                }`}
                            >
                                <td className="py-2 pr-2 whitespace-nowrap">
                                    {formatDate(e.entry_date)}
                                </td>
                                <td className="py-2 pr-2 break-words">
                                    {e.label}
                                    {e.reverses_id && (
                                        <span className="ml-1 text-xs">
                                            (annulation)
                                        </span>
                                    )}
                                    {e.reason && (
                                        <span className="block text-xs text-slate-500">
                                            motif : {e.reason}
                                        </span>
                                    )}
                                    {e.attachment_path && (
                                        <button
                                            onClick={(ev) => {
                                                ev.stopPropagation();
                                                void voirPreuve(
                                                    e.attachment_path!
                                                );
                                            }}
                                            className="mt-0.5 block text-xs font-semibold text-green-800 underline"
                                        >
                                            📎 Voir la preuve
                                        </button>
                                    )}
                                </td>
                                <td className="py-2 pr-2 text-right text-green-700">
                                    {e.direction === "recette"
                                        ? formatMontant(e.amount)
                                        : ""}
                                </td>
                                <td className="py-2 pr-2 text-right text-red-700">
                                    {e.direction === "depense"
                                        ? formatMontant(e.amount)
                                        : ""}
                                </td>
                                <td className="py-2 text-right font-medium">
                                    {formatMontant(e.balance)} F
                                </td>
                                {peutEcrire && (
                                    <td className="py-2 pl-2 text-right">
                                        {!e.reverses_id && (
                                            <button
                                                onClick={(ev) => {
                                                    ev.stopPropagation();
                                                    setAnnulation(e);
                                                }}
                                                className="text-xs font-semibold text-red-700 underline"
                                            >
                                                Annuler
                                            </button>
                                        )}
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {peutEcrire && (
                <form onSubmit={ajouter} className="carte flex flex-col gap-3">
                    <p className="font-bold">Nouvelle écriture</p>
                    <div className="grid grid-cols-2 gap-2">
                        {(["depense", "recette"] as const).map((d) => (
                            <button
                                key={d}
                                type="button"
                                onClick={() => {
                                    setForm((f) => ({
                                        ...f,
                                        direction: d,
                                        category: d === "depense" ? "divers" : "divers",
                                    }));
                                }}
                                className={`btn ${form.direction === d ? "btn-primaire" : "btn-secondaire"}`}
                            >
                                {d === "depense" ? "Dépense" : "Recette"}
                            </button>
                        ))}
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Libellé</span>
                        <MentionInput
                            required
                            className="champ"
                            annuaire={annuaire}
                            value={form.label}
                            onChange={(v) =>
                                setForm((f) => ({ ...f, label: v }))
                            }
                            placeholder="Ex : Achat de 20 sacs de provende (@ pour mentionner)"
                        />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Catégorie</span>
                            <select
                                className="champ"
                                value={form.category}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        category: e.target.value,
                                    }))
                                }
                            >
                                {CATEGORIES.map(([v, l]) => (
                                    <option key={v} value={v}>
                                        {l}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Montant (F)</span>
                            <input
                                required
                                type="number"
                                min={1}
                                inputMode="numeric"
                                className="champ"
                                value={form.amount}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        amount: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Mode de paiement</span>
                            <select
                                className="champ"
                                value={form.method}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        method: e.target.value,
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
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Date</span>
                            <input
                                type="date"
                                className="champ"
                                value={form.date}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        date: e.target.value,
                                    }))
                                }
                            />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Bande (facultatif)</span>
                        <select
                            className="champ"
                            value={form.batch_id}
                            onChange={(e) =>
                                setForm((f) => ({
                                    ...f,
                                    batch_id: e.target.value,
                                }))
                            }
                        >
                            <option value="">Aucune</option>
                            {bandes.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.code}
                                </option>
                            ))}
                        </select>
                    </label>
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
                                📎 {preuve.name}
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
                    <button
                        type="submit"
                        disabled={envoi}
                        className="btn-primaire"
                    >
                        Enregistrer l'écriture
                    </button>
                </form>
            )}

            {/* Aperçu d'une écriture */}
            {apercu && (
                <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
                    onClick={() => setApercu(null)}
                >
                    <div
                        className="w-full max-w-md rounded-2xl bg-white p-5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <p
                                    className={`text-[11px] font-bold uppercase tracking-wide ${
                                        apercu.direction === "recette"
                                            ? "text-green-700"
                                            : "text-red-700"
                                    }`}
                                >
                                    {apercu.direction === "recette"
                                        ? "↑ Recette"
                                        : "↓ Dépense"}
                                    {apercu.reverses_id ? " · annulation" : ""}
                                </p>
                                <h2 className="mt-0.5 break-words text-lg font-bold">
                                    {apercu.label}
                                </h2>
                            </div>
                            <button
                                onClick={() => setApercu(null)}
                                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                            >
                                ✕
                            </button>
                        </div>
                        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                            <div>
                                <dt className="etiquette">Montant</dt>
                                <dd
                                    className={`font-bold ${
                                        apercu.direction === "recette"
                                            ? "text-green-700"
                                            : "text-red-700"
                                    }`}
                                >
                                    {formatMontant(apercu.amount)} F
                                </dd>
                            </div>
                            <div>
                                <dt className="etiquette">Solde après</dt>
                                <dd className="font-bold">
                                    {formatMontant(apercu.balance)} F
                                </dd>
                            </div>
                            <div>
                                <dt className="etiquette">Date</dt>
                                <dd>{formatDate(apercu.entry_date)}</dd>
                            </div>
                            <div>
                                <dt className="etiquette">Catégorie</dt>
                                <dd>{LABELS[apercu.category] ?? apercu.category}</dd>
                            </div>
                            <div>
                                <dt className="etiquette">Paiement</dt>
                                <dd className="capitalize">
                                    {(apercu.payment_method ?? "").replace(/_/g, " ")}
                                </dd>
                            </div>
                            <div>
                                <dt className="etiquette">Bande</dt>
                                <dd>
                                    {apercu.batch_id
                                        ? (bandes.find(
                                              (b) => b.id === apercu.batch_id
                                          )?.code ?? "—")
                                        : "—"}
                                </dd>
                            </div>
                            {apercu.reason && (
                                <div className="col-span-2">
                                    <dt className="etiquette">Motif</dt>
                                    <dd>{apercu.reason}</dd>
                                </div>
                            )}
                        </dl>
                        {apercu.attachment_path && (
                            <button
                                onClick={() =>
                                    void voirPreuve(apercu.attachment_path!)
                                }
                                className="btn-secondaire mt-4 w-full"
                            >
                                📎 Voir la preuve jointe
                            </button>
                        )}
                        {peutEcrire && !apercu.reverses_id && (
                            <button
                                onClick={() => {
                                    setApercu(null);
                                    setAnnulation(apercu);
                                }}
                                className="btn-danger mt-2 w-full"
                            >
                                Annuler cette écriture
                            </button>
                        )}
                    </div>
                </div>
            )}

            {annulation && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
                    <div className="w-full max-w-md rounded-2xl bg-white p-4">
                        <p className="font-bold">Annuler cette écriture ?</p>
                        <p className="mt-1 text-sm text-slate-600">
                            {formatDate(annulation.entry_date)} —{" "}
                            {annulation.label} — {formatMontant(annulation.amount)} F
                        </p>
                        <p className="mt-2 text-sm text-slate-600">
                            Une écriture inverse sera créée. L'originale reste
                            visible.
                        </p>
                        <label className="mt-3 flex flex-col gap-1">
                            <span className="etiquette">Motif (obligatoire)</span>
                            <input
                                className="champ"
                                value={motif}
                                onChange={(e) => setMotif(e.target.value)}
                                placeholder="Ex : erreur de montant"
                            />
                        </label>
                        <div className="mt-4 flex gap-2">
                            <button
                                onClick={() => {
                                    setAnnulation(null);
                                    setMotif("");
                                }}
                                className="btn-secondaire flex-1"
                            >
                                Retour
                            </button>
                            <button
                                onClick={confirmerAnnulation}
                                disabled={!motif.trim()}
                                className="btn-danger flex-1"
                            >
                                Annuler l'écriture
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
