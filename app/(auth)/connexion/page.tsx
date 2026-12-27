"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Connexion() {
    const [mode, setMode] = useState<"connexion" | "inscription">("connexion");
    const [email, setEmail] = useState("");
    const [motDePasse, setMotDePasse] = useState("");
    const [message, setMessage] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [chargement, setChargement] = useState(false);
    const router = useRouter();
    const supabase = createClient();

    async function soumettre(e: React.FormEvent) {
        e.preventDefault();
        setErreur(null);
        setMessage(null);
        setChargement(true);
        try {
            if (mode === "connexion") {
                const { error } = await supabase.auth.signInWithPassword({
                    email,
                    password: motDePasse,
                });
                if (error) throw error;
                router.push("/tableau-de-bord");
                router.refresh();
            } else {
                const { error } = await supabase.auth.signUp({
                    email,
                    password: motDePasse,
                    options: {
                        emailRedirectTo: `${location.origin}/tableau-de-bord`,
                    },
                });
                if (error) throw error;
                setMessage(
                    "Compte créé. Vérifiez votre e-mail puis connectez-vous."
                );
                setMode("connexion");
            }
        } catch (err) {
            setErreur(
                err instanceof Error
                    ? err.message
                    : "Une erreur est survenue. Réessayez."
            );
        } finally {
            setChargement(false);
        }
    }

    async function google() {
        const { error } = await supabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: `${location.origin}/tableau-de-bord` },
        });
        if (error) setErreur(error.message);
    }

    async function motDePasseOublie() {
        if (!email) {
            setErreur("Entrez d'abord votre e-mail.");
            return;
        }
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${location.origin}/connexion`,
        });
        setMessage(
            error
                ? error.message
                : "Lien de réinitialisation envoyé à votre e-mail."
        );
    }

    return (
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6">
            <div className="text-center">
                <h1 className="text-3xl font-bold text-green-800">AvicultPro</h1>
                <p className="mt-1 text-slate-600">
                    Gestion de votre ferme avicole
                </p>
            </div>

            <form onSubmit={soumettre} className="carte flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={() => setMode("connexion")}
                        className={`btn ${mode === "connexion" ? "btn-primaire" : "btn-secondaire"}`}
                    >
                        Connexion
                    </button>
                    <button
                        type="button"
                        onClick={() => setMode("inscription")}
                        className={`btn ${mode === "inscription" ? "btn-primaire" : "btn-secondaire"}`}
                    >
                        Inscription
                    </button>
                </div>

                <label className="flex flex-col gap-1">
                    <span className="etiquette">E-mail</span>
                    <input
                        type="email"
                        required
                        autoComplete="email"
                        className="champ"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    />
                </label>
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Mot de passe</span>
                    <input
                        type="password"
                        required
                        minLength={8}
                        autoComplete={
                            mode === "connexion" ? "current-password" : "new-password"
                        }
                        className="champ"
                        value={motDePasse}
                        onChange={(e) => setMotDePasse(e.target.value)}
                    />
                </label>

                {erreur && (
                    <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                        {erreur}
                    </p>
                )}
                {message && (
                    <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                        {message}
                    </p>
                )}

                <button type="submit" disabled={chargement} className="btn-primaire">
                    {chargement
                        ? "Patientez…"
                        : mode === "connexion"
                          ? "Se connecter"
                          : "Créer mon compte"}
                </button>
            </form>

            <button onClick={google} className="btn-secondaire">
                Continuer avec Google
            </button>

            {mode === "connexion" && (
                <button
                    onClick={motDePasseOublie}
                    className="text-center text-sm font-medium text-green-700 underline"
                >
                    Mot de passe oublié
                </button>
            )}
        </main>
    );
}
