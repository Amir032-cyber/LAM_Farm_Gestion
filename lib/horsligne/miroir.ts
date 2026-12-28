"use client";

import { openDB, type IDBPDatabase } from "idb";
import { createClient } from "@/lib/supabase/client";

// Miroir local : copie des tables de la ferme dans IndexedDB.
// Synchronisé à chaque ouverture en ligne ; sert de base de données
// locale pour une application réellement autonome hors-ligne.
// Les écritures restent soumises aux RPC serveur (règles métier,
// idempotence) via la file « outbox » — le miroir n'est jamais
// modifié directement par les saisies.

export const TABLES_MIROIR = [
    "batches",
    "feeds",
    "products",
    "customers",
    "suppliers",
    "daily_logs",
    "sales",
    "payments",
    "accounting_journal",
    "health_logs",
    "health_plans",
    "tools_equipment",
    "feed_stock_movements",
    "weighings",
    "shops",
    "shop_items",
    "shop_orders",
] as const;

export type TableMiroir = (typeof TABLES_MIROIR)[number];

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

interface LigneMiroir {
    cle: string;
    table: string;
    farmId: string;
    data: Record<string, unknown>;
}

const cle = (table: string, id: unknown) => `${table}:${id}`;

/** Relit toutes les lignes locales d'une table pour une ferme. */
export async function miroirLire<T = Record<string, unknown>>(
    table: TableMiroir,
    farmId: string
): Promise<T[]> {
    try {
        const d = await db();
        const toutes = (await d.getAllFromIndex(
            "miroir",
            "table",
            table
        )) as LigneMiroir[];
        return toutes
            .filter((l) => l.farmId === farmId)
            .map((l) => l.data as T);
    } catch {
        return [];
    }
}

let enCours: Promise<void> | null = null;
let derniereSync = 0;

/**
 * Synchronise le miroir avec Supabase. À appeler quand on est en
 * ligne ; throttlé à une fois toutes les 2 minutes et jamais en
 * parallèle. Silencieux en cas d'échec (le cache existant reste).
 */
export async function synchroniserMirome(farmId: string): Promise<void> {
    if (!navigator.onLine || enCours) return;
    if (Date.now() - derniereSync < 120_000) return;
    enCours = (async () => {
        try {
            const supabase = createClient();
            const d = await db();
            const lignes: LigneMiroir[] = [];
            for (const table of TABLES_MIROIR) {
                // Fermes : la plupart des tables ont farm_id ; shops et
                // shop_* passent par le propriétaire — on tente quand
                // même, les lignes sans farm_id sont ignorées.
                const { data, error } = await supabase
                    .from(table)
                    .select("*")
                    .eq("farm_id", farmId)
                    .limit(5000);
                if (error || !data) continue;
                for (const row of data as Record<string, unknown>[]) {
                    const id = row.id ?? row.op_id;
                    if (id === undefined || id === null) continue;
                    lignes.push({
                        cle: cle(table, id),
                        table,
                        farmId,
                        data: row,
                    });
                }
            }
            const tx = d.transaction("miroir", "readwrite");
            // Remplace le contenu : le serveur fait foi, les ops en file
            // seront rejouées au retour réseau.
            const existantes = (await tx.store.index("farm").getAllKeys(
                farmId
            )) as string[];
            for (const k of existantes) await tx.store.delete(k);
            for (const l of lignes) await tx.store.put(l);
            await tx.done;
            derniereSync = Date.now();
        } catch {
            // Hors-ligne ou erreur : on réessaiera au prochain lancement.
        } finally {
            enCours = null;
        }
    })();
    return enCours;
}
