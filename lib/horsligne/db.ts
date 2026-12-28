"use client";

import { openDB, type IDBPDatabase } from "idb";
import { createClient } from "@/lib/supabase/client";

// File hors-ligne : chaque opération porte un UUID créé sur le téléphone.
// Le serveur est idempotent (ON CONFLICT / vérification d'existence),
// donc un renvoi est sans effet.

export type TypeOperation =
    | "daily_log"
    | "purchase_feed"
    | "stock_movement"
    | "sale"
    | "payment"
    | "expense"
    | "health_event"
    | "batch"
    | "tool_purchase"
    | "product_upsert"
    | "feed_upsert";

export interface Operation {
    id: string;
    userId: string;
    farmId: string;
    type: TypeOperation;
    payload: Record<string, unknown>;
    createdAt: number;
    attempts: number;
    error?: string;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

function db() {
    if (!dbPromise) {
        dbPromise = openDB("lam-ferme", 2, {
            upgrade(d) {
                if (!d.objectStoreNames.contains("outbox")) {
                    const store = d.createObjectStore("outbox", {
                        keyPath: "id",
                    });
                    store.createIndex("createdAt", "createdAt");
                    store.createIndex("userId", "userId");
                }
                if (!d.objectStoreNames.contains("cache")) {
                    d.createObjectStore("cache");
                }
                if (!d.objectStoreNames.contains("miroir")) {
                    const m = d.createObjectStore("miroir", {
                        keyPath: "cle",
                    });
                    m.createIndex("table", "table");
                    m.createIndex("farm", "farmId");
                }
            },
        });
    }
    return dbPromise;
}

/** Vrai si l'erreur ressemble à une coupure réseau (pas une erreur métier). */
export function estErreurReseau(error: { message?: string } | null): boolean {
    if (!error?.message) return false;
    return /fetch|network|hors ligne|hors-ligne|failed to fetch|load failed|timeout/i.test(
        error.message
    );
}

/**
 * Exécute une écriture en ligne ; si le réseau est coupé (ou la requête
 * échoue sur une erreur réseau), l'opération part dans la file hors-ligne.
 * Retourne "envoye" | "file" | "erreur".
 */
export async function envoyerOuFile(opts: {
    userId: string;
    farmId: string;
    type: TypeOperation;
    payload: Record<string, unknown>;
    /** UUID stable de l'opération (id de la fiche côté serveur). */
    opId?: string;
    enLigne: () => PromiseLike<{ error: SupaError | null }>;
}): Promise<{ statut: "envoye" | "file" | "erreur"; erreur?: string }> {
    const opId = opts.opId ?? crypto.randomUUID();
    if (navigator.onLine) {
        const { error } = await opts.enLigne();
        if (!error) return { statut: "envoye" };
        if (!estErreurReseau(error))
            return { statut: "erreur", erreur: error.message };
    }
    await enqueue({
        id: opId,
        userId: opts.userId,
        farmId: opts.farmId,
        type: opts.type,
        payload: opts.payload,
        createdAt: Date.now(),
        attempts: 0,
    });
    return { statut: "file" };
}

export async function enqueue(op: Operation) {
    await (await db()).put("outbox", op);
}

export async function compterEnAttente(userId: string): Promise<number> {
    const d = await db();
    return d.countFromIndex("outbox", "userId", userId);
}

export async function listerEnAttente(userId: string): Promise<Operation[]> {
    const d = await db();
    const toutes = await d.getAllFromIndex("outbox", "createdAt");
    return toutes.filter((o) => o.userId === userId);
}

/** Envoie la file dans l'ordre. S'arrête sur erreur réseau / 5xx / 401 / 429. */
export async function flushOutbox(userId: string): Promise<{
    envoyees: number;
    restantes: number;
}> {
    const d = await db();
    const ops = (await d.getAllFromIndex("outbox", "createdAt")).filter(
        (o) => o.userId === userId
    );
    const supabase = createClient();
    let envoyees = 0;

    for (const op of ops) {
        const { error } = await executerOperation(supabase, op);
        if (!error) {
            await d.delete("outbox", op.id);
            envoyees++;
            continue;
        }
        await d.put("outbox", {
            ...op,
            attempts: op.attempts + 1,
            error: error.message,
        });
        // Erreur fatale ou réseau : on conserve la file et on arrête
        if (
            !navigator.onLine ||
            error.status === undefined ||
            error.status === 401 ||
            error.status === 429 ||
            error.status >= 500
        ) {
            break;
        }
    }
    const restantes = await d.countFromIndex("outbox", "userId", userId);
    return { envoyees, restantes };
}

interface SupaError {
    message: string;
    status?: number;
}

async function executerOperation(
    supabase: ReturnType<typeof createClient>,
    op: Operation
): Promise<{ error: SupaError | null }> {
    const p = op.payload;
    switch (op.type) {
        case "daily_log":
            return supabase.rpc("upsert_daily_log", {
                p_op: op.id,
                p_farm: op.farmId,
                p_batch: p.batch_id,
                p_date: p.log_date,
                p_dead_morning: p.dead_morning ?? 0,
                p_dead_evening: p.dead_evening ?? 0,
                p_feed_id: p.feed_id ?? null,
                p_feed_kg: p.feed_kg ?? 0,
                p_water_l: p.water_l ?? null,
                p_eggs_collected: p.eggs_collected ?? 0,
                p_eggs_broken: p.eggs_broken ?? 0,
                p_note: p.note ?? null,
            });
        case "purchase_feed":
            return supabase.rpc("record_feed_purchase", {
                p_op: op.id,
                p_farm: op.farmId,
                p_feed: p.feed_id,
                p_date: p.date,
                p_bags: p.bags,
                p_unit_price: p.unit_price,
                p_paid: p.amount_paid,
                p_supplier: p.supplier_id ?? null,
                p_method: p.payment_method ?? "especes",
            });
        case "stock_movement":
            return supabase.rpc("record_stock_movement", {
                p_op: op.id,
                p_farm: op.farmId,
                p_feed: p.feed_id,
                p_date: p.date,
                p_kind: p.kind,
                p_kg: p.quantity_kg,
                p_reason: p.reason ?? null,
            });
        case "expense":
            return supabase.rpc("record_journal_entry", {
                p_op: op.id,
                p_farm: op.farmId,
                p_date: p.date,
                p_label: p.label,
                p_category: p.category ?? "divers",
                p_direction: p.direction ?? "depense",
                p_amount: p.amount,
                p_method: p.payment_method ?? "especes",
                p_batch: p.batch_id ?? null,
                p_attachment: null,
            });
        case "sale": {
            // Client créé hors-ligne : on le retrouve ou le crée au moment
            // de l'envoi (on est de nouveau authentifié).
            let customerId = p.customer_id ?? null;
            if (!customerId && p.customer_name) {
                const nom = String(p.customer_name).trim();
                const { data: exist } = await supabase
                    .from("customers")
                    .select("id")
                    .eq("farm_id", op.farmId)
                    .eq("name", nom)
                    .maybeSingle();
                if (exist) {
                    customerId = exist.id;
                } else {
                    const { data: cree } = await supabase
                        .from("customers")
                        .insert({ farm_id: op.farmId, name: nom })
                        .select("id")
                        .single();
                    customerId = cree?.id ?? null;
                }
            }
            return supabase.rpc("record_sale", {
                p_op: op.id,
                p_farm: op.farmId,
                p_customer: customerId,
                p_batch: p.batch_id ?? null,
                p_date: p.date,
                p_product: p.product,
                p_qty: p.quantity,
                p_price: p.unit_price,
                p_paid: p.amount_paid,
                p_due: p.due_date ?? null,
                p_method: p.payment_method ?? "especes",
            });
        }
        case "payment":
            return supabase.rpc("record_payment", {
                p_op: op.id,
                p_sale: p.sale_id,
                p_amount: p.amount,
                p_date: p.date,
                p_method: p.payment_method ?? "especes",
            });
        case "health_event":
            return supabase.rpc("record_health_event", {
                p_op: op.id,
                p_farm: op.farmId,
                p_batch: p.batch_id,
                p_date: p.date,
                p_kind: p.kind,
                p_product: p.product,
                p_plan: p.plan_id ?? null,
                p_lot: p.lot_number ?? null,
                p_expiry: p.expiry_date ?? null,
                p_quantity: p.quantity ?? null,
                p_withdrawal: p.withdrawal_until ?? null,
                p_cost: p.cost ?? 0,
                p_performed_by: p.performed_by ?? null,
                p_notes: p.notes ?? null,
            });
        case "batch": {
            // Fournisseur créé hors-ligne : résolu à l'envoi.
            let supplierId = p.supplier_id ?? null;
            if (!supplierId && p.supplier_name) {
                const nom = String(p.supplier_name).trim();
                const { data: exist } = await supabase
                    .from("suppliers")
                    .select("id")
                    .eq("farm_id", op.farmId)
                    .eq("name", nom)
                    .maybeSingle();
                if (exist) {
                    supplierId = exist.id;
                } else {
                    const { data: cree } = await supabase
                        .from("suppliers")
                        .insert({ farm_id: op.farmId, name: nom })
                        .select("id")
                        .single();
                    supplierId = cree?.id ?? null;
                }
            }
            return supabase.rpc("create_batch_purchase", {
                p_op: op.id,
                p_farm: op.farmId,
                p_code: p.code,
                p_kind: p.kind,
                p_breed: p.breed ?? null,
                p_arrival: p.arrival_date,
                p_age_days: p.age_days_at_arrival ?? 0,
                p_count: p.initial_count,
                p_total: p.purchase_total ?? 0,
                p_paid: p.amount_paid ?? 0,
                p_supplier: supplierId,
                p_method: p.payment_method ?? "especes",
            });
        }
        case "tool_purchase":
            return supabase.rpc("record_tool_purchase", {
                p_op: op.id,
                p_farm: op.farmId,
                p_name: p.name,
                p_quantity: p.quantity,
                p_unit_price: p.unit_price,
                p_date: p.date,
                p_condition: p.condition ?? "neuf",
                p_useful_months: p.useful_months ?? null,
                p_supplier: p.supplier_id ?? null,
                p_paid: p.amount_paid ?? 0,
                p_method: p.payment_method ?? "especes",
            });
        case "product_upsert": {
            // Produit créé/modifié hors-ligne : upsert par id si présent.
            const { id, farm_id: _f, ...champs } = p;
            if (id) {
                return supabase
                    .from("products")
                    .update(champs)
                    .eq("id", id)
                    .eq("farm_id", op.farmId);
            }
            return supabase
                .from("products")
                .insert({ ...champs, farm_id: op.farmId });
        }
        case "feed_upsert": {
            const { id, farm_id: _f2, ...champs2 } = p;
            if (id) {
                return supabase
                    .from("feeds")
                    .update(champs2)
                    .eq("id", id)
                    .eq("farm_id", op.farmId);
            }
            return supabase
                .from("feeds")
                .insert({ ...champs2, farm_id: op.farmId });
        }
        default:
            return { error: { message: `Type inconnu : ${op.type}` } };
    }
}
