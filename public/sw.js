// Service Worker AvicultPro — application installable et utilisable hors-ligne.
// Stratégie :
//  - assets statiques (_next, icons, manifest) : cache d'abord
//  - pages visitées : réseau d'abord, mise en cache, repli cache hors-ligne
//  - Supabase / API / autres domaines : jamais en cache (données sensibles)
//    exception : polices web pour un affichage correct hors-ligne.
// Les saisies hors-ligne sont gérées par la file IndexedDB (lib/horsligne),
// pas par ce worker.
const CACHE = "lam-ferme-v3";
const ASSETS = ["/manifest.webmanifest", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
    self.skipWaiting();
});

self.addEventListener("activate", (e) => {
    e.waitUntil(
        caches.keys().then((cles) =>
            Promise.all(
                cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))
            )
        )
    );
    self.clients.claim();
});

function mettreEnCache(req, res) {
    if (res && res.ok && res.type === "basic") {
        const copie = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copie));
    }
    return res;
}

self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return;
    const url = new URL(req.url);

    // Hors de notre origine : réseau seul, sauf polices web.
    if (url.origin !== self.location.origin) {
        if (
            url.hostname.endsWith("googleapis.com") ||
            url.hostname.endsWith("gstatic.com")
        ) {
            e.respondWith(
                caches.match(req).then(
                    (hit) =>
                        hit ||
                        fetch(req).then((res) => mettreEnCache(req, res))
                )
            );
        }
        return;
    }

    // API : jamais de cache
    if (url.pathname.startsWith("/api")) return;

    // Assets statiques : cache d'abord
    if (
        url.pathname.startsWith("/_next/static") ||
        url.pathname.startsWith("/icons") ||
        url.pathname === "/manifest.webmanifest"
    ) {
        e.respondWith(
            caches.match(req).then(
                (hit) =>
                    hit ||
                    fetch(req).then((res) => mettreEnCache(req, res))
            )
        );
        return;
    }

    // Pages : réseau d'abord + mise en cache, repli sur la page en cache
    // puis sur le tableau de bord si jamais visitée.
    if (req.mode === "navigate") {
        e.respondWith(
            fetch(req)
                .then((res) => mettreEnCache(req, res))
                .catch(async () => {
                    const cached = await caches.match(req);
                    return cached || caches.match("/tableau-de-bord");
                })
        );
    }
});
