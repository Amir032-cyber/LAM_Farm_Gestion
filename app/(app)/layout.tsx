"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { FermeProvider, useFerme } from "@/lib/ferme";
import NavigationBas from "@/components/NavigationBas";
import CopiloteIA from "@/components/CopiloteIA";

function GardeInterne({ children }: { children: React.ReactNode }) {
    const { ferme, chargement } = useFerme();
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        if (chargement) return;
        if (!ferme && pathname !== "/creer-ferme") {
            router.replace("/creer-ferme");
        }
    }, [chargement, ferme, pathname, router]);

    if (chargement) {
        return (
            <div className="flex min-h-dvh items-center justify-center">
                <p className="text-lg font-medium text-slate-600">
                    Chargement…
                </p>
            </div>
        );
    }
    if (!ferme) {
        // Seule la page de création de ferme est accessible sans ferme
        if (pathname === "/creer-ferme") return <>{children}</>;
        return null;
    }

    return (
        <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col">
            <NavigationBas />
            <main className="flex-1 px-4 pb-28 pt-4">{children}</main>
            <CopiloteIA />
        </div>
    );
}

export default function LayoutApp({ children }: { children: React.ReactNode }) {
    return (
        <FermeProvider>
            <GardeInterne>{children}</GardeInterne>
        </FermeProvider>
    );
}
