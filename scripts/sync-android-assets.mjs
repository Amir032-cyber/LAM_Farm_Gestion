// Copie les fichiers statiques du build (.open-next/assets) dans les
// assets Android pour que l'APK serve le JS/CSS/icônes même hors-ligne.
// Usage : npm run cf:build && npm run apk:sync && cd android && gradlew assembleDebug
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = resolve(root, ".open-next", "assets");
const dst = resolve(root, "android", "app", "src", "main", "assets", "offline_site");

if (!existsSync(src)) {
    console.error("Introuvable : .open-next/assets — lancez d'abord npm run cf:build");
    process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
cpSync(src, dst, { recursive: true });
console.log("Assets Android synchronisés :", dst);
