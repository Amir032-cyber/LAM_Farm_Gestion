// Copie dans les assets Android tout ce qu'il faut pour que l'APK
// fonctionne hors-ligne :
//  - .open-next/assets  → fichiers statiques (JS/CSS/icônes/fonts)
//  - .next/server/app  → pages HTML pré-générées + payloads RSC
// Usage : npm run cf:build && npm run apk:sync && cd android && gradlew assembleDebug
import { cpSync, mkdirSync, rmSync, existsSync, readdirSync, copyFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dst = resolve(root, "android", "app", "src", "main", "assets", "offline_site");

const srcAssets = resolve(root, ".open-next", "assets");
const srcPages = resolve(root, ".next", "server", "app");

if (!existsSync(srcAssets)) {
    console.error("Introuvable : .open-next/assets — lancez d'abord npm run cf:build");
    process.exit(1);
}
if (!existsSync(srcPages)) {
    console.error("Introuvable : .next/server/app — lancez d'abord npm run build");
    process.exit(1);
}

rmSync(dst, { recursive: true, force: true });
mkdirSync(join(dst, "pages"), { recursive: true });
cpSync(srcAssets, dst, { recursive: true });

// Pages pré-générées : index.html → pages/index.html, etc.
// Les .rsc accompagnent la navigation côté client (Next.js).
let nbPages = 0;
function copier(dir, prefixe) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        // On ignore les dossiers internes (.segments) et le dossier api.
        if (e.isDirectory()) {
            if (e.name.endsWith(".segments") || e.name === "api") continue;
            copier(join(dir, e.name), `${prefixe}${e.name}/`);
        } else if (/\.(html|rsc)$/.test(e.name)) {
            const cible = join(dst, "pages", `${prefixe}${e.name}`);
            mkdirSync(dirname(cible), { recursive: true });
            copyFileSync(join(dir, e.name), cible);
            nbPages++;
        }
    }
}
copier(srcPages, "");
console.log(`Assets Android synchronisés : ${dst} (${nbPages} pages/payloads)`);
