import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import postgres from "postgres";
import { createM1Server, openGateway } from "./server.mjs";
import { businessFixtures, adminId as A, officeId as S, recorderId as R, verifierId as V, synthId as id } from "../../tests/m3/fixture.mjs";

const load = path => readFile(new URL(path, import.meta.url), "utf8");
const sql = postgres({ host: "127.0.0.1", port: 55432, database: "janus_m0", username: "postgres",
  password: "", ssl: false, prepare: false, fetch_types: false, onnotice: () => {} });
const gateway = openGateway();
let server;
let count = 0;
async function check(label, fn) {
  try {
    await fn();
    count++;
    console.log("PASS " + label);
  } catch (error) {
    console.error("FAIL " + label);
    throw error;
  }
}
async function install(file, flag) {
  const connection = await sql.reserve();
  try {
    if (flag) await connection.unsafe("SET janus." + flag + "_local='on'");
    await connection.unsafe(await load("../../supabase/" + file)).simple();
  } finally {
    await connection`rollback`;
    await connection`reset all`;
    connection.release();
  }
}

const tokens = new Map();
let address;
async function http(domain, actor, action, body = {}, status = 200) {
  const headers = { "content-type": "application/json" };
  if (actor) headers.authorization = "Bearer " + tokens.get(actor);
  const result = await fetch(address + "/v1/" + domain + "/" + action, { method: "POST",
    headers, body: JSON.stringify(body) });
  const payload = await result.json();
  assert.equal(result.status, status, action + " · " + JSON.stringify(payload));
  assert.equal(result.headers.get("cache-control"), "no-store");
  return payload.dato ?? payload;
}
const m1 = (...args) => http("pratiche", ...args);
const m2 = (...args) => http("iscrizioni-m2", ...args);
const m3 = (...args) => http("iscrizioni-m3", ...args);
function snapshot() {
  return sql`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti_dati_personali t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.referenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.studenti_referenti t),
    (select jsonb_agg(to_jsonb(t) order by id) from public.richieste_contatto t)) as snapshot`;
}
let day, fixtures, baseState;
const offers = [];
async function approved(offerta_id, edit = false) {
  const practice = await m1(S, "crea", { dati: { nome: "SINT", cognome: "SINT-M3", comune_residenza: "Sintetico",
    provincia_residenza: "RM", email: "m3@example.test", data_nascita: "1990-01-01" } });
  const rev = await m1(S, "congela", { id: practice.id, versione: practice.versione });
  const key = { id: practice.id, versione: rev.versione, revisione: rev.revisione };
  const evidence = (tipo, dettagli) => m2(S, "evidenza", { ...key, tipo, dettagli, esito: "confermata", fonte: "SINT-FONTE" });
  await m2(S, "proponi", { ...key, offerta_id, classi: edit ? [1, 2] : [1], firma: "propria" });
  await evidence("recapito", { soggetto: "proprio" });
  assert.equal((await m2(S, "presenta", key)).stato, "presentata");
  await m2(S, "avviaverifica", key);
  await evidence("segreteria", { verifica_completa: true });
  await evidence("identita", { identificatore: "SINT-IDENTITA", conflitti: false });
  if (!edit) assert.equal((await m2(A, "approva", key)).stato, "approvata");
  return { domanda: key.id, revisione: key.revisione, key };
}
const econKey = ({ domanda, revisione }, condizione) => ({ domanda, revisione, ...(condizione ? { condizione } : {}) });
async function assign(application, actor = R, assigned = true) {
  await m3(A, "incarica", { ...econKey(application), utente: id(actor), assegnato: assigned });
}
const rules = async (app, actor = S) => (await m3(actor, "riscontro", econKey(app))).regole;
const register = (app, c, name, amount, allocations, status, extras) => m3(R, extras?.op ?? "incasso", {
  ...econKey(app, c), importo: amount, riferimento: "SINT-" + name, mezzo: "bonifico",
  allocazioni: allocations.map(([rata, importo]) => ({ rata, importo })),
  ...(extras ? { originale: extras.original, motivo: "SINT-CORREZIONE" } : {}),
}, status);
const verify = (app, c, movimento, actor = V, status, esito = "verificato") =>
  m3(actor, "verifica", { ...econKey(app, c), movimento, esito, fonte: "SINT-VERIFICA" }, status);
const sign = (app, c, extra = {}, status) => m3(V, "evidenza", { ...econKey(app, c), tipo: "contratto",
  esito: "verificata", versione_testo: "SINT-CONTRATTO-V1", fonte: "SINT-FIRME", firmatari_verificati: true,
  ...extra }, status);
let main, mainCondition, noPolicy, deferApp, deferCondition, original;
try {
  const [db] = await sql`select host(inet_server_addr()) as host, current_database() as db,
    current_setting('server_version_num')::int as version, to_regclass('public.studenti') is not null as m0,
    to_regnamespace('janus_iscrizioni') is null as clean`;
  assert.ok(db.host === "127.0.0.1" && db.db === "janus_m0" && Math.trunc(db.version / 10000) === 17 && db.m0 && db.clean);
  await sql.unsafe(await load("../../tests/m1/fixtures.sql")).simple();
  await sql.begin(async tx => {
    await tx`insert into auth.users(id) values(${id(V)}::uuid)`;
    await tx`insert into janus_privato.profili_aziendali(utente_id,ruolo,attivo) values(${id(V)}::uuid,'Amministrazione',true)`;
    await tx`insert into auth.sessions(id,user_id) values(${id(V+100)}::uuid,${id(V)}::uuid)`;
  });
  await install("m1-local/001_pratiche.sql", "m1");
  await install("m2-local/002_catalogo_validazioni.sql", "m2");
  baseState = await snapshot();
  await check("M0 → M1 → M2 → M3, guardia locale e assenza di righe economiche iniziali", async () => {
    await assert.rejects(install("m3-local/003_economia.sql"), { code: "P0001" });
    await install("m3-local/003_economia.sql", "m3");
    assert.equal((await sql`select count(*)::int as n from janus_economia.tariffe`)[0].n, 0);
  });
  const keyPair = await generateKeyPair("ES256");
  const jwks = { keys: [{ ...(await exportJWK(keyPair.publicKey)), kid: "sintetico-m3", alg: "ES256" }] };
  for (const actor of [A,S,103,104,105,106,R,108,V]) tokens.set(actor, await new SignJWT({
    session_id: id(actor+100), role: "authenticated",
  }).setProtectedHeader({ alg: "ES256", kid: "sintetico-m3" }).setIssuer("http://127.0.0.1:54321/auth/v1")
    .setAudience("authenticated").setSubject(id(actor)).setIssuedAt().setExpirationTime("10m").sign(keyPair.privateKey));
  server = createM1Server({ db: gateway, jwks, m2: true, m3: true, onError: code => console.error(code) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  address = "http://127.0.0.1:" + server.address().port;
  const [clock] = await sql`select ((statement_timestamp() at time zone 'Europe/Rome')::date)::text as day`;
  day = delta => {
    const date = new Date(clock.day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate()+delta);
    return date.toISOString().slice(0,10);
  };
  fixtures = businessFixtures(day);
  const profile = await m2(A, "profilo", { ...fixtures.catalog.profile, dichiarazione: "non_richiesto", documenti: "non_richiesto",
    didattica: "non_richiesto", requisiti: [] });
  for (const { offset, ...variant } of fixtures.offers) {
    const dates = { servizio_dal: day(offset), servizio_al: day(offset+20),
      iscrizioni_dal: day(-5), iscrizioni_al: day(3) };
    const annuality = await m2(A, "annualita", { ...dates, codice: "SINT-ANNO-" + offset, durante_servizio: false,
      riferimento: "SINT-CALENDARIO" });
    const offer = await m2(A, "offerta", { ...fixtures.catalog.offer, ...dates, articolazione: null, ...variant,
      profilo_id: profile.id, annualita_id: annuality.id });
    await m2(A, "autorizza", { offerta_id: offer.id, riferimento: "SINT-AUT" });
    await m2(A, "pubblica", { offerta_id: offer.id });
    offers.push(offer.id);
  }
  const tariff = (gold, base, dal = -5, al = null, actor = A, status) =>
    m3(actor, "tariffa", { gold, base, dal: day(dal), ...(al === null ? {} : { al: day(al) }), riferimento: "SINT-LISTINO" }, status);

  await check("Login, capacità e RLS. Tariffe Gold con versioni, pubblicazione e finestre esclusive", async () => {
    for (const actor of [S,R,V,104,105,106,108]) await tariff("gold_digital", 100001, -5, null, actor, 403);
    await tariff("gold_digital", 100001, -5, null, null, 401);
    await tariff("gold_digital", -1, -5, null, A, 422);
    await tariff("gold_digital", "5.5", -5, null, A, 422);
    const one = await tariff("gold_digital", 100001);
    await m3(A, "pubblicatariffa", { id: one.id });
    const two = await tariff("gold_digital", 125000, 2);
    await m3(A, "pubblicatariffa", { id: two.id }, 409);
    await m3(A, "cessatariffa", { id: one.id, dal: day(0), riferimento: "SINT-STOP" }, 422);
    await m3(A, "cessatariffa", { id: one.id, dal: day(2), riferimento: "SINT-STOP" });
    await m3(A, "pubblicatariffa", { id: two.id });
    const versions = await m3(A, "tariffario", { gold: "gold_digital" });
    assert.deepEqual(versions.map(x => [x.versione,x.base]), [[2,125000],[1,100001]]);
    for (const [gold, cents] of [["gold_experience",80000],["gold_academy_live",90000]]) {
      const t = await tariff(gold, cents);
      await m3(A, "pubblicatariffa", { id: t.id });
    }
    await assert.rejects(gateway`select * from janus_economia.tariffe`, { code: "42501" });
    const [grants] = await sql`select bool_or(has_schema_privilege(r,'janus_economia','USAGE') or
      has_function_privilege(r,'janus_economia.esegui(uuid,uuid,text,jsonb)','EXECUTE')) as accesso
      from unnest(array['anon','authenticated','service_role']) r`;
    assert.equal(grants.accesso, false);
  });
  await check("Condizioni per revisione, minimo versionato e tariffe indipendenti da indirizzo, anno e classi", async () => {
    const policy = { gold: "gold_digital", dal: day(-1), al: day(3), contratto: "richiesto", anticipo: "soglia",
      minimo: 30000, riferimento: "SINT-POLITICA" };
    await m3(A, "politica", policy);
    await m3(A, "politica", policy, 409);
    await m3(A, "politica", { ...policy, gold: "gold_academy_live", anticipo: "dilazione", minimo: null });
    main = await approved(offers[0]);
    const second = await approved(offers[1], true);
    const keys = [main,second].map(app => econKey(app));
    await m3(R, "prepara", { ...keys[0], ...fixtures.plan(100001) }, 404);
    await assign(main);
    await assign(main,V);
    await assign(second);
    await m3(A, "prepara", { ...keys[0], ...fixtures.plan(100001) }, 403);
    for (const key of keys) await m3(R, "prepara", { ...key, ...fixtures.plan(100001) });
    const data = await Promise.all(keys.map(key => m3(A, "storico", key)));
    assert.equal(data[0][0].base, 100001);
    assert.equal(data[0][0].tariffa_id, data[1][0].tariffa_id);
    await m3(R, "conferma", { ...keys[1], condizione: data[1][0].id }, 409);
    await m2(S,"integra",{...second.key,motivo:"SINT-INTEGRA"});
    const next = await m1(S,"congela",{id:second.key.id,versione:second.key.versione});
    await m2(S,"proponi",{id:second.key.id,versione:next.versione,revisione:next.revisione,
      offerta_id:offers[1],classi:[1],firma:"propria"});
    await m3(R, "prepara", { ...keys[1], revisione: next.revisione, ...fixtures.plan(100001) }, 404);
    assert.equal((await m3(A,"storico",keys[1]))[0].id,data[1][0].id);
    await assign(second,R,false);
    await m3(R,"storico",keys[1],404);
    await m3(103,"riscontro",keys[0],404);
    await m3(106,"storico",keys[0],403);
    await m3(S,"storico",keys[0],403);
  });
  await check("Sconto fisso e percentuale esatto, autorizzazione esplicita e rifiuto dei piani incoerenti", async () => {
    const key = econKey(main);
    const fixed = { sconto_tipo:"fisso",sconto_valore:1000,motivo_sconto:"SINT-MOTIVO" };
    await m3(R,"prepara",{...key,...fixed,...fixtures.plan(99001)});
    for (const invalid of [
      { ...fixed,sconto_valore:-1 }, { ...fixed,sconto_valore:100002 },
      { ...fixed,motivo_sconto:null }, { ...fixed,sconto_tipo:"percentuale",sconto_valore:10001 },
    ]) await m3(R,"prepara",{...key,...invalid,...fixtures.plan(99001)},422);
    await m3(R,"prepara",{...key,...fixed,...fixtures.plan(99002, true)},422);
    const p = await m3(R,"prepara",{...key,sconto_tipo:"percentuale",sconto_valore:3333,motivo_sconto:"SINT-PCT",
      ...fixtures.plan(66671,true)});
    mainCondition = p.id;
    const historic = await m3(A,"storico",key);
    assert.deepEqual(historic.slice(0,2).map(x => [x.sconto,x.totale]),[[33330,66671],[1000,99001]]);
    await m3(R,"conferma",econKey(main,mainCondition),422);
    await m3(R,"autorizzasconto",{...econKey(main,mainCondition),riferimento:"SINT-APPROVA"},403);
    await m3(A,"autorizzasconto",{...econKey(main,mainCondition),riferimento:"SINT-APPROVA"});
    await m3(R,"conferma",econKey(main,mainCondition));
    await m3(R,"prepara",{...key,...fixtures.plan(100001)},409);
    const third = await tariff("gold_digital",144444,8);
    const tariffHistory = await m3(A,"tariffario",{gold:"gold_digital"});
    await m3(A,"cessatariffa",{id:tariffHistory.find(x=>x.versione===2).id,dal:day(8),riferimento:"SINT-RINNOVO"});
    await m3(A,"pubblicatariffa",{id:third.id});
    const [snapshot] = await m3(A,"storico",key);
    assert.equal(snapshot.tariffa_id,historic[0].tariffa_id);
    assert.equal(snapshot.base,100001);
    assert.equal(snapshot.totale,66671);
    assert.ok((await m3(A,"auditconfig")).some(x=>x.oggetto===third.id));
  });
  await check("Incasso parziale, doppia verifica, residui esatti e ritardo senza azioni didattiche", async () => {
    const first = await register(main,mainCondition,"PARZIALE",12345,[[1,12345]]);
    original = first.id;
    const before = await m3(V,"storicoeffettivo",econKey(main));
    assert.equal(before.rate[0].verificato,0);
    assert.equal(before.rate[0].riservato,12345);
    await verify(main,mainCondition,first.id,R,403);
    await verify(main,mainCondition,first.id);
    await verify(main,mainCondition,first.id,V,409);
    await register(main,mainCondition,"PARZIALE",1,[[2,1]],409);
    const data = await m3(R,"storicoeffettivo",econKey(main));
    assert.equal(data.rate[0].residuo,7655);
    assert.equal(data.rate[1].stato,"scaduta");
    assert.equal(data.rate[1].sollecito,"da_valutare");
    await m3(R,"sollecito",{...econKey(main,mainCondition),rata:2,stato:"in_gestione",riferimento:"SINT-NOTA"});
    assert.equal((await m3(R,"storicoeffettivo",econKey(main))).rate[1].sollecito,"in_gestione");
    assert.equal((await m2(A,"stato",{id:main.domanda})).stato,"approvata");
    assert.deepEqual(await snapshot(),baseState);
  });
  let secondReceipt;
  await check("Due allocazioni concorrenti sulla stessa rata: il lock impedisce il superamento", async () => {
    let mark, release;
    const ready = new Promise(resolve => { mark=resolve; });
    const commit = new Promise(resolve => { release=resolve; });
    const first = gateway.begin(async tx => {
      const input = { ...econKey(main,mainCondition), importo:40000, riferimento:"SINT-CONCORRENTE-A",
        mezzo:"bonifico",allocazioni:[{rata:2,importo:40000}] };
      const [row] = await tx`select janus_economia.esegui(${id(R)}::uuid,${id(R+100)}::uuid,
        'incasso',${tx.json(input)}::jsonb) as result`;
      mark();
      await commit;
      return row.result;
    });
    let other;
    try {
      await Promise.race([ready,first]);
      other = register(main,mainCondition,"CONCORRENTE-B",10000,[[2,10000]],409);
      other.catch(() => {});
      let blocked = false;
      for (let attempt=0;attempt<100 && !blocked;attempt++) {
        [{blocked}] = await sql`select exists (select 1 from pg_stat_activity
          where application_name='janus_m1_http' and wait_event_type='Lock') as blocked`;
        if (!blocked) await sleep(15);
      }
      assert.ok(blocked);
      release();
      secondReceipt = (await first).id;
      await other;
    } finally {
      release();
      await first.catch(() => {});
      await other?.catch(() => {});
    }
    assert.equal((await rules(main))["ATT-04"].esito,"da_completare");
    await verify(main,mainCondition,secondReceipt);
    assert.equal((await rules(main))["ATT-04"].esito,"superata");
  });
  await check("Contratto riferito alla versione esatta, revoca e proiezione Segreteria", async () => {
    assert.equal((await rules(main))["ATT-03"].esito,"da_completare");
    await sign(main,mainCondition,{versione_testo:"SINT-VERSIONE-ERRATA"},422);
    await sign(main,mainCondition);
    assert.equal((await rules(main))["ATT-03"].esito,"superata");
    await sign(main,mainCondition,{esito:"revocata",firmatari_verificati:false});
    assert.equal((await rules(main))["ATT-03"].esito,"bloccante");
    await sign(main,mainCondition);
    const dto = await m3(S,"riscontro",econKey(main));
    assert.deepEqual(Object.keys(dto).sort(),["regole","revisione","ritardo","stato"]);
  });
  await check("Storno parziale, rettifica tracciata, collegamenti e ricalcolo della soglia", async () => {
    await register(main,mainCondition,"STORNO-ERRATO",30000,[[2,30000]],409,{op:"storno",original});
    const reversal = await register(main,mainCondition,"STORNO",30000,[[2,30000]],200,{op:"storno",original:secondReceipt});
    await register(main,mainCondition,"STORNO-ECCESSO",10001,[[2,10001]],409,{op:"storno",original:secondReceipt});
    assert.equal((await rules(main))["ATT-04"].esito,"superata");
    await verify(main,mainCondition,reversal.id);
    assert.equal((await rules(main))["ATT-04"].esito,"da_completare");
    const correction = await register(main,mainCondition,"RETTIFICA",13000,[[1,7655],[2,5345]],200,
      {op:"rettifica",original:reversal.id});
    await verify(main,mainCondition,correction.id);
    const detail = await m3(A,"storicoeffettivo",econKey(main));
    assert.equal(detail.rate[0].residuo,0);
    assert.equal(detail.rate[1].residuo,31326);
    assert.equal((await rules(main))["ATT-04"].esito,"superata");
    assert.equal(detail.movimenti.find(x=>x.id===correction.id).originale,reversal.id);
    const pending = await register(main,mainCondition,"INCASSO-RESPINTO",1,[[2,1]]);
    await verify(main,mainCondition,pending.id,V,200,"respinto");
    assert.equal((await m3(A,"storicoeffettivo",econKey(main))).rate[1].riservato,0);
  });
  await check("Pagamento unico completo e requisito bloccante senza politica, anche a saldo zero", async () => {
    noPolicy = await approved(offers[2]);
    await assign(noPolicy); await assign(noPolicy,V);
    const {id:c} = await m3(R,"prepara",{...econKey(noPolicy),...fixtures.plan(80000)});
    await m3(R,"conferma",econKey(noPolicy,c));
    await verify(noPolicy,c,(await register(noPolicy,c,"SALDO-UNICO",80000,[[1,80000]])).id);
    const detail = await m3(A,"storicoeffettivo",econKey(noPolicy));
    assert.equal(detail.rate[0].residuo,0);
    assert.equal(detail.rate[0].stato,"saldata");
    const outcomes = Object.values(await rules(noPolicy));
    assert.ok(outcomes.every(r => r.esito==="non_configurata" && r.bloccante));
  });
  await check("Dilazione sintetica corrente, scadenza e revoca, senza registrare incassi", async () => {
    deferApp = await approved(offers[3]);
    await assign(deferApp); await assign(deferApp,V);
    deferCondition = (await m3(R,"prepara",{...econKey(deferApp),...fixtures.plan(90000)})).id;
    await m3(R,"conferma",econKey(deferApp,deferCondition));
    const deferral = (date, extra = {}) => sign(deferApp,deferCondition,{tipo:"dilazione",versione_testo:"SINT-DILAZ",
      valida_fino:day(date),...extra});
    assert.equal((await rules(deferApp))["ATT-05"].esito,"da_completare");
    await deferral(-1);
    assert.equal((await rules(deferApp))["ATT-05"].esito,"bloccante");
    await deferral(5);
    const outcome = await rules(deferApp);
    assert.equal(outcome["ATT-05"].esito,"superata");
    assert.equal(outcome["ATT-04"].esito,"non_applicabile");
    assert.equal((await m3(V,"storicoeffettivo",econKey(deferApp))).movimenti.length,0);
    await deferral(5,{esito:"revocata",firmatari_verificati:false});
    assert.equal((await rules(deferApp))["ATT-05"].esito,"bloccante");
    await sign(deferApp,mainCondition,{tipo:"dilazione",versione_testo:"SINT-DILAZ",valida_fino:day(5)},409);
    await assign(deferApp,V,false);
    await m3(V,"storicoeffettivo",econKey(deferApp),404);
  });
  await check("Rollback atomico di importo errato e audit; storico e anagrafica protetti", async () => {
    const n = () => sql`select count(*)::int as n from janus_economia.movimenti`;
    const before = await n();
    await register(main,mainCondition,"SOMMA-ERRATA",100,[[2,50]],422);
    await sql.unsafe(`CREATE FUNCTION janus_economia.m3_test_fail_audit() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.operazione='incasso' THEN RAISE invalid_parameter_value; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER m3_test_fail_audit BEFORE INSERT ON janus_economia.audit
      FOR EACH ROW EXECUTE FUNCTION janus_economia.m3_test_fail_audit()`).simple();
    try { await register(main,mainCondition,"AUDIT-ERRORE",100,[[2,100]],422); }
    finally {
      await sql.unsafe(`DROP TRIGGER m3_test_fail_audit ON janus_economia.audit;
        DROP FUNCTION janus_economia.m3_test_fail_audit()`).simple();
    }
    assert.deepEqual(await n(),before);
    for (const statement of ["update janus_economia.condizioni set totale=0",
      "delete from janus_economia.movimenti","truncate janus_economia.audit"]) {
      await assert.rejects(sql.unsafe(statement),{code:"55000"});
    }
    await assert.rejects(gateway`select * from janus_economia.audit`,{code:"42501"});
    await m3(R,"audit",econKey(main),403);
    assert.ok((await m3(A,"audit",econKey(main))).some(x=>x.operazione==="rettifica"));
    assert.deepEqual(await snapshot(),baseState);
  });
  await check("Disattivazione M3 conserva il registro e mantiene M1/M2 accessibili", async () => {
    await install("m3-local/disabilita.sql","m3");
    await m3(S,"riscontro",econKey(main),403);
    assert.equal((await sql`select count(*)::int as n from janus_economia.conferme`)[0].n,3);
    assert.equal((await m1(A,"dettaglio",{id:main.domanda})).id,main.domanda);
    assert.equal((await m2(A,"stato",{id:main.domanda})).stato,"approvata");
  });
  console.log("PASS totali: " + count);
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await gateway.end({timeout:3});
  await sql.end({timeout:3});
}
