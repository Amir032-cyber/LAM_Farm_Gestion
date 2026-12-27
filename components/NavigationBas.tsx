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
import Logo from "@/components/Logo";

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
            <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-[#ded9cf] bg-[#f7f3ec]/90 px-4 py-2.5 backdrop-blur">
                <Logo taille={36} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-bold leading-tight text-slate-900">
                        {ferme?.name ?? "AvicultPro"}
                    </p>
                    {ferme?.location && (
                        <p className="truncate text-[11px] text-slate-500">
                            {ferme.location}
                        </p>
                    )}
                </div>
                {role && (
                    <span className="shrink-0 rounded-full bg-green-800 px-2.5 py-1 text-[11px] font-bold capitalize text-white">
                        {role}
                    </span>
                )}
            </header>

            <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#ded9cf] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
                {NAV.map(({ href, label, icon: Icon }) => {
                    const actif =
                        href === "/plus"
                            ? PLUS_PREFIXES.some((p) => pathname.startsWith(p))
                            : pathname.startsWith(href);
                    return (
                        <Link
                            key={href}
                            href={href}
                            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors ${
                                actif ? "text-green-800" : "text-slate-400"
                            }`}
                        >
                            <span
                                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                                    actif ? "bg-green-800/10" : ""
                                }`}
                            >
                                <Icon
                                    size={22}
                                    strokeWidth={actif ? 2.5 : 2}
                                />
                            </span>
                            {label}
                        </Link>
                    );
                })}
            </nav>
        </>
    );
}
