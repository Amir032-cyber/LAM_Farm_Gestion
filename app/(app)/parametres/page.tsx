"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate } from "@/lib/calculs";
import type { Membre, RoleMembre } from "@/lib/types";

const ROLES: { value: RoleMembre; label: string }[] = [
    { value: "gestionnaire", label: "Gestionnaire" },
    { value: "veterinaire", label: "Vétérinaire" },
    { value: "comptable", label: "Comptable" },
    { value: "ouvrier", label: "Ouvrier" },
];

export default function Parametres() {
    const { ferme, role, membres, recharger } = useFerme();
    const supabase = createClient();
    const [invitation, setInvitation] = useState({ email: "", role: "ouvrier" as RoleMembre });
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [audit, setAudit] = useState<
        { id: number; tool: string; status: string; created_at: string }[]
    >([]);

    const estProprio = role === "proprietaire";
    const estGestionnaire = role === "gestionnaire";

    const chargerAudit = useCallback(async () => {
        if (!ferme || !estProprio) return;
        const { data } = await supabase
            .from("ai_audit_logs")
            .select("id, tool, status, created_at")
            .eq("farm_id", ferme.id)
            .order("created_at", { ascending: false })
            .limit(20);
        setAudit((data as typeof audit) ?? []);
    }, [ferme, supabase, estProprio]);

    useEffect(() => {
        void chargerAudit();
    }, [chargerAudit]);

    async function inviter(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        const { error } = await supabase.from("farm_invitations").insert({
            farm_id: ferme.id,
            email: invitation.email.trim().toLowerCase(),
            role: invitation.role,
        });
        if (error) {
            setErreur(error.message.includes("duplicate")
                ? "Une invitation existe déjà pour cette adresse et ce rôle."
                : error.message);
            return;
        }
        setMsg(
            `Invitation créée pour ${invitation.email}. Le lien est valable 7 jours (envoyé par e-mail si SMTP configuré).`
        );
        setInvitation({ email: "", role: "ouvrier" });
    }

    async function changerRole(m: Membre, nouveau: RoleMembre) {
        if (!estProprio || m.role === "proprietaire") return;
        const { error } = await supabase
            .from("farm_members")
            .update({ role: nouveau })
            .eq("farm_id", m.farm_id)
            .eq("user_id", m.user_id);
        if (error) setErreur(error.message);
        else await recharger();
    }

    async function retirer(m: Membre) {
        if (!estProprio || m.role === "proprietaire") return;
        const { error } = await supabase
            .from("farm_members")
            .update({ status: "revoked" })
            .eq("farm_id", m.farm_id)
            .eq("user_id", m.user_id);
        if (error) setErreur(error.message);
        else await recharger();
    }

    if (!ferme) return null;

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Réglages</h1>

            <section className="carte">
                <h2 className="mb-2 font-bold">Ferme</h2>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                        <dt className="etiquette">Nom</dt>
                        <dd className="font-semibold">{ferme.name}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Localité</dt>
                        <dd className="font-semibold">{ferme.location ?? "—"}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Devise</dt>
                        <dd className="font-semibold">{ferme.currency}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Œufs / plateau</dt>
                        <dd className="font-semibold">{ferme.eggs_per_tray}</dd>
                    </div>
                </dl>
            </section>

            {(estProprio || estGestionnaire) && (
                <section className="carte">
                    <h2 className="mb-2 font-bold">Membres</h2>
                    <ul className="mb-3 flex flex-col gap-2">
                        {membres.map((m) => (
                            <li
                                key={m.user_id}
                                className="flex items-center justify-between rounded-xl bg-slate-50 p-3"
                            >
                                <div>
                                    <p className="text-sm font-semibold">
                                        {m.user_id.slice(0, 8)}…
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {m.status}
                                    </p>
                                </div>
                                {estProprio && m.role !== "proprietaire" && (
                                    <div className="flex items-center gap-2">
                                        <select
                                            className="champ min-h-9! w-auto! px-2! text-sm"
                                            value={m.role}
                                            onChange={(e) =>
                                                void changerRole(
                                                    m,
                                                    e.target.value as RoleMembre
                                                )
                                            }
                                        >
                                            {ROLES.map((r) => (
                                                <option key={r.value} value={r.value}>
                                                    {r.label}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            onClick={() => void retirer(m)}
                                            className="text-xs font-semibold text-red-700 underline"
                                        >
                                            Retirer
                                        </button>
                                    </div>
                                )}
                                {!estProprio && (
                                    <span className="text-sm font-medium capitalize">
                                        {m.role}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                    <form onSubmit={inviter} className="flex flex-col gap-2">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Inviter par e-mail</span>
                            <input
                                type="email"
                                required
                                className="champ"
                                value={invitation.email}
                                onChange={(e) =>
                                    setInvitation((i) => ({
                                        ...i,
                                        email: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Rôle</span>
                            <select
                                className="champ"
                                value={invitation.role}
                                onChange={(e) =>
                                    setInvitation((i) => ({
                                        ...i,
                                        role: e.target.value as RoleMembre,
                                    }))
                                }
                            >
                                {ROLES.map((r) => (
                                    <option key={r.value} value={r.value}>
                                        {r.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button type="submit" className="btn-primaire">
                            Envoyer l'invitation
                        </button>
                    </form>
                </section>
            )}

            {estProprio && audit.length > 0 && (
                <section className="carte">
                    <h2 className="mb-2 font-bold">Actions de Avicult IA</h2>
                    <ul className="flex flex-col gap-1 text-sm">
                        {audit.map((a) => (
                            <li
                                key={a.id}
                                className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"
                            >
                                <span className="font-medium">{a.tool}</span>
                                <span className="text-slate-500">
                                    {a.status} · {formatDate(a.created_at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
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
        </div>
    );
}
