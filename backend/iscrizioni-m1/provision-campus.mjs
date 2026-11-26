import postgres from "postgres";
import { supabaseIdentity } from "./cloud-auth.mjs";
import { seedCatalog } from "./seed-catalog.mjs";

const roles = new Map([
  ["admin", "Admin"], ["segreteria", "Segreteria"], ["segreteria2", "Segreteria"],
  ["didattica", "Didattica"], ["amministrazione", "Amministrazione"], ["verifica", "Amministrazione"],
]);
const project = process.env.JANUS_CAMPUS_PROJECT_REF;
const key = process.env.JANUS_CAMPUS_PUBLISHABLE_KEY;
const endpoint = `https://${project}.supabase.co`;
const dsn = new URL(process.env.JANUS_CAMPUS_OWNER_DSN ?? "invalid:");
const username = decodeURIComponent(dsn.username);
const direct = dsn.hostname === `db.${project}.supabase.co` && username === "postgres";
const pooled = dsn.hostname.endsWith(".pooler.supabase.com") && username === `postgres.${project}`;
if (!/^[a-z0-9]{20}$/.test(project ?? "") || ["rwaotjfhiyhndlgljuuo", "xengiuzlqjymjusajcih"].includes(project) ||
    !key?.startsWith("sb_publishable_") || !(direct || pooled) || !dsn.password || dsn.search || dsn.hash ||
    dsn.protocol !== "postgresql:" || dsn.pathname !== "/postgres" || (dsn.port && dsn.port !== "5432")) {
  throw new Error("Verificare la destinazione isolata e le variabili Campus.");
}

const db = postgres(dsn.href, {
  ssl: { rejectUnauthorized: true, ...(process.env.JANUS_CAMPUS_DATABASE_CA ? { ca: process.env.JANUS_CAMPUS_DATABASE_CA } : {}) },
  max: 1, prepare: false, connect_timeout: 5, onnotice: () => {},
});

try {
  const [status] = await db`select to_regprocedure('janus_sessioni.pronta()') is not null as pronta`;
  if (!status.pronta) throw new Error("Schema Campus assente.");
  const identity = supabaseIdentity(endpoint, key);
  await identity.requirePrivateSignup();
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const values = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (process.argv[2] === "accounts") {
    const { adminKey, passwords } = values;
    if (typeof adminKey !== "string" || !adminKey.startsWith("sb_secret_")) throw new Error("Serve una chiave segreta del nuovo progetto Campus.");
    const [{ count }] = await db`SELECT count(*)::int FROM janus_campus_locale.operatori`;
    if (count !== 0) throw new Error("Gli operatori Campus risultano già predisposti.");
    for (const alias of roles.keys()) {
      if (typeof passwords?.[alias] !== "string" || passwords[alias].length < 20 || passwords[alias].length > 120) {
        throw new Error("Ogni operatore richiede una password sintetica distinta tra 20 e 120 caratteri.");
      }
    }
    if (new Set([...roles.keys()].map(alias => passwords[alias])).size !== roles.size) throw new Error("Le password devono essere distinte.");
    const users = [];
    for (const [alias, role] of roles) {
      const email = alias + "@janus-campus.test";
      const [existing] = await db`SELECT id FROM auth.users WHERE email=${email} AND email_confirmed_at IS NOT NULL`;
      if (existing) throw new Error("Account Auth preesistente. Verificarne la provenienza prima di collegarlo.");
      const response = await fetch(endpoint + "/auth/v1/admin/users", {
        method: "POST", headers: { apikey: adminKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: passwords[alias], email_confirm: true }),
        redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Creazione utente Auth non riuscita (HTTP " + response.status + ").");
      users.push({ id: (await response.json()).id, role, email });
    }
    await db.begin(async tx => {
      for (const user of users) {
        await tx`INSERT INTO janus_privato.profili_aziendali(utente_id,ruolo,attivo) VALUES (${user.id},${user.role},true)`;
        await tx`INSERT INTO janus_campus_locale.operatori(utente,email) VALUES (${user.id},${user.email})`;
      }
    });
    console.log("Sei operatori sintetici associati ai profili Campus.");
  } else if (process.argv[2] === "catalog") {
    const login = await identity.request("/token?grant_type=password", {
      payload: { email: "admin@janus-campus.test", password: values.password },
    });
    const token = login.access_token;
    const user = await identity.request("/user", { token, method: "GET" });
    const factor = user.factors?.find(item => item.factor_type === "totp" && item.status === "verified");
    if (!factor || typeof values.code !== "string" || !/^\d{6}$/.test(values.code)) {
      throw new Error("Completare il primo login Admin e fornire un codice MFA corrente.");
    }
    const path = "/factors/" + factor.id;
    const challenge = await identity.request(path + "/challenge", { token });
    const verified = await identity.request(path + "/verify", {
      token, payload: { challenge_id: challenge.id, code: values.code },
    });
    const claims = await identity.verify(verified.access_token);
    if (claims.aal !== "aal2") throw new Error("Il seed richiede una sessione Admin con MFA.");
    await db.begin(async tx => {
      const [{ count }] = await tx`SELECT count(*)::int FROM janus_catalogo.annualita`;
      const [{ ruolo }] = await tx`SELECT janus_sessioni.ruolo(${claims.sub},${claims.session_id}) AS ruolo`;
      if (ruolo !== "Admin" || count !== 0) throw new Error("Serve un Admin attivo e un catalogo vuoto.");
      await tx`SELECT janus_sessioni.registra(${claims.sub},${claims.session_id},to_timestamp(${claims.exp}),${claims.aal})`;
      await seedCatalog(tx, claims.sub, claims.session_id);
      await tx`SELECT janus_sessioni.revoca(${claims.sub},${claims.session_id})`;
    });
    await identity.request("/logout?scope=local", { token: verified.access_token }).catch(() => {});
    console.log("Catalogo, tariffa e prerequisiti sintetici caricati.");
  } else {
    throw new Error("Specificare accounts oppure catalog.");
  }
} catch (error) {
  console.error(error.code ? "Operazione Campus non riuscita (" + error.code + ")." : "Operazione Campus non riuscita. Verificare configurazione e stato delle fixture.");
  process.exitCode = 1;
} finally {
  await db.end();
}
