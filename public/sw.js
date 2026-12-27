// Service Worker minimal — cache des assets statiques, réseau d'abord pour les pages.
// Les données métier ne sont JAMAIS mises en cache : la file hors-ligne
// (IndexedDB) gère les saisines, pas le SW.
const CACHE = "lam-ferme-v1";
const ASSETS = ["/manifest.webmanifest", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
    self.skipWaiting();
});

self.addEventListener("activate", (e) => {
    e.waitUntil(
        caches.keys().then((cles) =>
            Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== "GET" || url.pathname.startsWith("/api")) return;

    // Assets statiques : cache d'abord
    if (
        url.pathname.startsWith("/_next/static") ||
        url.pathname.startsWith("/icons") ||
        url.pathname === "/manifest.webmanifest"
    ) {
        e.respondWith(
            caches.match(e.request).then(
                (hit) =>
                    hit ||
                    fetch(e.request).then((res) => {
                        const copie = res.clone();
                        caches.open(CACHE).then((c) => c.put(e.request, copie));
                        return res;
                    })
            )
        );
        return;
    }

    // Pages : réseau d'abord, repli sur le cache (coquille seulement)
    if (e.request.mode === "navigate") {
        e.respondWith(
            fetch(e.request).catch(() => caches.match("/tableau-de-bord"))
        );
    }
});
