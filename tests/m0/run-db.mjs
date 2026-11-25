import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { createReader } from "../../supabase/functions/richieste-orientamento/repository.ts";
import { createHandler } from "../../supabase/functions/richieste-orientamento/handler.ts";

const local = name => readFile(new URL(name, import.meta.url), "utf8");
const snapshot = JSON.parse(await local("staging-metadata.json"));
const connection = {
  host: "127.0.0.1",
  port: 55432,
  database: "janus_m0",
  ssl: false,
  password: "",
  max: 1,
  prepare: false,
  fetch_types: false,
  connect_timeout: 5,
  onnotice: () => {},
};
const admin = postgres({ ...connection, user: "postgres" });
let passed = 0;
function pass(label) {
  passed++;
  console.log("PASS " + label);
}
function canonical(rows) {
  return Array.from(rows, table => ({
    ...table,
    indexes: [...table.indexes].sort((a,b) => a.definition.localeCompare(b.definition, "en")),
  }));
}
async function runChecks(tx, file) {
  const sets = await tx.unsafe(await local(file)).simple();
  for (const rows of sets) {
    for (const row of rows) {
      if (row.ok || row.denied) pass(row.ok ?? row.denied);
    }
  }
}

try {
  const [info] = await admin`
    select current_database() as db, current_user as who,
      host(inet_server_addr()) as address, current_setting('server_version_num')::int as version,
      current_setting('server_version') as version_name,
      count(*) filter (where nspname in ('auth', 'private', 'janus_privato'))::int as app_schemas
      from pg_namespace`;
  assert.equal(info.db, "janus_m0");
  assert.equal(info.who, "postgres");
  assert.equal(info.address, "127.0.0.1");
  assert.ok(info.version >= 170000 && info.version < 180000, "Serve PostgreSQL nativo 17.");
  assert.equal(info.app_schemas, 0, "Serve un cluster dedicato e vuoto.");
  const [existing] = await admin`select count(*)::int as n from pg_roles
    where rolname in ('anon','authenticated','authenticator','service_role','janus_orientation_edge','janus_orientation_reader')`;
  const [publicObjects] = await admin`select count(*)::int as n from pg_class c join pg_namespace n
    on n.oid=c.relnamespace where n.nspname='public'`;
  assert.equal(existing.n, 0, "Ruoli preesistenti. Usa un cluster PostgreSQL dedicato nuovo.");
  assert.equal(publicObjects.n, 0, "Oggetti in public. Usa un database vuoto dedicato.");
  console.log("PostgreSQL " + info.version_name + " · 127.0.0.1:55432/janus_m0");

  const gitContact = await local("../../supabase/migrations/20261111140000_crea_richieste_contatto_pubbliche.sql");
  await assert.rejects(admin.begin(async tx => {
    await tx.unsafe("CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA private").simple();
    await tx.unsafe(gitContact).simple();
  }), error => error.code === "42883" && error.message.includes("private.ha_permesso"));
  pass("Migrazione Git contatto su DB vuoto: manca private.ha_permesso (42883)");

  await admin.begin(async tx => {
    await tx.unsafe(await local("staging-schema.sql")).simple();
    await tx`set local search_path = public, pg_catalog`;
    const catalog = await tx.unsafe(await local("catalog.sql"));
    assert.deepEqual(canonical(catalog), canonical(snapshot.tables));
    pass("Parità catalogo: colonne, default, PK/FK/CHECK, indici, proprietari e RLS per 6 tabelle");
    await tx.unsafe(await local("check-support.sql")).simple();
    await tx.unsafe(await local("fixtures.sql")).simple();
    await runChecks(tx, "integrity.sql");
    await runChecks(tx, "privileges.sql");
    await tx`drop schema m0_checks cascade`;
  });

  const gitOrientation = await local("../../supabase/migrations/20261118093240_janus_orientation_readonly.sql");
  // In una transazione controllata si usa il corpo originale della migrazione.
  const body = gitOrientation.replace(/^begin;\s*$/im, "").replace(/^commit;\s*$/im, "");
  await assert.rejects(admin.begin(tx => tx.unsafe(body).simple()),
    error => error.code === "P0001" && error.message.startsWith("Preflight JANUS"));
  pass("Migrazione Git Orientamento: il preflight impedisce il replay su staging ricostruito (P0001)");

  const edge = postgres({ ...connection, user: "janus_orientation_edge" });
  try {
    const [session] = await edge`
      select current_user as role,
        current_setting('default_transaction_read_only') as read_only,
        current_setting('statement_timeout') as timeout,
        current_setting('idle_in_transaction_session_timeout') as idle_timeout`;
    assert.deepEqual(session, {
      role: "janus_orientation_edge", read_only: "on", timeout: "3s", idle_timeout: "5s",
    });
    await assert.rejects(edge`select id from public.richieste_contatto`, { code: "42501" });
    pass("Login tecnico nativo: configurazione effettiva e lettura diretta negata");

    const read = createReader(edge);
    const uid = "00000000-0000-4000-8000-000000000001";
    const inactive = "00000000-0000-4000-8000-000000000003";
    const filters = { page: 1, search: "", status: "", modality: "" };
    assert.equal(await read(reader => reader.profile(inactive)), null);
    assert.deepEqual(await read(reader => reader.profile(uid)), { role: "Admin" });
    pass("Repository reale: carica profilo attivo e ignora il profilo inattivo");

    const first = await read(reader => reader.list(filters));
    assert.equal(first.total, 21);
    assert.equal(first.items.length, 20);
    assert.deepEqual(first.counts, { nuova: 20, contattata: 1, in_valutazione: 0, chiusa: 0 });
    const second = await read(reader => reader.list({ ...filters, page: 2 }));
    assert.equal(second.items.length, 1);
    assert.ok(!first.items.some(row => row.id === second.items[0].id));
    assert.ok([...first.items, ...second.items].every(row =>
      !Object.hasOwn(row, "messaggio") && !Object.hasOwn(row, "consenso_marketing")));
    pass("Repository reale: 21 risultati, paginazione, ordinamento, conteggi e proiezione");

    const filtered = await read(reader => reader.list({
      ...filters, search: "ALLIEVO", status: "contattata", modality: "gold_digital",
    }));
    assert.equal(filtered.total, 1);
    assert.equal(filtered.items[0].id, second.items[0].id);
    assert.equal((await read(reader => reader.list({ ...filters, search: "%_" }))).total, 0);
    assert.equal((await read(reader => reader.detail(filtered.items[0].id))).messaggio, "Messaggio sintetico 1");
    assert.equal(await read(reader => reader.detail("00000000-0000-4000-8000-000000000099")), null);
    pass("Repository reale: filtri combinati, ricerca letterale, dettaglio presente e assente");

    const origin = "https://janus-m0.example.test";
    const identities = {
      "admin.test.token": uid,
      "didattica.test.token": "00000000-0000-4000-8000-000000000002",
      "inattivo.test.token": inactive,
    };
    const handler = createHandler({ origins: new Set([origin]), read, identify: async jwt => identities[jwt] ?? null });
    const request = (token, action) => handler(new Request(origin, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(action),
    }));
    for (const [token, status] of [[null, 401], ["didattica.test.token", 403],
      ["inattivo.test.token", 403], ["admin.test.token", 200]]) {
      assert.equal((await request(token, { action: "profile" })).status, status);
    }
    const listing = await request("admin.test.token", { action: "list", ...filters });
    assert.equal(listing.status, 200);
    assert.equal((await listing.json()).total, 21);
    const detail = await request("admin.test.token", { action: "detail", id: filtered.items[0].id });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).messaggio, "Messaggio sintetico 1");
    pass("Handler e PostgreSQL: 401, 403, 200 e payload di lista/dettaglio con identità simulate");

    const [after] = await edge`select current_user as role`;
    assert.equal(after.role, "janus_orientation_edge");
    await assert.rejects(edge`select ruolo from janus_privato.profili_aziendali`, { code: "42501" });
    pass("Fine transazione: SET LOCAL ROLE revocato automaticamente");
  } finally {
    await edge.end({ timeout: 3 });
  }
  console.log("PASS totali: " + passed);
} finally {
  await admin.end({ timeout: 3 });
}
