// Serveur local AvicultPro : sert le site en ligne quand il est
// joignable, sinon les fichiers embarqués (site/) — l'EXE fonctionne
// donc réellement hors-ligne avec les mêmes pages et assets.
const http = require("http");
const fs = require("fs");
const path = require("path");

const DISTANT = "https://avicultpro.laminesytraore004.workers.dev";
const SITE = path.join(__dirname, "site");
const PORT = 0; // port aléatoire attribué au démarrage

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".rsc": "text/x-component",
    ".js": "application/javascript",
    ".mjs": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
};

function fichierLocal(pathname, estRsc) {
    let p = pathname;
    if (p.endsWith("/")) p += "index";
    p = p.replace(/^\/+|\/+$/g, "");
    const ext = path.extname(p);
    if (ext) {
        // asset statique : /_next/..., /icons/..., /sw.js, etc.
        return path.join(SITE, p);
    }
    // page : /bandes → pages/bandes.html|.rsc, / → pages/index.*
    const nom = p === "" ? "index" : p;
    return path.join(SITE, "pages", nom + (estRsc ? ".rsc" : ".html"));
}

function servirFichier(res, fichier) {
    fs.readFile(fichier, (err, data) => {
        if (err) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("introuvable");
            return;
        }
        res.writeHead(200, {
            "Content-Type":
                MIME[path.extname(fichier)] || "application/octet-stream",
            "Cache-Control": "no-cache",
        });
        res.end(data);
    });
}

async function tenteDistant(req, res) {
    const url = DISTANT + req.url;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
        const r = await fetch(url, {
            method: req.method,
            headers: {
                "user-agent": "AvicultPro-Desktop",
                accept: req.headers.accept || "*/*",
                "rsc": req.headers.rsc || "",
                "next-router-state-tree":
                    req.headers["next-router-state-tree"] || "",
                "next-url": req.headers["next-url"] || "",
            },
            body: ["GET", "HEAD"].includes(req.method)
                ? undefined
                : req,
            duplex: "half",
            signal: ctrl.signal,
            redirect: "manual",
        });
        clearTimeout(t);
        const entetes = {};
        for (const k of [
            "content-type",
            "cache-control",
            "location",
            "set-cookie",
        ]) {
            const v = r.headers.get(k);
            if (v) entetes[k] = v;
        }
        res.writeHead(r.status, entetes);
        if (req.method === "HEAD") {
            res.end();
            return true;
        }
        const buf = Buffer.from(await r.arrayBuffer());
        res.end(buf);
        return true;
    } catch {
        clearTimeout(t);
        return false;
    }
}

function creerServeur() {
    return new Promise((resolve) => {
        const server = http.createServer(async (req, res) => {
            const u = new URL(req.url, "http://local");
            const estRsc =
                u.searchParams.has("_rsc") ||
                String(req.headers.rsc || "") === "1";
            const estPage =
                !path.extname(u.pathname) || u.pathname === "/";

            // En ligne : on relaie vers le site (fraîcheur maximale).
            // Hors ligne ou site injoignable : fichiers embarqués.
            if (await tenteDistant(req, res)) return;

            const fichier = fichierLocal(u.pathname, estRsc && estPage);
            if (fs.existsSync(fichier)) {
                servirFichier(res, fichier);
            } else if (estPage) {
                // Repli : accueil puis 404 embarquée
                const index = path.join(SITE, "pages", "index.html");
                if (fs.existsSync(index)) servirFichier(res, index);
                else {
                    res.writeHead(503, { "Content-Type": "text/html" });
                    res.end("<h1>Hors ligne</h1>");
                }
            } else {
                res.writeHead(404);
                res.end();
            }
        });
        server.listen(PORT, "127.0.0.1", () =>
            resolve({ server, port: server.address().port })
        );
    });
}

module.exports = { creerServeur };
