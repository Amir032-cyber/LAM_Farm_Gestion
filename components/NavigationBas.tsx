"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    BookOpen,
    Egg,
    Home,
    Menu,
    Package,
    Stethoscope,
    Wallet,
} from "lucide-react";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";

const NAV = [
    { href: "/tableau-de-bord", label: "Accueil", icon: Home },
    { href: "/registre", label: "Registre", icon: BookOpen },
    { href: "/journal", label: "Argent", icon: Wallet },
    { href: "/stock", label: "Stock", icon: Package },
];

const PLUS = [
    { href: "/bandes", label: "Bandes" },
    { href: "/ventes", label: "Ventes" },
    { href: "/sante", label: "Santé" },
    { href: "/bilans", label: "Bilans" },
    { href: "/parametres", label: "Réglages" },
];

export default function NavigationBas() {
    const pathname = usePathname();
    const router = useRouter();
    const [menu, setMenu] = useState(false);
    const { ferme, role } = useFerme();
    const supabase = createClient();

    async function quitter() {
        await supabase.auth.signOut();
        router.push("/connexion");
        router.refresh();
    }

    return (
        <>
            <header className="sticky top-0 z-40 flex items-center justify-between bg-green-800 px-4 py-3 text-white">
                <div className="min-w-0">
                    <p className="truncate text-lg font-bold">
                        {ferme?.name ?? "LAM Farm"}
                    </p>
                    {role && (
                        <p className="text-xs capitalize text-green-100">
                            {role}
                        </p>
                    )}
                </div>
                <button
                    onClick={() => setMenu((m) => !m)}
                    className="rounded-xl p-2 hover:bg-green-700"
                    aria-label="Menu"
                >
                    <Menu size={24} />
                </button>
            </header>

            {menu && (
                <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setMenu(false)}>
                    <div
                        className="absolute right-0 top-0 flex h-full w-72 flex-col gap-1 bg-white p-4 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <p className="mb-2 text-sm font-semibold text-slate-500">
                            Plus
                        </p>
                        {PLUS.map((l) => (
                            <Link
                                key={l.href}
                                href={l.href}
                                onClick={() => setMenu(false)}
                                className="rounded-xl px-3 py-3 text-base font-medium text-slate-800 hover:bg-slate-100"
                            >
                                {l.label}
                            </Link>
                        ))}
                        <Link
                            href="/sante"
                            onClick={() => setMenu(false)}
                            className="mt-2 flex items-center gap-2 rounded-xl px-3 py-3 text-base font-medium text-slate-800 hover:bg-slate-100"
                        >
                            <Stethoscope size={18} /> Santé
                        </Link>
                        <Link
                            href="/bandes"
                            onClick={() => setMenu(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-3 text-base font-medium text-slate-800 hover:bg-slate-100"
                        >
                            <Egg size={18} /> Bandes
                        </Link>
                        <button
                            onClick={quitter}
                            className="mt-auto rounded-xl bg-red-50 px-3 py-3 text-left font-medium text-red-700"
                        >
                            Se déconnecter
                        </button>
                    </div>
                </div>
            )}

            <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
                {NAV.map(({ href, label, icon: Icon }) => {
                    const actif = pathname.startsWith(href);
                    return (
                        <Link
                            key={href}
                            href={href}
                            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                                actif ? "text-green-700" : "text-slate-500"
                            }`}
                        >
                            <Icon size={22} strokeWidth={actif ? 2.5 : 2} />
                            {label}
                        </Link>
                    );
                })}
            </nav>
        </>
    );
}
