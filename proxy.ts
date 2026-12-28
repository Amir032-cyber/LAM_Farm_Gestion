import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIQUES = ["/connexion", "/inscription", "/auth", "/boutique", "/boutiques"];

export async function proxy(request: NextRequest) {
    let response = NextResponse.next({ request });

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll();
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    );
                    response = NextResponse.next({ request });
                    cookiesToSet.forEach(({ name, value, options }) =>
                        response.cookies.set(name, value, options)
                    );
                },
            },
        }
    );

    const {
        data: { user },
    } = await supabase.auth.getUser();

    const chemin = request.nextUrl.pathname;
    const estPublique =
        PUBLIQUES.some((p) => chemin.startsWith(p)) ||
        chemin.startsWith("/_next") ||
        chemin.startsWith("/api") ||
        chemin.includes(".");

    if (!user && !estPublique) {
        const url = request.nextUrl.clone();
        url.pathname = "/connexion";
        return NextResponse.redirect(url);
    }
    if (user && (chemin === "/connexion" || chemin === "/inscription")) {
        const url = request.nextUrl.clone();
        url.pathname = "/tableau-de-bord";
        return NextResponse.redirect(url);
    }
    return response;
}

export const config = {
    matcher: [
        "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons).*)",
    ],
};
