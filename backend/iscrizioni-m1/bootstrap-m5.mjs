import { createHash, randomBytes, scryptSync } from "node:crypto";
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { resolve } from "node:path";
import { exportJWK, generateKeyPair } from "jose";
import postgres from "postgres";
import { seedCatalog } from "./seed-catalog.mjs";

const base = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, base), "utf8");
const dir = resolve(process.argv[2] ?? ".janus-local");
await mkdir(dir,{recursive:true,mode:0o700});
for (const name of ["auth.json","accessi.json"]) {
  const exists = await access(resolve(dir,name)).then(()=>true, error=>{
    if(error.code==="ENOENT") return false;
    throw error;
  });
  if(exists) throw Error("La cartella contiene già credenziali sintetiche. Scegli una cartella nuova prima di inizializzare.");
}
const db = postgres({ host:"127.0.0.1", port:55432, database:"janus_m0", username:"postgres", password:"",
  ssl:false, prepare:false, fetch_types:false, max:1, onnotice:()=>{} });
function id(n) { return "00000000-0000-4000-8000-000000000" + String(n).padStart(3,"0"); }
const accounts = [["admin",101],["segreteria",102],["segreteria2",103],["didattica",106],["amministrazione",107],["verifica",112]];
try {
  const [pre] = await db`select inet_server_addr()::text as host,current_database() as db,
    current_setting('server_version_num')::int as version,
    to_regclass('public.studenti') is null as vuoto,
    not exists(select 1 from pg_roles where rolname in ('anon','janus_m1_gateway','janus_m5_exec')) as ruoli`;
  const dockerLoopback = process.env.JANUS_M5_DOCKER_LOOPBACK === "1" &&
    /^(10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.])/.test(pre.host);
  if ((!["127.0.0.1","127.0.0.1/32"].includes(pre.host) && !dockerLoopback) || pre.db!=="janus_m0" ||
      Math.trunc(pre.version/10000)!==17 || !pre.vuoto || !pre.ruoli) throw Error("Serve un cluster PostgreSQL 17 dedicato e vuoto.");
  await db.unsafe(await read("tests/m0/staging-schema.sql")).simple();
  await db.unsafe(await read("tests/m1/fixtures.sql")).simple();
  await db`insert into auth.users(id) values(${id(112)})`;
  await db`insert into janus_privato.profili_aziendali(utente_id,ruolo,attivo) values(${id(112)},'Amministrazione',true)`;
  for (const [stage,file] of [["m1","001_pratiche"],["m2","002_catalogo_validazioni"],["m3","003_economia"],
    ["m4","004_attivazione"],["m5","005_campus"]]) {
    await db.unsafe("SET janus."+stage+"_local='on'");
    await db.unsafe(await read("supabase/"+stage+"-local/"+file+".sql")).simple();
    await db.unsafe("RESET janus."+stage+"_local");
  }
  for (const [alias,n] of accounts) {
    await db`insert into janus_campus_locale.operatori values(${id(n)},${alias+"@janus-local.test"})`;
  }
  const a=id(101), sid=id(201);
  await seedCatalog(db, a, sid);
  const pair=await generateKeyPair("ES256",{extractable:true});
  const kid="m5-"+createHash("sha256").update(randomBytes(16)).digest("hex").slice(0,12);
  const privateKey={...await exportJWK(pair.privateKey),kid,alg:"ES256"};
  const jwks={keys:[{...await exportJWK(pair.publicKey),kid,alg:"ES256"}]};
  const credentials=accounts.map(([alias])=>{
    const email=alias+"@janus-local.test";
    const password=randomBytes(15).toString("base64url");
    const salt=randomBytes(16);
    return {email,password,salt:salt.toString("hex"),digest:scryptSync(password,salt,32).toString("hex")};
  });
  await writeFile(resolve(dir,"auth.json"),JSON.stringify({privateKey,jwks,accounts:credentials.map(({email,salt,digest})=>({email,salt,digest}))}),{mode:0o600,flag:"wx"});
  await writeFile(resolve(dir,"accessi.json"),JSON.stringify(credentials.map(({email,password})=>({email,password})),null,2),{mode:0o600,flag:"wx"});
  console.log("Fixture sintetiche inizializzate. Account locali in "+resolve(dir,"accessi.json"));
} finally { await db.end({timeout:3}); }
