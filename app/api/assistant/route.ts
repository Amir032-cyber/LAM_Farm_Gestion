import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Passerelle vers le Worker IA (Avicult IA).
 * Le Worker vérifie le JWT Supabase et applique les droits de l'utilisateur.
 * Sans Worker configuré, renvoie un message explicite (l'app reste utilisable).
 */
export async function POST(req: Request) {
    const supabase = await createClient();
    const {
        data: { session },
    } = await supabase.auth.getSession();
    const jeton = session?.access_token;
    if (!jeton) {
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

    // Sur Cloudflare : appel interne via Service Binding (les workers.dev
    // d'un même compte ne peuvent pas s'appeler en HTTP — erreur 404).
    // En local : repli sur l'URL HTTP classique.
    try {
        const { env } = getCloudflareContext();
        const worker = (env as Record<string, unknown>).AI_WORKER as
            | { fetch: (r: Request) => Promise<Response> }
            | undefined;
        if (worker) {
            const res = await worker.fetch(
                new Request(`${workerUrl}/assistant`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${jeton}`,
                    },
                    body: JSON.stringify(body),
                })
            );
            const data = await res.json().catch(() => null);
            if (data === null) {
                return NextResponse.json(
                    {
                        message:
                            "Avicult IA a renvoyé une réponse invalide. Réessayez dans un instant.",
                    },
                    { status: 502 }
                );
            }
            return NextResponse.json(data);
        }
    } catch {
        // Pas de contexte Cloudflare (dev local) → repli HTTP ci-dessous
    }

    try {
        const res = await fetch(`${workerUrl}/assistant`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${jeton}`,
            },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => null);
        if (data === null) {
            let hote = "?";
            try {
                hote = new URL(workerUrl).host;
            } catch {
                /* ignore */
            }
            console.error(
                "Avicult IA : réponse non-JSON du Worker",
                res.status,
                workerUrl
            );
            return NextResponse.json(
                {
                    message: `Avicult IA a renvoyé une réponse invalide (HTTP ${res.status} depuis ${hote}). Réessayez dans un instant.`,
                },
                { status: 502 }
            );
        }
        return NextResponse.json(data);
    } catch {
        return NextResponse.json(
            { message: "Avicult IA est indisponible. Réessayez plus tard." },
            { status: 502 }
        );
    }
}
