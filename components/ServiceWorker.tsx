"use client";

import { useEffect } from "react";

// Pages à pré-charger en ligne pour qu'elles s'ouvrent hors-ligne
// (le service worker les met en cache lors de ces requêtes).
const PAGES = [
    "/",
    "/connexion",
    "/tableau-de-bord",
    "/registre",
    "/journal",
    "/ventes",
    "/stock",
    "/sante",
    "/bandes",
    "/bilans",
    "/plus",
    "/donnees",
    "/messages",
    "/parametres",
    "/ma-boutique",
    "/boutique",
    "/boutiques",
];

export default function ServiceWorker() {
    useEffect(() => {
        if (!("serviceWorker" in navigator)) return;
        if (process.env.NODE_ENV !== "production") return;

        navigator.serviceWorker.register("/sw.js").then((reg) => {
            // Pré-chauffe du cache : une fois le worker actif et en ligne,
            // on demande chaque page pour que le SW les conserve.
            const chauffer = async () => {
                if (!navigator.onLine) return;
                const actif =
                    reg.active ??
                    (await new Promise<ServiceWorker | null>((res) => {
                        const sw = reg.installing ?? reg.waiting;
                        if (!sw) return res(reg.active);
                        sw.addEventListener("statechange", () => {
                            if (sw.state === "activated") res(sw);
                        });
                    }));
                if (!actif) return;
                // Petit décalage pour ne pas gêner le chargement en cours
                await new Promise((r) => setTimeout(r, 4000));
                for (const p of PAGES) {
                    if (!navigator.onLine) break;
                    try {
                        await fetch(p, {
                            headers: { Accept: "text/html" },
                            credentials: "same-origin",
                        });
                    } catch {
                        /* hors-ligne ou page protégée : on continue */
                    }
                    await new Promise((r) => setTimeout(r, 300));
                }
            };
            if (reg.active) void chauffer();
            else reg.addEventListener("updatefound", () => void chauffer());
        }).catch(() => {});
    }, []);
    return null;
}
