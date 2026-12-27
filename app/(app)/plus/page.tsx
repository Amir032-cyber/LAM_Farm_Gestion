"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Bandage,
    ChevronRight,
    FileBarChart,
    LogOut,
    MessageCircle,
    Settings,
    ShoppingBasket,
    Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";

const LIENS = [
    { href: "/messages", label: "Messages", icon: MessageCircle },
    { href: "/bandes", label: "Bandes", icon: Users },
    { href: "/ventes", label: "Ventes et créances", icon: ShoppingBasket },
    { href: "/sante", label: "Santé", icon: Bandage },
    { href: "/bilans", label: "Bilans", icon: FileBarChart },
    { href: "/parametres", label: "Réglages", icon: Settings },
];

export default function Plus() {
    const router = useRouter();
    const { ferme, role, user } = useFerme();
    const supabase = createClient();

    async function quitter() {
        await supabase.auth.signOut();
        router.push("/connexion");
        router.refresh();
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="carte">
                <p className="text-lg font-bold">{user?.user_metadata?.full_name ?? user?.email ?? "Mon compte"}</p>
                <p className="text-sm text-slate-500">
                    {ferme?.name ?? ""}
                    {role ? ` · ${role}` : ""}
                </p>
            </div>

            <nav className="carte flex flex-col divide-y divide-slate-100 p-0">
                {LIENS.map(({ href, label, icon: Icon }) => (
                    <Link
                        key={href}
                        href={href}
                        className="flex items-center gap-3 px-4 py-4 text-base font-medium text-slate-800 active:bg-slate-50"
                    >
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 text-green-700">
                            <Icon size={20} />
                        </span>
                        <span className="flex-1">{label}</span>
                        <ChevronRight size={18} className="text-slate-400" />
                    </Link>
                ))}
            </nav>

            <button
                onClick={quitter}
                className="flex items-center justify-center gap-2 rounded-2xl bg-red-50 px-4 py-4 font-semibold text-red-700 active:bg-red-100"
            >
                <LogOut size={18} />
                Se déconnecter
            </button>
        </div>
    );
}
