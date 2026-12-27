import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Confirmation d'une proposition Avicult IA — exécutée par execute_proposal() en base. */
export async function POST(req: Request) {
    const supabase = await createClient();
    const { proposalId } = (await req.json().catch(() => ({}))) as {
        proposalId?: string;
    };
    if (!proposalId) {
        return NextResponse.json(
            { error: { code: "BAD_REQUEST", message: "proposalId requis" } },
            { status: 400 }
        );
    }
    const { data, error } = await supabase.rpc("execute_proposal", {
        p_id: proposalId,
    });
    if (error) {
        return NextResponse.json(
            { error: { code: "CONFLICT", message: "Action refusée ou expirée" } },
            { status: 409 }
        );
    }
    return NextResponse.json({ result: data });
}
