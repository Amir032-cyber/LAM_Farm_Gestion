"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { aujourdHuiISO } from "@/lib/calculs";
import Logo from "@/components/Logo";

export default function CreerFerme() {
    const [nom, setNom] = useState("");
    const [localite, setLocalite] = useState("");
    const [devise, setDevise] = useState("XOF");
    const [plateau, setPlateau] = useState(30);
    const [solde, setSolde] = useState("");
    const [dateSolde, setDateSolde] = useState(aujourdHuiISO());
    const [erreur, setErreur] = useState<string | null>(null);
    const [chargement, setChargement] = useState(false);
    const router = useRouter();
    const { recharger } = useFerme();
    const supabase = createClient();

    async function creer(e: React.FormEvent) {
        e.preventDefault();
        setErreur(null);
        setChargement(true);
        try {
            const { error } = await supabase.rpc("create_farm", {
                p_name: nom,
                p_location: localite || null,
                p_currency: devise,
                p_eggs_per_tray: plateau,
                p_opening_balance: Number(solde) || 0,
                p_opening_balance_date: dateSolde || null,
            });
            if (error) throw error;
            await recharger();
            router.replace("/tableau-de-bord");
        } catch (err) {
            setErreur(
                err instanceof Error ? err.message : "Création impossible."
            );
        } finally {
            setChargement(false);
        }
    }

    return (
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6">
            <div className="flex items-center gap-3">
                <Logo taille={48} />
                <div>
                    <h1 className="text-2xl font-bold text-green-800">
                        Créez votre ferme
                    </h1>
                    <p className="mt-1 text-slate-600">
                        Quelques informations pour commencer.
                    </p>
                </div>
            </div>

            <form onSubmit={creer} className="carte flex flex-col gap-4">
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Nom de la ferme *</span>
                    <input
                        required
                        className="champ"
                        value={nom}
                        onChange={(e) => setNom(e.target.value)}
                        placeholder="Ex : Ferme de la famille"
                    />
                </label>
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Localité</span>
                    <input
                        className="champ"
                        value={localite}
                        onChange={(e) => setLocalite(e.target.value)}
                        placeholder="Ex : Bobo-Dioulasso"
                    />
                </label>
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Devise</span>
                        <select
                            className="champ"
                            value={devise}
                            onChange={(e) => setDevise(e.target.value)}
                        >
                            <option value="XOF">FCFA (XOF)</option>
                            <option value="XAF">FCFA (XAF)</option>
                            <option value="GNF">GNF</option>
                            <option value="EUR">EUR</option>
                        </select>
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Œufs / plateau</span>
                        <input
                            type="number"
                            min={1}
                            className="champ"
                            value={plateau}
                            onChange={(e) => setPlateau(Number(e.target.value))}
                        />
                    </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Solde de départ</span>
                        <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            className="champ"
                            value={solde}
                            onChange={(e) => setSolde(e.target.value)}
                            placeholder="0"
                        />
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Date du solde</span>
                        <input
                            type="date"
                            className="champ"
                            value={dateSolde}
                            onChange={(e) => setDateSolde(e.target.value)}
                        />
                    </label>
                </div>

                {erreur && (
                    <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                        {erreur}
                    </p>
                )}

                <button type="submit" disabled={chargement} className="btn-primaire">
                    {chargement ? "Création…" : "Créer la ferme"}
                </button>
            </form>
        </main>
    );
}
