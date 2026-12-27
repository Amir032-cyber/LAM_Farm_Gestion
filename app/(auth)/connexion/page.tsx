"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Egg, Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

function LogoGoogle() {
    return (
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path
                fill="#FFC107"
                d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.5 6.1 29.5 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z"
            />
            <path
                fill="#FF3D00"
                d="M6.3 14.7l6.6 4.8C14.7 16.1 19 13 24 13c3.1 0 5.9 1.2 8 3l5.7-5.7C34.5 6.1 29.5 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
            />
            <path
                fill="#4CAF50"
                d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
            />
            <path
                fill="#1976D2"
                d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
            />
        </svg>
    );
}

export default function Connexion() {
    const [mode, setMode] = useState<"connexion" | "inscription">("connexion");
    const [email, setEmail] = useState("");
    const [motDePasse, setMotDePasse] = useState("");
    const [voirMotDePasse, setVoirMotDePasse] = useState(false);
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
        setErreur(null);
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
            <div className="flex flex-col items-center gap-3 text-center">
                <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-green-700 text-white shadow-lg">
                    <Egg size={40} strokeWidth={2.2} />
                </div>
                <div>
                    <h1 className="text-3xl font-bold text-green-800">
                        AvicultPro
                    </h1>
                    <p className="mt-1 text-slate-600">
                        Gestion intelligente de votre ferme avicole
                    </p>
                </div>
            </div>

            <form onSubmit={soumettre} className="carte flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                    {(["connexion", "inscription"] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => {
                                setMode(m);
                                setErreur(null);
                                setMessage(null);
                            }}
                            className={`min-h-11 rounded-lg text-sm font-semibold transition-colors ${
                                mode === m
                                    ? "bg-white text-green-800 shadow-sm"
                                    : "text-slate-500"
                            }`}
                        >
                            {m === "connexion" ? "Connexion" : "Inscription"}
                        </button>
                    ))}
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
                        placeholder="vous@exemple.com"
                    />
                </label>
                <label className="flex flex-col gap-1">
                    <span className="etiquette">Mot de passe</span>
                    <div className="relative">
                        <input
                            type={voirMotDePasse ? "text" : "password"}
                            required
                            minLength={8}
                            autoComplete={
                                mode === "connexion"
                                    ? "current-password"
                                    : "new-password"
                            }
                            className="champ pr-12"
                            value={motDePasse}
                            onChange={(e) => setMotDePasse(e.target.value)}
                            placeholder="8 caractères minimum"
                        />
                        <button
                            type="button"
                            onClick={() => setVoirMotDePasse((v) => !v)}
                            aria-label={
                                voirMotDePasse
                                    ? "Masquer le mot de passe"
                                    : "Afficher le mot de passe"
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                        >
                            {voirMotDePasse ? (
                                <EyeOff size={18} />
                            ) : (
                                <Eye size={18} />
                            )}
                        </button>
                    </div>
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

            <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="h-px flex-1 bg-slate-300" />
                ou continuer avec
                <span className="h-px flex-1 bg-slate-300" />
            </div>

            <button
                onClick={google}
                className="flex min-h-12 w-full items-center justify-center gap-3 rounded-2xl bg-white text-base font-semibold text-slate-700 shadow-sm ring-1 ring-slate-300 transition hover:bg-slate-50 active:bg-slate-100"
            >
                <LogoGoogle />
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

            <p className="text-center text-xs text-slate-400">
                En continuant, vous acceptez les conditions d'utilisation
                d'AvicultPro.
            </p>
        </main>
    );
}
