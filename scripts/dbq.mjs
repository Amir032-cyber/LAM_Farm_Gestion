import { readFileSync } from "node:fs";
import pg from "pg";
for (const l of readFileSync(".env.local","utf8").split(/\r?\n/)) {
  const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if(m&&!process.env[m[1]]) process.env[m[1]]=m[2].replace(/^["']|["']$/g,"");
}
const c=new pg.Client({connectionString:process.env.SUPABASE_DB_URL.replace(/:5432\//,":6543/")});
await c.connect();
const q=process.argv[2];
const r=await c.query(q);
console.log(JSON.stringify(r.rows,null,1).slice(0,8000));
await c.end();
