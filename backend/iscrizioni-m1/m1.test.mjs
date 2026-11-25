import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import postgres from "postgres";
import { createM1Server, openGateway } from "./server.mjs";
import { createReader } from "../../supabase/functions/richieste-orientamento/repository.ts";

const load = name => readFile(new URL(name, import.meta.url), "utf8");
const prefix = "00000000-0000-4000-8000-000000000";
const id = n => prefix + String(n).padStart(3, "0");
const issuer = "http://127.0.0.1:54321/auth/v1";
const localOptions = {
  host: "127.0.0.1", port: 55432, database: "janus_m0", password: "", ssl: false,
  max: 3, prepare: false, fetch_types: false, connect_timeout: 3, onnotice: () => {},
};
const sql = postgres({ ...localOptions, username: "postgres" });
const pair = await generateKeyPair("ES256");
const jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "sintetico-m1", alg: "ES256" }] };
const jwt = (actor, opts = {}) => new SignJWT({
  session_id: id(opts.session ?? actor + 100),
  role: opts.role ?? "authenticated", is_anonymous: opts.anonymous ?? false,
}).setProtectedHeader({ alg: "ES256", kid: "sintetico-m1" }).setIssuer(opts.issuer ?? issuer)
  .setAudience(opts.audience ?? "authenticated").setSubject(id(actor)).setIssuedAt()
  .setExpirationTime(opts.exp ?? "10m").sign(opts.key ?? pair.privateKey);
const tokens = new Map();
for (let n = 101; n <= 111; n++) tokens.set(n, await jwt(n));

let server;
let gateway;
let address;
const internalErrors = [];
async function start() {
  gateway = openGateway();
  server = createM1Server({ jwks, db: gateway, onError: code => internalErrors.push(code) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  address = "http://127.0.0.1:" + server.address().port + "/v1/pratiche/";
}
async function stop() {
  if (server) {
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  }
  if (gateway) { await gateway.end({ timeout: 3 }); gateway = undefined; }
}
async function request(actor, action, input = {}, status = 200) {
  const token = typeof actor === "number" ? tokens.get(actor) : actor;
  const response = await fetch(address + action, {
    method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(input),
  });
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  assert.equal(response.headers.get("cache-control"), "no-store");
  if (status !== 200) assert.deepEqual(Object.keys(body), ["errore"]);
  return body.dato ?? body;
}

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log("PASS " + name);
    passed++;
  } catch (error) {
    console.error("FAIL " + name);
    throw error;
  }
}

async function waitForLock() {
  for (let i = 0; i < 80; i++) {
    const [result] = await sql`SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity WHERE application_name = 'janus_m1_http'
      AND wait_event_type = 'Lock') AS attesa`;
    if (result.attesa) return;
    await sleep(20);
  }
  assert.fail("La seconda connessione non ha raggiunto il lock PostgreSQL.");
}

async function concurrent(first, other, firstConnection = openGateway()) {
  let unlock;
  let marked;
  let pending;
  const held = new Promise(resolve => { marked = resolve; });
  const release = new Promise(resolve => { unlock = resolve; });
  const firstCommit = firstConnection.begin(async tx => {
    const value = await first(tx);
    marked();
    await release;
    return value;
  });
  try {
    await Promise.race([held, firstCommit]);
    pending = other();
    pending.catch(() => {});
    await waitForLock();
    unlock();
    return [await firstCommit, await pending];
  } finally {
    unlock();
    await firstCommit.catch(() => {});
    await pending?.catch(() => {});
    await firstConnection.end({ timeout: 3 });
  }
}
const command = async (tx, actor, action, input) => (await tx`
  SELECT janus_iscrizioni.esegui(${id(actor)}::uuid, ${id(actor+100)}::uuid,
    ${action}, ${tx.json(input)}::jsonb) AS dato`)[0].dato;
async function runMigration(migration, enabled) {
  const connection = await sql.reserve();
  try {
    if (enabled) await connection`set janus.m1_local = 'on'`;
    return await connection.unsafe(migration).simple();
  } finally {
    await connection`rollback`;
    await connection`reset janus.m1_local`;
    connection.release();
  }
}

async function snapshot() {
  const [row] = await sql`SELECT jsonb_build_object(
    'studenti', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.studenti r),
    'dati', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.studenti_dati_personali r),
    'referenti', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.referenti r),
    'legami', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.studenti_referenti r),
    'orientamento', (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.richieste_contatto r)) AS contenuto`;
  return row.contenuto;
}

try {
  const [preflight] = await sql`SELECT current_setting('server_version_num')::int AS versione,
    current_setting('server_version') AS versione_testo, current_database() AS db,
    host(inet_server_addr()) AS host, to_regclass('public.studenti') IS NOT NULL AS m0,
    to_regclass('auth.sessions') IS NULL AS senza_sessioni,
    to_regnamespace('janus_iscrizioni') IS NULL AS senza_m1`;
  assert.ok(preflight.versione >= 170000 && preflight.versione < 180000 && preflight.db === "janus_m0" &&
    preflight.host === "127.0.0.1" && preflight.m0 && preflight.senza_sessioni && preflight.senza_m1);
  console.log("PostgreSQL " + preflight.versione_testo + " · gateway HTTP e firme ES256 sintetiche");
  const migration = await load("../../supabase/m1-local/001_pratiche.sql");
  await check("Migrazione bloccata senza consenso esplicito alla base locale", async () => {
    await assert.rejects(runMigration(migration, false), { code: "P0001" });
    assert.equal((await sql`select to_regnamespace('janus_iscrizioni') is null as assente`)[0].assente, true);
  });
  await sql.unsafe(await load("../../tests/m1/fixtures.sql")).simple();
  await runMigration(migration, true);
  const original = await snapshot();
  await start();

  await check("Firma, issuer, audience, scadenza, sessione distinta, anonimo e ruolo JWT", async () => {
    const stranger = await generateKeyPair("ES256");
    const invalid = [null, await jwt(102, { issuer: "https://estraneo.example.test/auth/v1" }),
      await jwt(102, { audience: "anon" }), await jwt(102, { exp: 1 }), await jwt(102, { role: "anon" }),
      await jwt(102, { anonymous: true }), await jwt(102, { key: stranger.privateKey }),
      await jwt(102, { session: 203 }), await jwt(102, { session: 999 }), tokens.get(111)];
    for (const token of invalid) await request(token, "elenco", {}, 401);
  });
  await check("Solo profili attivi M1 e nessuna delega implicita", async () => {
    for (const actor of [104, 105, 106, 107, 108, 109, 110]) await request(actor, "elenco", {}, 403);
    for (const action of ["crea", "converti", "salva", "congela"]) await request(101, action, {}, 403);
    await request(102, "assegna", {}, 403);
    await request(102, "collega", {}, 403);
    await request(102, "audit", {}, 403);
  });

  let pratica;
  await check("Creazione manuale, versionamento, assegnazione iniziale derivata e lettura", async () => {
    pratica = await request(102, "crea", { dati: { nome: "Prima bozza", comune_residenza: "Sintetico" } });
    assert.match(pratica.codice, /^M1-\d+$/);
    assert.equal(pratica.versione, 1);
    assert.equal(pratica.assegnata_a, id(102));
    assert.equal(pratica.origine, "manuale");
    assert.equal((await request(102, "dettaglio", { id: pratica.id })).dati.nome, "Prima bozza");
    await request(103, "dettaglio", { id: pratica.id }, 404);
    assert.equal((await request(103, "elenco")).length, 0);
    assert.equal((await request(101, "elenco"))[0].id, pratica.id);
    assert.deepEqual(await request(102, "crea", { assegnata_a: id(103) }, 422), { errore: "input_non_valido" });
  });

  await check("Bozza persistente dopo riavvio del gateway e nuova connessione PostgreSQL", async () => {
    const updated = await request(102, "salva", { id: pratica.id, versione: 1, dati: { nome: "Salvata" } });
    assert.equal(updated.versione, 2);
    await stop();
    await start();
    assert.deepEqual((await request(102, "dettaglio", { id: pratica.id })).dati, { nome: "Salvata" });
  });
  await check("Validazione DTO e rollback di un salvataggio non valido", async () => {
    for (const dati of [{ ruolo: "Admin" }, { norme: {} }, { email: 7 }, { nome: "x".repeat(81) }, null]) {
      await request(102, "salva", { id: pratica.id, versione: 2, dati }, 422);
    }
    const p = await request(102, "dettaglio", { id: pratica.id });
    assert.equal(p.versione, 2);
    assert.deepEqual(p.dati, { nome: "Salvata" });
  });
  await check("Congelamento e recupero delle revisioni, con contenuto indipendente dalla bozza", async () => {
    const result = await request(102, "congela", { id: pratica.id, versione: 2 });
    assert.equal(result.revisione, 1);
    assert.equal(result.versione, 3);
    await request(102, "salva", { id: pratica.id, versione: 3, dati: { nome: "Nuova revisione" } });
    await request(102, "congela", { id: pratica.id, versione: 4 });
    const history = await request(102, "revisioni", { id: pratica.id });
    assert.deepEqual(history.map(r => [r.numero, r.versione_bozza]), [[2, 4], [1, 2]]);
    assert.equal(history[0].dati, undefined);
    const first = await request(101, "revisione", { id: pratica.id, numero: 1 });
    assert.deepEqual(first.dati, { nome: "Salvata" });
    assert.deepEqual((await request(102, "revisione", { id: pratica.id, numero: 2 })).dati, { nome: "Nuova revisione" });
    await request(103, "revisione", { id: pratica.id, numero: 1 }, 404);
  });
  await check("Conflitto concorrente reale: il secondo salvataggio riceve 409", async () => {
    const input = { id: pratica.id, versione: 5, dati: { nome: "Unica scrittura" } };
    const [winner, loser] = await concurrent(
      tx => command(tx, 102, "salva", input),
      () => request(102, "salva", { ...input, dati: { nome: "Scrittura perdente" } }, 409),
    );
    assert.equal(winner.versione, 6);
    assert.deepEqual(loser, { errore: "conflitto" });
    assert.equal((await request(102, "dettaglio", { id: pratica.id })).dati.nome, input.dati.nome);
  });
  await check("Riassegnazione, coda minimizzata e impedimento di autoassegnazione", async () => {
    for (const target of [104, 105, 106, 999]) {
      await request(101, "assegna", { id: pratica.id, versione: 6, assegnata_a: id(target) }, 422);
    }
    await request(101, "assegna", { id: pratica.id, versione: 6, assegnata_a: null });
    const [queued] = await request(103, "elenco");
    assert.equal(queued.assegnata_a, null);
    assert.equal(queued.dati, undefined);
    assert.equal(queued.studente_id, undefined);
    await request(103, "dettaglio", { id: pratica.id }, 404);
    await request(103, "salva", { id: pratica.id, versione: 7, dati: {} }, 404);
    await request(103, "assegna", { id: pratica.id, versione: 7, assegnata_a: id(103) }, 403);
    await request(101, "assegna", { id: pratica.id, versione: 7, assegnata_a: id(103) });
    await request(102, "dettaglio", { id: pratica.id }, 404);
    assert.equal((await request(103, "dettaglio", { id: pratica.id })).versione, 8);
  });
  await check("Collegamento e scollegamento di un solo riferimento studente esistente", async () => {
    await request(101, "collega", { id: pratica.id, versione: 8, studente_id: id(999) }, 422);
    await request(101, "collega", { id: pratica.id, versione: 8, studente_id: id(11) });
    assert.equal((await request(103, "dettaglio", { id: pratica.id })).studente_id, id(11));
    await request(101, "collega", { id: pratica.id, versione: 9, studente_id: null });
    assert.equal((await request(103, "dettaglio", { id: pratica.id })).studente_id, null);
  });

  let conversione;
  await check("Conversione con sei campi minimi, provenienza non verificata e filtri sull'origine", async () => {
    await request(102, "converti", { richiesta_id: id(304) }, 404);
    await request(102, "converti", { richiesta_id: id(999) }, 404);
    conversione = await request(102, "converti", { richiesta_id: id(301) });
    assert.equal(conversione.origine, "orientamento");
    const detail = await request(102, "dettaglio", { id: conversione.id });
    assert.deepEqual(Object.keys(detail.dati).sort(), [
      "cognome", "email", "indirizzo_interesse", "modalita_interesse", "nome", "telefono",
    ]);
    assert.deepEqual(detail.provenienza, { richiesta_id: id(301), dati_importati: detail.dati, verificato: false });
    assert.equal(detail.studente_id, null);
    await request(102, "salva", { id: conversione.id, versione: 1, dati: { nome: "Dichiarato a mano" } });
    const changed = await request(102, "dettaglio", { id: conversione.id });
    assert.equal(changed.provenienza.dati_importati.nome, "M1-1");
    assert.equal(changed.dati.nome, "Dichiarato a mano");
  });
  await check("Retry idempotente senza sovrascrittura o audit duplicato e fuori perimetro uniforme", async () => {
    const retry = await request(102, "converti", { richiesta_id: id(301) });
    assert.equal(retry.id, conversione.id);
    assert.equal(retry.versione, 2);
    await request(103, "converti", { richiesta_id: id(301) }, 404);
    const audit = await request(101, "audit", { id: conversione.id });
    assert.equal(audit.filter(e => e.azione === "conversione").length, 1);
  });
  await check("Due conversioni concorrenti sullo stesso record creano una pratica e un audit", async () => {
    const input = { richiesta_id: id(302) };
    const [first, second] = await concurrent(
      tx => command(tx, 102, "converti", input),
      () => request(102, "converti", input),
    );
    assert.equal(first.id, second.id);
    const [count] = await sql`SELECT count(*)::int AS n FROM janus_iscrizioni.audit
      WHERE domanda_id = ${first.id} AND azione = 'conversione'`;
    assert.equal(count.n, 1);
  });
  await check("Due operatori concorrenti vedono solo la conversione nel proprio perimetro", async () => {
    const input = { richiesta_id: id(305) };
    const [first, other] = await concurrent(
      tx => command(tx, 102, "converti", input),
      () => request(103, "converti", input, 404),
    );
    assert.ok(first.id);
    assert.deepEqual(other, { errore: "pratica_non_disponibile" });
  });
  await check("Errore in audit: conversione e bozza tornano indietro atomicamente", async () => {
    const [before] = await sql`SELECT (SELECT count(*) FROM janus_iscrizioni.domande) AS d,
      (SELECT count(*) FROM janus_iscrizioni.bozze) AS b, (SELECT count(*) FROM janus_iscrizioni.audit) AS a`;
    await sql.unsafe(`
      CREATE SCHEMA m1_test;
      CREATE FUNCTION m1_test.errore() RETURNS trigger LANGUAGE plpgsql AS
      $$BEGIN RAISE EXCEPTION 'guasto sintetico in audit'; END$$;
      CREATE TRIGGER m1_test_errore BEFORE INSERT ON janus_iscrizioni.audit
      FOR EACH ROW EXECUTE FUNCTION m1_test.errore();
    `).simple();
    try {
      await request(102, "converti", { richiesta_id: id(303) }, 503);
      const [after] = await sql`SELECT (SELECT count(*) FROM janus_iscrizioni.domande) AS d,
        (SELECT count(*) FROM janus_iscrizioni.bozze) AS b, (SELECT count(*) FROM janus_iscrizioni.audit) AS a`;
      assert.deepEqual(after, before);
      assert.deepEqual(internalErrors, ["P0001"]);
    } finally {
      await sql.unsafe(`DROP TRIGGER m1_test_errore ON janus_iscrizioni.audit;
        DROP FUNCTION m1_test.errore(); DROP SCHEMA m1_test;`).simple();
    }
    assert.equal((await request(102, "converti", { richiesta_id: id(303) })).origine, "orientamento");
  });
  await check("Revoca concorrente del profilo vince prima della modifica della pratica", async () => {
    await concurrent(
      tx => tx`UPDATE janus_privato.profili_aziendali SET attivo = false WHERE utente_id = ${id(103)}`,
      () => request(103, "salva", { id: pratica.id, versione: 10, dati: { nome: "Negata" } }, 403),
      postgres({ ...localOptions, username: "postgres", max: 1 }),
    );
    const saved = await request(101, "dettaglio", { id: pratica.id });
    assert.equal(saved.versione, 10);
    assert.equal(saved.dati.nome, "Unica scrittura");
  });
  await check("Revoca sessione e disattivazione profilo bloccano una credenziale ancora firmata", async () => {
    await sql`DELETE FROM auth.sessions WHERE id = ${id(203)}`;
    await request(103, "dettaglio", { id: pratica.id }, 401);
    await sql`UPDATE janus_privato.profili_aziendali SET attivo = false WHERE utente_id = ${id(102)}`;
    await request(102, "converti", { richiesta_id: id(301) }, 403);
  });

  await check("Data API e gateway: nessun accesso SQL diretto a tabelle o helper", async () => {
    for (const role of ["anon", "authenticated", "service_role", "janus_orientation_edge", "janus_orientation_reader", "janus_m1_gateway"]) {
      await assert.rejects(sql.begin(async tx => {
        await tx`set local role ${tx(role)}`;
        await tx`select * from janus_iscrizioni.bozze`;
      }), { code: "42501" });
    }
    for (const role of ["anon", "authenticated", "service_role", "janus_orientation_reader"]) {
      const [access] = await sql`SELECT has_function_privilege(${role},
        'janus_iscrizioni.esegui(uuid, uuid, text, jsonb)', 'EXECUTE') AS has_access`;
      assert.equal(access.has_access, false);
    }
    await assert.rejects(gateway`select janus_iscrizioni.crea(NULL, '{}'::jsonb)`, { code: "42501" });
    await assert.rejects(gateway`set role janus_m1_exec`, { code: "42501" });
    await assert.rejects(sql.begin(async tx => {
      await tx`set local role janus_m1_exec`;
      await tx`update janus_privato.profili_aziendali set attivo = true where utente_id = ${id(104)}`;
    }), { code: "42501" });
  });
  await check("RLS di perimetro, revisioni e audit append-only", async () => {
    const [state] = await sql`select count(*)::int as n from pg_class c
      join pg_namespace n on n.oid=c.relnamespace where n.nspname='janus_iscrizioni'
      and c.relrowsecurity and c.relforcerowsecurity`;
    assert.equal(state.n, 4);
    await sql.begin(async tx => {
      await tx`set local role janus_m1_exec`;
      await tx`select set_config('janus_m1.attore', ${id(102)}, true), set_config('janus_m1.ruolo', 'Segreteria', true)`;
      const [visible] = await tx`select count(*)::int as n from janus_iscrizioni.domande where id=${pratica.id}`;
      assert.equal(visible.n, 0);
      const [sensitive] = await tx`select count(*)::int as n from janus_iscrizioni.revisioni where domanda_id=${pratica.id}`;
      assert.equal(sensitive.n, 0);
    });
    await assert.rejects(sql`update janus_iscrizioni.revisioni set dati='{}'`, { code: "55000" });
    await assert.rejects(sql`delete from janus_iscrizioni.audit`, { code: "55000" });
    await assert.rejects(sql`truncate janus_iscrizioni.audit`, { code: "55000" });
    const audit = await request(101, "audit", { id: pratica.id });
    assert.ok(audit.some(e => e.azione === "assegnazione" && e.assegnazione_successiva === id(103)));
    assert.ok(!JSON.stringify(audit).includes("Unica scrittura"));
  });
  await check("Il repository Orientamento originale legge ancora con il proprio ruolo tecnico", async () => {
    const edge = postgres({ ...localOptions, username: "janus_orientation_edge", max: 1 });
    try {
      const read = createReader(edge);
      assert.equal((await read(reader => reader.profile(id(101)))).role, "Admin");
      const list = await read(reader => reader.list({ page: 1, search: "", status: "", modality: "" }));
      assert.equal(list.total, 26);
      assert.equal(list.items.length, 20);
      assert.equal(Object.hasOwn(list.items[0], "consenso_marketing"), false);
      await assert.rejects(edge`select id from public.richieste_contatto`, { code: "42501" });
    } finally {
      await edge.end({ timeout: 3 });
    }
  });
  await check("Anagrafica, referenti e richieste di Orientamento invariati per contenuto", async () => {
    assert.deepEqual(await snapshot(), original);
  });
  await check("Rollback operativo impedisce il login gateway e conserva le righe", async () => {
    await stop();
    const [before] = await sql`SELECT count(*) AS n FROM janus_iscrizioni.domande`;
    const rollback = await load("../../supabase/m1-local/disabilita.sql");
    await runMigration(rollback, true);
    const disabled = openGateway();
    try {
      await assert.rejects(disabled`select 1`, { code: "28000" });
    } finally {
      await disabled.end({ timeout: 3 });
    }
    assert.deepEqual((await sql`SELECT count(*) AS n FROM janus_iscrizioni.domande`)[0], before);
    assert.equal((await sql`select has_function_privilege('janus_m1_gateway',
      'janus_iscrizioni.esegui(uuid, uuid, text, jsonb)', 'EXECUTE') as accesso`)[0].accesso, false);
  });
  console.log("PASS totali: " + passed);
} finally {
  await stop();
  await sql.end({ timeout: 3 });
}
