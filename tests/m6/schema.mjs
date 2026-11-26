import assert from "node:assert/strict";
import postgres from "../../backend/iscrizioni-m1/node_modules/postgres/src/index.js";
import { campusSchema } from "../../supabase/campus-staging/schema.mjs";

const db = postgres({ host: "127.0.0.1", port: 55432, database: "postgres", username: "postgres",
  ssl: false, max: 1, prepare: false, onnotice: () => {} });
const admin = "10000000-0000-4000-8000-000000000001";
const office = "10000000-0000-4000-8000-000000000002";
const sidAdmin = "20000000-0000-4000-8000-000000000001";
const sidOffice = "20000000-0000-4000-8000-000000000002";

try {
  await db.unsafe(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE ROLE managed_auth_owner NOLOGIN;
    CREATE ROLE migration_owner NOLOGIN CREATEROLE;
    GRANT CREATE ON DATABASE postgres TO migration_owner;
    GRANT USAGE, CREATE ON SCHEMA public TO migration_owner;
    CREATE SCHEMA auth AUTHORIZATION managed_auth_owner;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),not_after timestamptz);
    ALTER TABLE auth.users OWNER TO managed_auth_owner;
    ALTER TABLE auth.sessions OWNER TO managed_auth_owner;
    GRANT USAGE ON SCHEMA auth TO migration_owner;
    GRANT SELECT ON auth.sessions TO migration_owner;
    GRANT REFERENCES ON auth.users TO migration_owner;
  `).simple();
  const sql = (await campusSchema()).replaceAll(/\bpostgres\b/g, "migration_owner").replace(
    "current_database() <> 'migration_owner'", "current_database() <> 'postgres'");
  await db.begin(async tx => {
    await tx`SET LOCAL ROLE migration_owner`;
    await tx.unsafe(sql).simple();
  });
  await db`INSERT INTO auth.users VALUES (${admin}),(${office})`;
  await db`INSERT INTO auth.sessions VALUES (${sidAdmin},${admin},NULL),(${sidOffice},${office},NULL)`;
  await db`INSERT INTO janus_privato.profili_aziendali(utente_id,ruolo,attivo)
    VALUES (${admin},'Admin',true),(${office},'Segreteria',true)`;
  await db`INSERT INTO janus_campus_locale.operatori VALUES
    (${admin},'admin@janus-campus.test'),(${office},'segreteria@janus-campus.test')`;
  const gateway = postgres({ host: "127.0.0.1", port: 55432, database: "postgres", username: "janus_m1_gateway",
    ssl: false, max: 1, prepare: false, onnotice: () => {} });
  try {
    const [{ pronta }] = await gateway`SELECT janus_sessioni.pronta() AS pronta`;
    assert.equal(pronta, true);
    const verify = (user, session, aal) => gateway`SELECT janus_sessioni.registra(${user}::uuid,${session}::uuid,now()+interval '15 minutes',${aal})`;
    const profile = (user, session) => gateway`SELECT janus_campus_locale.leggi(${user}::uuid,${session}::uuid,'profilo','{}') AS dato`;
    await assert.rejects(verify(admin, sidAdmin, "aal1"), { code: "28000" });
    await verify(admin, sidAdmin, "aal2");
    await verify(office, sidOffice, "aal1");
    assert.equal((await profile(admin, sidAdmin))[0].dato.ruolo, "Admin");
    assert.equal((await profile(office, sidOffice))[0].dato.ruolo, "Segreteria");
    const corretta = await gateway`SELECT janus_iscrizioni.esegui(${office}::uuid,${sidOffice}::uuid,'crea','{}') AS dato`;
    assert.ok(corretta[0].dato.id);
    await assert.rejects(gateway`SELECT * FROM janus_sessioni.sessioni`, { code: "42501" });
    await assert.rejects(gateway`SELECT * FROM auth.sessions`, { code: "42501" });
    await gateway`SELECT janus_sessioni.revoca(${office}::uuid,${sidOffice}::uuid)`;
    await assert.rejects(profile(office,sidOffice), { code: "28000" });
    await assert.rejects(verify(office, sidAdmin, "aal1"), { code: "28000" });
    await db`DELETE FROM auth.sessions WHERE id=${sidAdmin}`;
    await assert.rejects(profile(admin,sidAdmin), { code: "28000" });
  } finally {
    await gateway.end();
  }
  console.log("PASS PostgreSQL 17: M0–M5, ruolo migrazione non superuser, MFA Admin, profilo, creazione persistente e revoche.");
} finally {
  await db.end();
}
