import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Passerelle vers le Worker IA (Avicult IA).
 * Le Worker vérifie le JWT Supabase et applique les droits de l'utilisateur.
 * Sans Worker configuré, renvoie un message explicite (l'app reste utilisable).
 */
export async function POST(req: Request) {
    const supabase = await createClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
        return NextResponse.json(
            { error: { code: "UNAUTHORIZED", message: "Non connecté" } },
            { status: 401 }
        );
    }

    const workerUrl = process.env.LAM_AI_WORKER_URL;
    if (!workerUrl) {
        return NextResponse.json({
            message:
                "Avicult IA n'est pas encore déployé. Vous pouvez tout saisir depuis les écrans : registre, argent, stock, ventes et santé.",
        });
    }

    const body = await req.json().catch(() => null);
    const auth = req.headers.get("authorization");
    try {
        const res = await fetch(`${workerUrl}/assistant`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(auth ? { Authorization: auth } : {}),
            },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => null);
        return NextResponse.json(data ?? { message: "Réponse vide de Avicult IA." });
    } catch {
        return NextResponse.json(
            { message: "Avicult IA est indisponible. Réessayez plus tard." },
            { status: 502 }
        );
    }
}
