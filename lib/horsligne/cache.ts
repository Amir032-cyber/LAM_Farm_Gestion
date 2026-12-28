"use client";

import { openDB, type IDBPDatabase } from "idb";

// Cache local (IndexedDB) des données de référence : ferme, bandes,
// aliments, membres… Permet à l'application de s'ouvrir et de fonctionner
// sans réseau avec les dernières données connues. Les saisies passent
// par la file « outbox » (voir db.ts).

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

export async function cacheLire<T>(cle: string): Promise<T | null> {
    try {
        const v = await (await db()).get("cache", cle);
        return (v as T) ?? null;
    } catch {
        return null;
    }
}

export async function cacheEcrire(cle: string, valeur: unknown): Promise<void> {
    try {
        await (await db()).put("cache", valeur, cle);
    } catch {
        //Quota ou mode privé : le cache est un confort, jamais bloquant.
    }
}

/**
 * Charge des données en ligne et les mémorise ; si le réseau est coupé
 * ou la requête échoue, renvoie la dernière version en cache.
 * `cle` doit être unique par jeu de données (ex. `journal:${farmId}`).
 */
export async function avecCache<T>(
    cle: string,
    charger: () => Promise<T>
): Promise<T | null> {
    if (navigator.onLine) {
        try {
            const v = await charger();
            void cacheEcrire(cle, v);
            return v;
        } catch {
            // Réseau tombé en cours de route : on tente le cache.
        }
    }
    return cacheLire<T>(cle);
}

export async function cacheSupprimer(cle: string): Promise<void> {
    try {
        await (await db()).delete("cache", cle);
    } catch {
        // ignore
    }
}
