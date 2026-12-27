/**
 * Applique les migrations SQL sur le projet Supabase heberge.
 *
 * Usage :
 *   1. Ajoutez dans .env.local (vous-meme, ne me l'envoyez pas) :
 *        SUPABASE_DB_URL=postgresql://postgres.axshkbrndwovjmixxtqa:MOT_DE_PASSE@aws-1-eu-west-1.pooler.supabase.com:5432/postgres
 *      (pooler session, port 5432 — le direct db.* n'accepte que IPv6)
 *   2. node scripts/apply-migration.mjs [fichier.sql ...]
 *      Sans argument : applique supabase/migrations/0001_init.sql
 *      Puis : node scripts/apply-migration.mjs supabase/seed.sql
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Charge .env.local sans dependance externe
const envPath = resolve(root, ".env.local");
if (existsSync(envPath)) {
    for (const ligne of readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m && !process.env[m[1]]) {
            process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
    }
}

const url = process.env.SUPABASE_DB_URL;
if (!url) {
    console.error(
        "SUPABASE_DB_URL absente de .env.local.\n" +
            "Ajoutez la chaine de connexion session pooler (port 5432) avec votre mot de passe base."
    );
    process.exit(1);
}

const fichiers =
    process.argv.slice(2).length > 0
        ? process.argv.slice(2)
        : ["supabase/migrations/0001_init.sql"];

const client = new pg.Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
});

await client.connect();
console.log("Connecte a Supabase.");

for (const f of fichiers) {
    const chemin = resolve(root, f);
    if (!existsSync(chemin)) {
        console.error(`Fichier introuvable : ${f}`);
        process.exit(1);
    }
    const sql = readFileSync(chemin, "utf8");
    console.log(`Execution de ${f} (${sql.length} caracteres)...`);
    const debut = Date.now();
    try {
        await client.query(sql);
        console.log(`OK ${f} en ${((Date.now() - debut) / 1000).toFixed(1)}s`);
    } catch (err) {
        console.error(`ECHEC sur ${f} :`, err.message);
        process.exit(1);
    }
}

await client.end();
console.log("Termine.");
