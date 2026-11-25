import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import postgres from "postgres";
import { createM1Server, openGateway } from "./server.mjs";
import { configuration, synthId as id } from "../../tests/m2/fixture.mjs";

const testFile = name => readFile(new URL(name, import.meta.url), "utf8");
const admin = postgres({ host: "127.0.0.1", port: 55432, database: "janus_m0", username: "postgres",
  password: "", ssl: false, prepare: false, fetch_types: false, onnotice: () => {} });
const [preflight] = await admin`select host(inet_server_addr()) as ip,
  current_database() as db, current_setting('server_version_num')::int as version,
  to_regclass('public.studenti') is not null as m0, to_regnamespace('janus_iscrizioni') is null as fresh`;
assert.ok(preflight.ip === "127.0.0.1" && preflight.db === "janus_m0" &&
  Math.trunc(preflight.version / 10000) === 17 && preflight.m0 && preflight.fresh);
const migrations = {
  m1: await testFile("../../supabase/m1-local/001_pratiche.sql"),
  m2: await testFile("../../supabase/m2-local/002_catalogo_validazioni.sql"),
  rollback: await testFile("../../supabase/m2-local/disabilita.sql"),
};
const pair = await generateKeyPair("ES256");
const jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "sintetico-m2", alg: "ES256" }] };
const tokens = new Map();
for (const a of [101, 102, 103, 104, 105, 106]) {
  tokens.set(a, await new SignJWT({ session_id: id(a + 100), role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "sintetico-m2" })
    .setIssuer("http://127.0.0.1:54321/auth/v1").setAudience("authenticated")
    .setSubject(id(a)).setIssuedAt().setExpirationTime("10m").sign(pair.privateKey));
}
const gateway = openGateway();
const server = createM1Server({ db: gateway, jwks, m2: true, onError: code => console.error(code) });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
async function request(actor, action, body = {}, status = 200, domain = "iscrizioni-m2") {
  const headers = { "content-type": "application/json" };
  if (actor) headers.authorization = "Bearer " + tokens.get(actor);
  const response = await fetch(base + "/v1/" + domain + "/" + action, { method: "POST", headers,
    body: JSON.stringify(body) });
  const result = await response.json();
  assert.equal(response.status, status, action + " " + JSON.stringify(result));
  return result.dato ?? result;
}
const m1 = (actor, action, input, status) => request(actor, action, input, status, "pratiche");
async function apply(name, setting) {
  const tx = await admin.reserve();
  try {
    if (setting) await tx.unsafe("SET janus." + setting + "_local = 'on'");
    await tx.unsafe(migrations[name]).simple();
  } finally {
    await tx`rollback`;
    await tx`reset all`;
    tx.release();
  }
}
let total = 0;
async function check(description, test) {
  try {
    await test();
    total++;
    console.log("PASS " + description);
  } catch (error) {
    console.error("FAIL " + description);
    throw error;
  }
}
const [clock] = await admin`select ((statement_timestamp() at time zone 'Europe/Rome')::date)::text as day`;
function day(offset) {
  const value = new Date(clock.day + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}
const config = configuration(day);
const identity = {
  nome: "SINT-M2", cognome: "SINT-TEST", comune_residenza: "Sintetico",
  provincia_residenza: "RM", email: "m2@example.test", data_nascita: "2000-01-01",
};
let offer, profile, annuality, adult;
const authorization = offerta_id => ({ offerta_id, riferimento: "SINT-AUT" });
async function draft(offerta_id, { minor = false, classi = [1, 2] } = {}) {
  const data = { ...identity, ...(minor ? { data_nascita: day(-1000) } : {}) };
  const d = await m1(102, "crea", { dati: data });
  const r = await m1(102, "congela", { id: d.id, versione: d.versione });
  const key = { id: d.id, revisione: r.revisione, versione: r.versione };
  await request(102, "proponi", { ...key, offerta_id, classi, firma: minor ? "rappresentante" : "propria",
    ...(minor ? { rappresentante: id(901) } : {}) });
  return key;
}
const evidence = (key, tipo, dettagli, options = {}, actor = 102, status = 200) =>
  request(actor, "evidenza", { ...key, tipo, dettagli, esito: "confermata", fonte: "SINT-EV", ...options }, status);
async function preparePresentation(key, minor = false) {
  await evidence(key, "recapito", minor ? { soggetto: "rappresentante", soggetto_id: id(901) } : { soggetto: "proprio" });
  await evidence(key, "dichiarazione", { testo: "SINT-V1", informativa: "SINT-INF",
    firmatario: minor ? "rappresentante" : "propria", ...(minor ? { soggetto_id: id(901) } : {}) },
  { requisito: "DIC" });
}
function scenarioSnapshot() {
  return admin`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti_dati_personali t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.referenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti_referenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.richieste_contatto t)) as before`;
}
async function review(key, offerId, minor = false) {
  await request(102, "avviaverifica", key);
  await request(101, "assegnadidattica", { ...key, utente_id: id(106) });
  await evidence(key, "segreteria", { verifica_completa: true });
  await evidence(key, "identita", { identificatore: "SINT-IDENTITA", conflitti: false });
  await evidence(key, "didattica", { carriera: "SINT-CARRIERA", classi: [1, 2], offerta_id: offerId,
    prerequisiti_verificati: true }, {}, 106);
  await evidence(key, "documento", { facsimile: "SINT-FILE", testo: "SINT-V1", finalizzato: true }, { requisito: "ID" });
  if (minor) await evidence(key, "rappresentanza", { soggetto_id: id(901),
    titolo: "SINT-TITOLO", potere_dichiarare: true }, { valida_fino: day(2) + "T10:00:00Z" });
}

try {
  await admin.unsafe(await testFile("../../tests/m1/fixtures.sql")).simple();
  await apply("m1", "m1");
  const snapshot = await scenarioSnapshot();
  await check("Guardia locale e installazione atomica M2 dopo M0/M1", async () => {
    await assert.rejects(apply("m2"), { code: "P0001" });
    await apply("m2", "m2");
  });
  await check("Integrità: 13 indirizzi, RIM in AFM, 3 modalità, classi 1–5 e FK", async () => {
    const [row] = await admin`select (select count(*)::int from janus_catalogo.indirizzi) as indirizzi,
      (select count(*)::int from janus_catalogo.gold) as gold,
      (select indirizzo from janus_catalogo.articolazioni where codice='ART-AFM-RIM') as rim,
      (select jsonb_agg(anno order by anno) from janus_catalogo.classi) as classi`;
    assert.deepEqual(row, { indirizzi: 13, gold: 3, rim: "CF-09", classi: [1, 2, 3, 4, 5] });
    await request(101, "offerta", { codice: "SINT-BAD", indirizzo: "CF-01", gold: "gold_digital",
      articolazione: "ART-AFM-RIM" }, 422);
  });
  await check("Ruoli, sessione e modifica config respinti fuori dalle capacità", async () => {
    await request(null, "annualita", config.annuality, 401);
    for (const actor of [102, 104, 105, 106]) await request(actor, "annualita", config.annuality, 403);
    await m1(101, "crea", {}, 403);
    await m1(106, "elenco", {}, 403);
    const [privileges] = await admin`select bool_or(
      has_schema_privilege(r, 'janus_catalogo', 'USAGE') OR
      has_function_privilege(r, 'janus_catalogo.esegui(uuid,uuid,text,jsonb)', 'EXECUTE')
    ) as accesso from unnest(array['anon','authenticated','service_role']) r`;
    assert.equal(privileges.accesso, false);
    const standby = createM1Server({ db: gateway, jwks });
    standby.listen(0, "127.0.0.1");
    await once(standby, "listening");
    try {
      const result = await fetch("http://127.0.0.1:" + standby.address().port + "/v1/iscrizioni-m2/stato");
      assert.equal(result.status, 404);
    } finally {
      await new Promise(resolve => standby.close(resolve));
    }
  });
  await check("Offerta incompleta e offerta completa priva di autorizzazione separate", async () => {
    const partial = await request(101, "offerta", { codice: "SINT-PARZIALE", indirizzo: "CF-09", gold: "gold_digital" });
    assert.equal((await request(101, "pubblica", { offerta_id: partial.id })).esito, "bloccata");
    annuality = await request(101, "annualita", config.annuality);
    profile = await request(101, "profilo", config.profile);
    Object.assign(config.offer, { annualita_id: annuality.id, profilo_id: profile.id });
    offer = await request(101, "offerta", config.offer);
    assert.deepEqual(await request(101, "offertastato", { offerta_id: offer.id }),
      { completa: true, mancanze: [], autorizzata: false, pubblicata: false, ritirata: false });
    assert.deepEqual((await request(101, "pubblica", { offerta_id: offer.id })).mancanze, ["autorizzazione_sintetica"]);
    await request(101, "autorizza", authorization(offer.id));
    await request(101, "pubblica", { offerta_id: offer.id });
  });
  await check("SIA esclusa anche con configurazione sintetica completa", async () => {
    const sia = await request(101, "offerta", { ...config.offer, codice: "SINT-SIA", articolazione: "ART-AFM-SIA" });
    assert.ok((await request(101, "autorizza", authorization(sia.id))).mancanze.includes("articolazione_non_confermata"));
    assert.equal((await request(101, "pubblica", { offerta_id: sia.id })).esito, "bloccata");
  });
  await check("Anno e finestra incoerenti, finestra chiusa e sovrapposizione fra annualità", async () => {
    await request(101, "annualita", { ...config.annuality, durante_servizio: false }, 422);
    const expired = await request(101, "offerta", { ...config.offer, codice: "SINT-SCADUTA", gold: "gold_experience",
      iscrizioni_al: day(-3) });
    const secondYear = await request(101, "annualita", { ...config.annuality, codice: "SINT-ANNO-DUE" });
    const overlap = await request(101, "offerta", { ...config.offer, codice: "SINT-OVERLAP", gold: "gold_academy_live",
      annualita_id: secondYear.id });
    const pairs = [[offer.id, expired.id], [overlap.id, expired.id]];
    for (const [a, b] of pairs) {
      await request(101, "compatibilita", { a, b, dal: day(-2), al: day(0), esito: "incompatibili", riferimento: "SINT-COP" });
    }
    assert.ok((await request(101, "autorizza", authorization(expired.id))).mancanze.includes("sovrapposizioni_non_coperte"));
    for (const [a, b] of pairs) {
      await request(101, "compatibilita", { a, b, dal: day(-2), al: day(30), esito: "incompatibili", riferimento: "SINT-COP" });
    }
    await request(101, "autorizza", authorization(expired.id));
    await request(101, "pubblica", { offerta_id: expired.id });
    const key = await draft(expired.id);
    assert.equal((await request(102, "presenta", key)).regole["PRE-03"].esito, "bloccante");
  });
  await check("Classi ammesse, coppie esplicite, duplicati e massimo configurato", async () => {
    for (const [classi, esito] of [[[5], "bloccante"], [[2, 3], "bloccante"], [[1, 3], "non_configurata"],
      [[1, 1], "bloccante"], [[1, 2, 3], "bloccante"]]) {
      const key = await draft(offer.id, { classi });
      assert.equal((await request(102, "presenta", key)).regole["PRE-03"].esito, esito);
    }
    await request(101, "offerta", { ...config.offer, massimo: 4 }, 422);
  });
  await check("Presentazione autorizzata e isolamento per pratica, revisione e stato", async () => {
    adult = await draft(offer.id);
    await request(101, "presenta", adult, 403);
    await request(103, "presenta", adult, 404);
    await request(102, "presenta", { ...adult, versione: 1 }, 409);
    const blocked = await request(102, "presenta", adult);
    assert.equal(blocked.regole["PRE-04"].esito, "da_completare");
    await preparePresentation(adult);
    const result = await request(102, "presenta", adult);
    assert.equal(result.stato, "presentata");
    assert.equal(result.regole["PRE-05"].esito, "non_applicabile");
    await request(102, "presenta", adult, 409);
    await m1(102, "salva", { id: adult.id, versione: adult.versione, dati: identity }, 409);
    await evidence(adult, "didattica", {}, {}, 106, 404);
  });
  await check("Approvazione e rifiuto bloccati senza evidenze, motivo del rifiuto obbligatorio", async () => {
    await review(adult, offer.id);
    await evidence(adult, "documento", {}, { requisito: "MIN" }, 102, 422);
    await request(101, "respingi", adult, 422);
    await evidence(adult, "documento", {}, { requisito: "ID", esito: "revocata" });
    assert.equal((await request(101, "approva", adult)).regole["APP-06"].esito, "bloccante");
    assert.equal((await request(101, "respingi", { ...adult, motivo: "SINT-MOTIVO" })).esito, "bloccata");
    await evidence(adult, "documento", { facsimile: "SINT-FILE", testo: "SINT-V1", finalizzato: true }, { requisito: "ID" });
  });
  await check("Errore di audit annulla decisione, valutazione e cambio di stato", async () => {
    const counts = () => admin`select
      (select count(*)::int from janus_catalogo.decisioni) as decisioni,
      (select count(*)::int from janus_catalogo.valutazioni) as valutazioni,
      (select count(*)::int from janus_catalogo.audit) as audit`;
    const before = await counts();
    await admin.unsafe(`CREATE FUNCTION janus_catalogo.m2_test_fail_audit() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.operazione='approva' THEN RAISE invalid_parameter_value; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER m2_test_fail_audit BEFORE INSERT ON janus_catalogo.audit
        FOR EACH ROW EXECUTE FUNCTION janus_catalogo.m2_test_fail_audit()`).simple();
    try {
      await request(101, "approva", adult, 422);
      assert.deepEqual(await counts(), before);
      assert.equal((await request(101, "stato", { id: adult.id })).stato, "verifica");
    } finally {
      await admin.unsafe(`DROP TRIGGER m2_test_fail_audit ON janus_catalogo.audit;
        DROP FUNCTION janus_catalogo.m2_test_fail_audit()`).simple();
    }
  });
  await check("Nuova versione del catalogo con profilo diverso, storico fissato sulla precedente", async () => {
    const nextProfile = await request(101, "profilo", { ...config.profile, documenti: "non_configurato" });
    const nextOffer = await request(101, "offerta", { ...config.offer, profilo_id: nextProfile.id });
    assert.equal(nextProfile.versione, 2);
    assert.equal(nextOffer.versione, 2);
    assert.ok((await request(101, "autorizza", authorization(nextOffer.id))).mancanze.includes("profilo_requisiti"));
    assert.equal((await request(101, "offertastato", { offerta_id: nextOffer.id })).pubblicata, false);
    assert.equal((await request(101, "offertastato", { offerta_id: offer.id })).pubblicata, true);
  });
  await check("Concorrenza reale su decisioni e protezione da duplicato", async () => {
    let mark, release;
    const locked = new Promise(resolve => { mark = resolve; });
    const commit = new Promise(resolve => { release = resolve; });
    const first = gateway.begin(async tx => {
      const [row] = await tx`select janus_catalogo.esegui(${id(101)}::uuid,${id(201)}::uuid,
        'approva',${tx.json(adult)}::jsonb) as result`;
      mark();
      await commit;
      return row.result;
    });
    let second;
    try {
      await Promise.race([locked, first]);
      second = request(101, "approva", adult, 409);
      second.catch(() => {});
      let blocked = false;
      for (let count = 0; count < 100 && !blocked; count++) {
        [{ blocked }] = await admin`select exists (select 1 from pg_stat_activity
          where application_name='janus_m1_http' and wait_event_type='Lock') as blocked`;
        if (!blocked) await new Promise(resolve => setTimeout(resolve, 15));
      }
      assert.ok(blocked, "La seconda richiesta deve attendere il lock");
      release();
      assert.equal((await first).stato, "approvata");
      await second;
    } finally {
      release();
      await first.catch(() => {});
      await second?.catch(() => {});
    }
    await request(101, "respingi", { ...adult, motivo: "SINT-MOTIVO" }, 409);
    const [rows] = await admin`select count(*)::int as n from janus_catalogo.decisioni where domanda_id=${adult.id}`;
    assert.equal(rows.n, 1);
  });
  await check("Minore: nuovo invio, prova dipendente invalidata, rappresentanza e documento condizionale", async () => {
    const key = await draft(offer.id, { minor: true });
    await preparePresentation(key, true);
    await request(102, "presenta", key);
    await review(key, offer.id, true);
    assert.equal((await request(101, "approva", key)).regole["APP-06"].esito, "da_completare");
    await request(102, "integra", { ...key, motivo: "SINT-DOCUMENTO" });
    const next = await m1(102, "congela", { id: key.id, versione: key.versione });
    const rev = { id: key.id, revisione: next.revisione, versione: next.versione };
    await request(102, "proponi", { ...rev, offerta_id: offer.id, classi: [1, 2], firma: "rappresentante", rappresentante: id(901) });
    await request(102, "evidenza", { ...key, tipo: "recapito" }, 409);
    assert.equal((await request(102, "presenta", rev)).regole["PRE-04"].esito, "da_completare");
    await preparePresentation(rev, true);
    assert.equal((await request(102, "presenta", rev)).stato, "presentata");
    await review(rev, offer.id, true);
    await evidence(rev, "documento", { facsimile: "SINT-MIN", testo: "SINT-V1", finalizzato: true }, { requisito: "MIN" });
    await evidence(rev, "rappresentanza", {}, { esito: "revocata" });
    assert.equal((await request(101, "approva", rev)).regole["APP-05"].esito, "bloccante");
    await evidence(rev, "rappresentanza", { soggetto_id: id(901), titolo: "SINT-TITOLO", potere_dichiarare: true },
      { valida_fino: day(2) + "T10:00:00Z" });
    const rejected = await request(101, "respingi", { ...rev, motivo: "SINT-MOTIVO" });
    assert.equal(rejected.stato, "respinta");
    assert.deepEqual((await admin`select motivo,revisione from janus_catalogo.decisioni where domanda_id=${key.id}`)[0],
      { motivo: "SINT-MOTIVO", revisione: 2 });
  });
  await check("Immutabilità, audit protetto e rollback di una scrittura parziale", async () => {
    for (const operation of ["update janus_catalogo.offerte set massimo=1",
      "delete from janus_catalogo.evidenze", "truncate janus_catalogo.audit",
      "update janus_catalogo.decisioni set motivo=null"]) {
      await assert.rejects(admin.unsafe(operation), { code: "55000" });
    }
    await assert.rejects(gateway`select * from janus_catalogo.audit`, { code: "42501" });
    await assert.rejects(gateway`select janus_catalogo.log_evento(${id(101)}::uuid,'abuso')`, { code: "42501" });
    await request(102, "auditm2", { id: adult.id }, 403);
    assert.ok((await request(101, "auditm2", { id: adult.id })).some(entry => entry.operazione === "approva"));
    await request(101, "offerta", { ...config.offer, codice: "SINT-ROLLBACK", classi: [1, 9] }, 422);
    assert.equal((await admin`select count(*)::int as n from janus_catalogo.offerte where codice='SINT-ROLLBACK'`)[0].n, 0);
    assert.deepEqual(await scenarioSnapshot(), snapshot);
  });
  await check("Orientamento: conversione idempotente e PRE-05 sulla fonte eleggibile", async () => {
    const body = { richiesta_id: id(301) };
    const from = await m1(102, "converti", body);
    assert.equal((await m1(102, "converti", body)).id, from.id);
    await m1(103, "converti", body, 404);
    const r = await m1(102, "congela", { id: from.id, versione: from.versione });
    const key = { id: from.id, revisione: r.revisione, versione: r.versione };
    await request(102, "proponi", { ...key, offerta_id: offer.id, classi: [1], firma: "propria" });
    const { regole } = await request(102, "presenta", key);
    assert.equal(regole["PRE-05"].esito, "superata");
    assert.equal(regole["PRE-01"].esito, "bloccante");
    assert.deepEqual(await scenarioSnapshot(), snapshot);
  });
  await check("Compatibilità del gruppo di tre e sostituzione atomica della versione pubblicata", async () => {
    const extraCalendar = { ...config.annuality, codice: "SINT-CAL-TERNE", servizio_dal: day(35),
      servizio_al: day(75), iscrizioni_dal: day(-1), iscrizioni_al: day(1), durante_servizio: false };
    const extraAnnuality = await request(101, "annualita", extraCalendar);
    const triple = { ...config.offer, ...Object.fromEntries(Object.entries(extraCalendar)
      .filter(([key]) => key.startsWith("servizio") || key.startsWith("iscrizioni"))),
      codice: "SINT-TERNE", annualita_id: extraAnnuality.id, classi: [1, 2, 3], massimo: 3,
      coppie_classi: [[1, 2], [1, 3], [2, 3]].map(([a, b]) => ({ a, b, ammessa: true, riferimento: "SINT-PAIR" })) };
    const first = await request(101, "offerta", triple);
    await request(101, "autorizza", authorization(first.id));
    await request(101, "pubblica", { offerta_id: first.id });
    const old = await draft(first.id, { classi: [1, 2, 3] });
    assert.equal((await request(102, "presenta", old)).regole["PRE-03"].esito, "non_configurata");
    const second = await request(101, "offerta", { ...triple,
      terne_classi: [{ a: 1, b: 2, c: 3, ammessa: true, riferimento: "SINT-TERNA" }] });
    await request(101, "autorizza", authorization(second.id));
    await request(101, "pubblica", { offerta_id: second.id });
    const fresh = await draft(second.id, { classi: [3, 1, 2] });
    await preparePresentation(fresh);
    assert.equal((await request(102, "presenta", fresh)).stato, "presentata");
    await request(101, "ritira", { offerta_id: second.id, riferimento: "SINT-RITIRO" });
    const oldPair = await draft(first.id, { classi: [1, 2] });
    assert.equal((await request(102, "presenta", oldPair)).regole["PRE-03"].esito, "non_configurata");
  });
  await check("Ritiro offerta blocca nuove presentazioni e preserva decisioni precedenti", async () => {
    const key = await draft(offer.id);
    await preparePresentation(key);
    await request(101, "ritira", { offerta_id: offer.id, riferimento: "SINT-RITIRO" });
    assert.equal((await request(102, "presenta", key)).regole["PRE-03"].esito, "bloccante");
    assert.equal((await request(101, "stato", { id: adult.id })).stato, "approvata");
  });
  await check("Rollback M2 disabilita i comandi, conserva storico e lascia M1 accessibile", async () => {
    await apply("rollback", "m2");
    await request(101, "stato", { id: adult.id }, 403);
    const [row] = await admin`select count(*)::int as n from janus_catalogo.decisioni`;
    assert.equal(row.n, 2);
    assert.equal((await m1(101, "dettaglio", { id: adult.id })).id, adult.id);
  });
  console.log("PASS totali: " + total);
} finally {
  await new Promise(resolve => server.close(resolve));
  await gateway.end({ timeout: 3 });
  await admin.end({ timeout: 3 });
}
