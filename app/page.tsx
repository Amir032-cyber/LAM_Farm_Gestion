"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Logo from "@/components/Logo";

export default function Accueil() {
    const router = useRouter();
    const supabase = createClient();

    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => {
            router.replace(data.user ? "/tableau-de-bord" : "/connexion");
        });
    }, [router, supabase]);

    return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4">
            <Logo taille={88} />
            <p className="text-lg font-semibold text-green-800">AvicultPro</p>
        </main>
    );
}
