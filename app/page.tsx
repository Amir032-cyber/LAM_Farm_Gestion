"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Accueil() {
    const router = useRouter();
    const supabase = createClient();

    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => {
            router.replace(data.user ? "/tableau-de-bord" : "/connexion");
        });
    }, [router, supabase]);

    return (
        <main className="flex min-h-dvh items-center justify-center">
            <p className="text-lg font-semibold text-green-800">AvicultPro…</p>
        </main>
    );
}
