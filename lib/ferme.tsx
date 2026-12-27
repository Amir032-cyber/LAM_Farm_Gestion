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
import type { User } from "@supabase/supabase-js";
import type { Ferme, Membre, RoleMembre } from "@/lib/types";

interface ContexteFerme {
    ferme: Ferme | null;
    role: RoleMembre | null;
    membres: Membre[];
    user: User | null;
    chargement: boolean;
    peutVoirArgent: boolean;
    recharger: () => Promise<void>;
}

const Ctx = createContext<ContexteFerme>({
    ferme: null,
    role: null,
    membres: [],
    user: null,
    chargement: true,
    peutVoirArgent: false,
    recharger: async () => {},
});

export function FermeProvider({ children }: { children: ReactNode }) {
    const [ferme, setFerme] = useState<Ferme | null>(null);
    const [role, setRole] = useState<RoleMembre | null>(null);
    const [membres, setMembres] = useState<Membre[]>([]);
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
            .eq("farm_id", actif.farm_id);
        setFerme(f ?? null);
        setRole(actif.role as RoleMembre);
        setMembres(tous ?? []);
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
            value={{ ferme, role, membres, user, chargement, peutVoirArgent, recharger }}
        >
            {children}
        </Ctx.Provider>
    );
}

export function useFerme() {
    return useContext(Ctx);
}
