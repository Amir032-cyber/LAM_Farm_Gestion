"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    Bandage,
    Building2,
    ChevronRight,
    Download,
    FileBarChart,
    LogOut,
    MessageCircle,
    Monitor,
    Settings,
    FileSpreadsheet,
    ShoppingBasket,
    Smartphone,
    Store,
    Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import type { RoleMembre } from "@/lib/types";

const SECTIONS: {
    titre: string;
    liens: { href: string; label: string; icon: React.ComponentType<{ size?: number }> }[];
}[] = [
    {
        titre: "Communication",
        liens: [{ href: "/messages", label: "Messages", icon: MessageCircle }],
    },
    {
        titre: "Élevage",
        liens: [
            { href: "/bandes", label: "Bandes", icon: Users },
            { href: "/sante", label: "Santé", icon: Bandage },
            { href: "/bilans", label: "Bilans", icon: FileBarChart },
        ],
    },
    {
        titre: "Gestion",
        liens: [
            { href: "/ma-boutique", label: "Boutique en ligne", icon: Store },
            { href: "/donnees", label: "Données Excel / Access", icon: FileSpreadsheet },
            { href: "/ventes", label: "Ventes et créances", icon: ShoppingBasket },
        ],
    },
    {
        titre: "Compte",
        liens: [{ href: "/parametres", label: "Réglages", icon: Settings }],
    },
];

const LABELS_ROLE: Record<RoleMembre, string> = {
    proprietaire: "Propriétaire",
    gestionnaire: "Gestionnaire",
    veterinaire: "Vétérinaire",
    comptable: "Comptable",
    ouvrier: "Ouvrier",
};

const LIENS_APPS = [
    {
        href: "https://github.com/Amir032-cyber/LAM_Farm_Gestion/releases/latest/download/AvicultPro-Android.apk",
        label: "Android (APK)",
        detail: "≈ 5 Mo — à installer directement sur le téléphone",
        icon: Smartphone,
    },
    {
        href: "https://github.com/Amir032-cyber/LAM_Farm_Gestion/releases/latest/download/AvicultPro-Windows.exe",
        label: "Windows (.exe)",
        detail: "≈ 71 Mo — application de bureau autonome",
        icon: Monitor,
    },
];

function initiales(nom?: string | null, email?: string | null) {
    const source = nom?.trim() || email?.split("@")[0] || "?";
    const parts = source.split(/\s+/).filter(Boolean);
    return (parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "");
}

export default function Plus() {
    const router = useRouter();
    const { ferme, role, user, avatarUrl } = useFerme();
    const supabase = createClient();

    async function quitter() {
        await supabase.auth.signOut();
        router.push("/connexion");
        router.refresh();
    }

    const nom =
        (user?.user_metadata?.full_name as string | undefined)?.trim() ??
        user?.email ??
        "Mon compte";

    return (
        <div className="flex flex-col gap-4">
            {/* Carte profil */}
            <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-green-900 via-green-800 to-emerald-900 p-5 text-white shadow-lg">
                <div className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full bg-amber-400/20 blur-2xl" />
                <div className="relative flex items-center gap-4">
                    {avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={avatarUrl}
                            alt={nom}
                            className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-white/30"
                        />
                    ) : (
                        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/15 text-xl font-bold ring-2 ring-white/30 backdrop-blur">
                            {initiales(
                                user?.user_metadata?.full_name as
                                    | string
                                    | undefined,
                                user?.email
                            ).toUpperCase()}
                        </span>
                    )}
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-lg font-bold">{nom}</p>
                        {user?.email && nom !== user.email && (
                            <p className="truncate text-xs text-green-200/80">
                                {user.email}
                            </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {ferme && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur">
                                    <Building2 size={11} />
                                    {ferme.name}
                                </span>
                            )}
                            {role && (
                                <span className="rounded-full bg-amber-400/90 px-2.5 py-0.5 text-[11px] font-bold text-green-950">
                                    {LABELS_ROLE[role]}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {/* Applications téléchargeables */}
            <section>
                <p className="etiquette mb-1.5 px-1">Applications</p>
                <nav className="carte flex flex-col divide-y divide-slate-100 p-0">
                    {LIENS_APPS.map(({ href, label, detail, icon: Icon }) => (
                        <a
                            key={href}
                            href={href}
                            download
                            className="group flex items-center gap-3 px-4 py-3.5 text-[15px] font-medium text-slate-800 transition active:bg-slate-50"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 text-green-800 transition group-active:bg-green-800 group-active:text-white">
                                <Icon size={20} />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block">{label}</span>
                                <span className="block truncate text-xs font-normal text-slate-500">
                                    {detail}
                                </span>
                            </span>
                            <Download
                                size={18}
                                className="shrink-0 text-slate-400 transition group-active:text-green-800"
                            />
                        </a>
                    ))}
                </nav>
                <p className="mt-2 px-1 text-[11px] leading-relaxed text-slate-400">
                    Sur Android, autorisez « Installer depuis cette source » si
                    le téléphone le demande. Les deux applications affichent ce
                    même site : elles sont toujours à jour.
                </p>
            </section>

            {/* Menus groupés */}
            {SECTIONS.map((s) => (
                <section key={s.titre}>
                    <p className="etiquette mb-1.5 px-1">{s.titre}</p>
                    <nav className="carte flex flex-col divide-y divide-slate-100 p-0">
                        {s.liens.map(({ href, label, icon: Icon }) => (
                            <Link
                                key={href}
                                href={href}
                                className="group flex items-center gap-3 px-4 py-3.5 text-[15px] font-medium text-slate-800 transition active:bg-slate-50"
                            >
                                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 text-green-800 transition group-active:bg-green-800 group-active:text-white">
                                    <Icon size={20} />
                                </span>
                                <span className="flex-1">{label}</span>
                                <ChevronRight
                                    size={18}
                                    className="text-slate-300 transition group-active:translate-x-0.5"
                                />
                            </Link>
                        ))}
                    </nav>
                </section>
            ))}

            <button
                onClick={quitter}
                className="flex items-center justify-center gap-2 rounded-2xl bg-red-50 px-4 py-4 font-semibold text-red-700 ring-1 ring-red-100 transition active:bg-red-100"
            >
                <LogOut size={18} />
                Se déconnecter
            </button>
        </div>
    );
}
