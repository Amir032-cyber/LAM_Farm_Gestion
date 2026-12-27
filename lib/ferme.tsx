"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { urlAvatar } from "@/lib/avatar";
import type { User } from "@supabase/supabase-js";
import type {
    ContactEquipe,
    Ferme,
    Membre,
    MemberName,
    RoleMembre,
} from "@/lib/types";

interface ContexteFerme {
    ferme: Ferme | null;
    role: RoleMembre | null;
    membres: Membre[];
    annuaire: ContactEquipe[];
    avatarUrl: string | null;
    user: User | null;
    chargement: boolean;
    peutVoirArgent: boolean;
    recharger: () => Promise<void>;
}

const Ctx = createContext<ContexteFerme>({
    ferme: null,
    role: null,
    membres: [],
    annuaire: [],
    avatarUrl: null,
    user: null,
    chargement: true,
    peutVoirArgent: false,
    recharger: async () => {},
});

export function FermeProvider({ children }: { children: ReactNode }) {
    const [ferme, setFerme] = useState<Ferme | null>(null);
    const [role, setRole] = useState<RoleMembre | null>(null);
    const [membres, setMembres] = useState<Membre[]>([]);
    const [annuaire, setAnnuaire] = useState<ContactEquipe[]>([]);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
    const [user, setUser] = useState<User | null>(null);
    const [chargement, setChargement] = useState(true);
    const supabase = createClient();

    const recharger = useCallback(async () => {
        setChargement(true);
        const {
            data: { user },
        } = await supabase.auth.getUser();
        setUser(user ?? null);
        if (!user) {
            setFerme(null);
            setRole(null);
            setMembres([]);
            setAnnuaire([]);
            setAvatarUrl(null);
            setChargement(false);
            return;
        }
        const { data: ms } = await supabase
            .from("farm_members")
            .select("farm_id, user_id, role, status")
            .eq("user_id", user.id)
            .eq("status", "active");
        const actif = (ms ?? []).find((m) => m.status === "active");
        if (!actif) {
            setFerme(null);
            setRole(null);
            setMembres([]);
            setAnnuaire([]);
            setAvatarUrl(null);
            setChargement(false);
            return;
        }
        const { data: f } = await supabase
            .from("farms")
            .select("*")
            .eq("id", actif.farm_id)
            .single();
        const { data: tous } = await supabase
            .from("farm_members")
            .select("farm_id, user_id, role, status")
            .eq("farm_id", actif.farm_id)
            .eq("status", "active");
        const { data: noms } = await supabase
            .from("member_names")
            .select("farm_id, user_id, display_name, fonction, avatar_path")
            .eq("farm_id", actif.farm_id);
        const nomsParUser = new Map(
            ((noms as MemberName[]) ?? []).map((n) => [n.user_id, n])
        );
        const contacts: ContactEquipe[] = (tous ?? []).map((m) => {
            const n = nomsParUser.get(m.user_id);
            const meta =
                m.user_id === user.id
                    ? (user.user_metadata?.full_name as string | undefined)
                    : undefined;
            const label =
                n?.display_name?.trim() ||
                meta?.trim() ||
                `Membre (${m.role})`;
            return {
                user_id: m.user_id,
                label,
                detail: [m.role, n?.fonction].filter(Boolean).join(" · "),
                avatar_url: urlAvatar(n?.avatar_path),
            };
        });
        setFerme(f ?? null);
        setRole(actif.role as RoleMembre);
        setMembres(tous ?? []);
        setAnnuaire(contacts);
        setAvatarUrl(
            contacts.find((c) => c.user_id === user.id)?.avatar_url ?? null
        );
        setChargement(false);
    }, [supabase]);

    useEffect(() => {
        void recharger();
    }, [recharger]);

    const peutVoirArgent =
        role === "proprietaire" ||
        role === "gestionnaire" ||
        role === "comptable";

    return (
        <Ctx.Provider
            value={{ ferme, role, membres, annuaire, avatarUrl, user, chargement, peutVoirArgent, recharger }}
        >
            {children}
        </Ctx.Provider>
    );
}

export function useFerme() {
    return useContext(Ctx);
}
