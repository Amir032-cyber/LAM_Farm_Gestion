"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    BookOpen,
    Ellipsis,
    Home,
    Package,
    Wallet,
} from "lucide-react";
import { useFerme } from "@/lib/ferme";

const NAV = [
    { href: "/tableau-de-bord", label: "Accueil", icon: Home },
    { href: "/registre", label: "Registre", icon: BookOpen },
    { href: "/journal", label: "Argent", icon: Wallet },
    { href: "/stock", label: "Stock", icon: Package },
    { href: "/plus", label: "Plus", icon: Ellipsis },
];

// Pages rattachées à l'onglet « Plus »
const PLUS_PREFIXES = ["/plus", "/bandes", "/ventes", "/sante", "/bilans", "/parametres"];

export default function NavigationBas() {
    const pathname = usePathname();
    const { ferme, role } = useFerme();

    return (
        <>
            <header className="sticky top-0 z-40 flex items-center justify-between bg-green-800 px-4 py-3 text-white">
                <div className="min-w-0">
                    <p className="truncate text-lg font-bold">
                        {ferme?.name ?? "AvicultPro"}
                    </p>
                    {role && (
                        <p className="text-xs capitalize text-green-100">
                            {role}
                        </p>
                    )}
                </div>
            </header>

            <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
                {NAV.map(({ href, label, icon: Icon }) => {
                    const actif =
                        href === "/plus"
                            ? PLUS_PREFIXES.some((p) => pathname.startsWith(p))
                            : pathname.startsWith(href);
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
