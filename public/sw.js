// Service Worker AvicultPro — application installable et utilisable hors-ligne.
// Stratégie :
//  - assets statiques (_next, icons, manifest) : cache d'abord
//  - pages visitées : réseau d'abord, mise en cache, repli cache hors-ligne
//  - jamais visitées : page hors-ligne aux couleurs de la marque
//  - Supabase / API / autres domaines : jamais en cache (données sensibles)
//    exception : polices web pour un affichage correct hors-ligne.
// Les saisies hors-ligne sont gérées par la file IndexedDB (lib/horsligne),
// pas par ce worker.
const CACHE = "lam-ferme-v5";
const ASSETS = ["/", "/manifest.webmanifest", "/icons/icon-192.png"];

const PAGE_HORS_LIGNE = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AvicultPro — Hors ligne</title>
<style>
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f7f3ec;font-family:system-ui,sans-serif;color:#14532d;text-align:center;padding:24px}
.logo{width:84px;height:84px;border-radius:22px;background:linear-gradient(135deg,#166534,#059669);display:flex;align-items:center;justify-content:center;font-size:44px;box-shadow:0 8px 24px rgba(22,101,52,.25);margin-bottom:20px}
h1{font-size:22px;margin:0 0 8px}
p{font-size:14px;color:#57534e;max-width:320px;line-height:1.5}
button{margin-top:24px;background:#166534;color:#fff;border:0;border-radius:14px;padding:14px 28px;font-size:15px;font-weight:700;cursor:pointer}
</style></head><body>
<div class="logo">🐔</div>
<h1>Pas de connexion internet</h1>
<p>AvicultPro ne peut pas charger le site pour le moment. Vos dernières données restent disponibles si vous avez déjà visité les écrans. Réessayez dans un instant — vos saisies hors-ligne seront envoyées automatiquement.</p>
<button onclick="location.reload()">Réessayer</button>
</body></html>`;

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

function reponseHorsLigne() {
    return new Response(PAGE_HORS_LIGNE, {
        status: 503,
        headers: { "Content-Type": "text/html; charset=utf-8" },
    });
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

    // Pages et autres contenus same-origin : réseau d'abord + mise en
    // cache, repli sur la page en cache puis sur une page hors-ligne.
    // Couvre aussi les pré-chargements HTML (fetch() sans navigate)
    // pour que toutes les pages soient disponibles hors-ligne.
    e.respondWith(
            fetch(req)
                .then((res) => mettreEnCache(req, res))
                .catch(async () => {
                    const cached = await caches.match(req);
                    if (cached) return cached;
                    const accueil = await caches.match("/");
                    return accueil || reponseHorsLigne();
                })
        );
        return;
    }
});
