import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import postgres from "postgres";
import { createM1Server, openGateway } from "./server.mjs";
import { setup, person, identifier, rep, synthId as id, A,S,S2,D,R,V } from "../../tests/m4/fixture.mjs";

const load = path => readFile(new URL(path, import.meta.url), "utf8");
const sql = postgres({ host:"127.0.0.1", port:55432, database:"janus_m0", username:"postgres",
  password:"", ssl:false, prepare:false, fetch_types:false, onnotice:()=>{} });
let gateway, server, addr;
const tokens = new Map();
const errors = [];
let total=0;
async function check(label, test) {
  try { await test(); total++; console.log("PASS "+label); }
  catch (error) { console.error("FAIL "+label); throw error; }
}
async function migrate(file, flag) {
  const connection=await sql.reserve();
  try {
    if (flag) await connection.unsafe("SET janus."+flag+"_local='on'");
    await connection.unsafe(await load("../../supabase/"+file)).simple();
  } finally {
    await connection`rollback`;
    await connection`reset all`;
    connection.release();
  }
}
async function http(domain, actor, action, body={}, status=200) {
  const headers={"content-type":"application/json"};
  if (actor) headers.authorization="Bearer "+tokens.get(actor);
  const result=await fetch(addr+"/v1/"+domain+"/"+action,{method:"POST",headers,body:JSON.stringify(body)});
  const dto=await result.json();
  assert.equal(result.status,status,action+" "+JSON.stringify(dto)+" "+errors.at(-1));
  return dto.dato??dto;
}
const m1=(...args)=>http("pratiche",...args);
const m2=(...args)=>http("iscrizioni-m2",...args);
const m3=(...args)=>http("iscrizioni-m3",...args);
const m4=(...args)=>http("iscrizioni-m4",...args);
async function start(jwks) {
  gateway=openGateway();
  server=createM1Server({jwks,db:gateway,m2:true,m3:true,m4:true,onError:code=>errors.push(code)});
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  addr="http://127.0.0.1:"+server.address().port;
}
async function stop() {
  if (server) await new Promise(resolve=>server.close(resolve));
  if (gateway) await gateway.end({timeout:3});
  server=undefined;
  gateway=undefined;
}
async function counts() {
  const [row]=await sql`SELECT jsonb_build_object(
    'studenti',(select count(*) from public.studenti),'dati',(select count(*) from public.studenti_dati_personali),
    'referenti',(select count(*) from public.referenti),'legami',(select count(*) from public.studenti_referenti),
    'auth',(select count(*) from auth.users),'iscrizioni',(select count(*) from janus_attivazione.iscrizioni),
    'classi',(select count(*) from janus_attivazione.classi),'esiti',(select count(*) from janus_attivazione.esiti),
    'audit',(select count(*) from janus_attivazione.audit)) as snapshot`;
  return row.snapshot;
}
const offers = new Map();
let day;
async function publishCatalog() {
  const fixtures=setup(day);
  const profile=await m2(A,"profilo",fixtures.profile);
  for (const {key,from,to,config} of fixtures.offers) {
    const dates={servizio_dal:day(from),servizio_al:day(to),iscrizioni_dal:day(-5),iscrizioni_al:day(3)};
    const yy=await m2(A,"annualita",{...dates,codice:"SINT-ANNO-"+key,durante_servizio:false,riferimento:"SINT-DATE"});
    const offer=await m2(A,"offerta",{...config,profilo_id:profile.id,annualita_id:yy.id});
    offers.set(key,{id:offer.id,from,to,gold:config.gold});
  }
  const created=[...offers.values()];
  for (const [i,a] of created.entries()) for (const b of created.slice(i+1)) {
    if (b.from>a.to) continue;
    await m2(A,"compatibilita",{a:a.id,b:b.id,dal:day(b.from),al:day(Math.min(a.to,b.to)),
      esito:b===offers.get("TRE")?"incompatibili":"compatibili",riferimento:"SINT-COPERTURA"});
  }
  for (const [name,offer] of offers) {
    await m2(A,"autorizza",{offerta_id:offer.id,riferimento:"SINT-AUTORIZZA"});
    await m2(A,"pubblica",{offerta_id:offer.id});
    if (name!=="DOPO") await m4(A,"configuraprerequisito",{offerta:offer.id,richiesto:name==="UNO",fonte:"SINT-PREREQUISITO"});
  }
  for (const gold of new Set(created.map(offer=>offer.gold))) {
    const tariff=await m3(A,"tariffa",{gold,base:50000,dal:day(-5),riferimento:"SINT-TARIFFA"});
    await m3(A,"pubblicatariffa",{id:tariff.id});
    if (gold==="gold_experience") continue;
    const dilazione=gold==="gold_academy_live";
    await m3(A,"politica",{gold,dal:day(-5),al:day(15),contratto:"richiesto",anticipo:dilazione?"dilazione":"soglia",
      ...(dilazione?{}:{minimo:20000}),riferimento:"SINT-POLITICA"});
  }
}
const baseKey=app=>({domanda:app.domanda,revisione:app.revisione});
const attKey=(app,key=app.chiave)=>({...baseKey(app),decisione:app.decisione,chiave:key});
const econKey=app=>({...baseKey(app),condizione:app.condizione});
let sequence=0;
async function approved(n, {offer="UNO",classe=1,minor=false,actor=S,identity=n}={}) {
  const one=await m1(actor,"crea",{dati:{nome:"SINT-BOZZA"}});
  const draft=await m1(actor,"salva",{id:one.id,versione:one.versione,dati:person(n,minor)});
  const rev=await m1(actor,"congela",{id:one.id,versione:draft.versione});
  const key={id:one.id,revisione:rev.revisione,versione:rev.versione};
  await m2(actor,"proponi",{...key,offerta_id:offers.get(offer).id,classi:[classe],firma:minor?"rappresentante":"propria",
    ...(minor?{rappresentante:id(901)}:{})});
  const eve=(tipo,dettagli,extra={})=>m2(actor,"evidenza",{...key,tipo,dettagli,esito:"confermata",fonte:"SINT-PROVA",...extra});
  await eve("recapito",minor?{soggetto:"rappresentante",soggetto_id:id(901)}:{soggetto:"proprio"});
  await eve("dichiarazione",{testo:"SINT-V1",informativa:"SINT-INFORMATIVA",firmatario:minor?"rappresentante":"propria",
    ...(minor?{soggetto_id:id(901)}:{})},{requisito:"DIC"});
  assert.equal((await m2(actor,"presenta",key)).stato,"presentata");
  await m2(actor,"avviaverifica",key);
  if (offer==="UNO") await m2(A,"assegnadidattica",{...key,utente_id:id(D)});
  await eve("segreteria",{verifica_completa:true});
  await eve("identita",{identificatore:typeof identity==="string"?identity:identifier(identity),conflitti:false});
  const document=async requisito => (await eve("documento",{facsimile:"SINT-FACSIMILE",testo:"SINT-V1",finalizzato:true},{requisito})).evidenza_id;
  const proof=await document("ID");
  if (minor) {
    await document("MIN");
    await eve("rappresentanza",{soggetto_id:id(901),titolo:"SINT-TITOLO",potere_dichiarare:true},
      {valida_fino:day(5)+"T00:00:00Z"});
  }
  assert.equal((await m2(A,"approva",key)).stato,"approvata");
  const app={domanda:key.id,revisione:key.revisione,key,offer,minor,actor,proof,chiave:randomUUID()};
  app.decisione=(await m4(A,"decisione",baseKey(app))).decisione;
  return app;
}
async function reconcile(app, {esito="nuovo",atteso,source="SINT-RICONCILIAZIONE"}={}) {
  await m4(A,"riconcilia",{...baseKey(app),esito,fonte:source,...(atteso?{atteso}:{}),
    ...(app.minor && ["nuovo","esistente"].includes(esito)?rep:{})});
}
async function receipt(app, verify=true) {
  const mov=await m3(R,"incasso",{...econKey(app),importo:20000,riferimento:"SINT-INCASSO-"+ ++sequence,
    mezzo:"bonifico",allocazioni:[{rata:1,importo:20000}]});
  if (verify) await m3(V,"verifica",{...econKey(app),movimento:mov.id,esito:"verificato",fonte:"SINT-VERIFICA"});
  return mov.id;
}
const contract=(app,extra={})=>m3(V,"evidenza",{...econKey(app),tipo:"contratto",versione_testo:"SINT-CONTRATTO",
  esito:"verificata",firmatari_verificati:true,fonte:"SINT-FIRME",...extra});
const didactic=(app,k="verificato",status)=>m4(D,"riscontrodidattico",{...baseKey(app),esito:k,
  valida_fino:day(4)+"T00:00:00Z",fonte:"SINT-DIDATTICA"},status);
async function ready(app, {identity={},payment=true,signed=true,did=true,deferral=false}={}) {
  for (const actor of [R,V]) await m3(A,"incarica",{...baseKey(app),utente:id(actor),assegnato:true});
  app.condizione=(await m3(R,"prepara",{...baseKey(app),piano:"unica",mezzo:"bonifico",contratto:"SINT-CONTRATTO",
    rate:[{numero:1,importo:50000,scadenza:day(12)}]})).id;
  await m3(R,"conferma",econKey(app));
  if (signed && app.offer!=="SENZA") await contract(app);
  if (payment && app.offer!=="DILAZIONE") app.incasso=await receipt(app,payment!=="pendente");
  if (deferral) await contract(app,{tipo:"dilazione",versione_testo:"SINT-DILAZIONE",valida_fino:day(5)});
  if (identity!==false) await reconcile(app,identity);
  if (did && app.offer==="UNO") await didactic(app);
  return app;
}
async function blocked(app, rule, payload=attKey(app)) {
  const snapshot=await counts();
  const result=await m4(app.actor,"attiva",payload);
  assert.equal(result.esito,"bloccata");
  assert.equal(Object.keys(result.regole).length,8);
  assert.equal(result.regole[rule].bloccante,true);
  assert.deepEqual(await counts(),snapshot);
  return result;
}
async function concurrent(first, other, connection=gateway) {
  let mark, release, pending;
  const ready=new Promise(resolve=>{mark=resolve;});
  const commit=new Promise(resolve=>{release=resolve;});
  const running=connection.begin(async tx=>{
    const result=await first(tx);
    mark();
    await commit;
    return result;
  });
  try {
    await Promise.race([ready,running]);
    pending=other();
    pending.catch(()=>{});
    let waiting=false;
    for (let i=0;i<100 && !waiting;i++) {
      [{waiting}]=await sql`select exists(select 1 from pg_stat_activity
        where application_name='janus_m1_http' and wait_event_type='Lock') as waiting`;
      if (!waiting) await sleep(15);
    }
    assert.ok(waiting,"La seconda transazione deve attendere un lock");
    release();
    return [await running,await pending];
  } finally { release(); await running.catch(()=>{}); await pending?.catch(()=>{}); }
}
const dbAttiva=async(tx,app)=>(await tx`select janus_attivazione.esegui(${id(app.actor)}::uuid,
  ${id(app.actor+100)}::uuid,'attiva',${tx.json(attKey(app))}::jsonb) as res`)[0].res;
let jwks, firstApp, firstResult, fixedBaseline;
async function gatewayCommand(tx, schema, actor, op, input) {
  if (schema==="m4") return (await tx`select janus_attivazione.esegui(${id(actor)}::uuid,
    ${id(actor+100)}::uuid,${op},${tx.json(input)}::jsonb) as res`)[0].res;
  return (await tx`select janus_economia.esegui(${id(actor)}::uuid,
    ${id(actor+100)}::uuid,${op},${tx.json(input)}::jsonb) as res`)[0].res;
}
async function fixtureIntegrity() {
  return (await sql`select jsonb_build_object(
    'auth',(select jsonb_agg(to_jsonb(x) order by id) from auth.users x),
    'studenti',(select jsonb_agg(to_jsonb(x) order by id) from public.studenti x where codice not like 'SINT-%'),
    'dati',(select jsonb_agg(to_jsonb(x) order by x.id) from public.studenti_dati_personali x
      join public.studenti s on s.id=x.studente_id where s.codice not like 'SINT-%'),
    'referenti',(select jsonb_agg(to_jsonb(x) order by id) from public.referenti x
      where codice_fiscale is null or codice_fiscale not like 'SINT%'),
    'legami',(select jsonb_agg(to_jsonb(x) order by x.id) from public.studenti_referenti x
      join public.studenti s on s.id=x.studente_id where s.codice not like 'SINT-%'),
    'orientamento',(select jsonb_agg(to_jsonb(x) order by id) from public.richieste_contatto x)
  ) as baseline`)[0].baseline;
}
try {
  const [db]=await sql`select host(inet_server_addr()) ip,current_database() db,current_setting('server_version_num')::int version,
    to_regclass('public.studenti') is not null m0,to_regnamespace('janus_iscrizioni') is null clean`;
  assert.ok(db.ip==="127.0.0.1"&&db.db==="janus_m0"&&Math.trunc(db.version/10000)===17&&db.m0&&db.clean);
  await sql.unsafe(await load("../../tests/m1/fixtures.sql")).simple();
  await sql.begin(async tx=>{
    await tx`insert into auth.users(id) values(${id(V)}::uuid)`;
    await tx`insert into janus_privato.profili_aziendali(utente_id,ruolo,attivo) values(${id(V)}::uuid,'Amministrazione',true)`;
    await tx`insert into auth.sessions(id,user_id) values(${id(V+100)}::uuid,${id(V)}::uuid)`;
  });
  await migrate("m1-local/001_pratiche.sql","m1");
  await migrate("m2-local/002_catalogo_validazioni.sql","m2");
  await migrate("m3-local/003_economia.sql","m3");
  await check("Ricostruzione M0–M3 e guardia esplicita SQL M4",async()=>{
    await assert.rejects(migrate("m4-local/004_attivazione.sql"), {code:"P0001"});
    await migrate("m4-local/004_attivazione.sql","m4");
    assert.equal((await counts()).iscrizioni,0);
  });
  const historicStudent=await sql.begin(async tx=>{
    const d=person(99);
    const [row]=await tx`insert into public.studenti(codice,nome,cognome) values('M0-SINT-099',${d.nome},${d.cognome}) returning id`;
    await tx`insert into public.studenti_dati_personali(studente_id,data_nascita,codice_fiscale,comune)
      values(${row.id},${d.data_nascita},${identifier(99).replace("-","")},'M0-SINT-COMUNE-VERIFICATO')`;
    return row.id;
  });
  fixedBaseline=await fixtureIntegrity();
  const pair=await generateKeyPair("ES256");
  jwks={keys:[{...(await exportJWK(pair.publicKey)),kid:"sintetico-m4",alg:"ES256"}]};
  for (const actor of [A,S,S2,105,D,R,V]) {
    tokens.set(actor,await new SignJWT({role:"authenticated",session_id:id(actor+100)})
      .setProtectedHeader({alg:"ES256",kid:"sintetico-m4"}).setIssuer("http://127.0.0.1:54321/auth/v1")
      .setAudience("authenticated").setSubject(id(actor)).setIssuedAt().setExpirationTime("10m").sign(pair.privateKey));
  }
  await start(jwks);
  const [clock]=await sql`select (statement_timestamp() at time zone 'Europe/Rome')::date::text as today`;
  day=offset=>{
    const value=new Date(clock.today+"T00:00:00Z");
    value.setUTCDate(value.getUTCDate()+offset);
    return value.toISOString().slice(0,10);
  };
  await publishCatalog();
  await check("Dimostrazione completa maggiorenne, database prima/dopo, otto ATT e replay senza duplicazioni",async()=>{
    firstApp=await ready(await approved(10));
    const before=await counts();
    firstResult=await m4(S,"attiva",attKey(firstApp));
    assert.equal(firstResult.esito,"attivata");
    assert.equal(Object.keys(firstResult.regole).length,8);
    assert.ok(Object.values(firstResult.regole).every(r=>!r.bloccante));
    const after=await counts();
    for (const t of ["studenti","dati","iscrizioni","classi","esiti","audit"]) assert.equal(after[t],before[t]+1,t);
    for (const t of ["referenti","legami","auth"]) assert.equal(after[t],before[t],t);
    assert.equal((await m2(A,"stato",{id:firstApp.domanda})).stato,"attivata");
    assert.deepEqual(await m4(S,"attiva",attKey(firstApp)),firstResult);
    assert.deepEqual(await counts(),after);
    const [ins]=await sql`select fotografia,condizione from janus_attivazione.iscrizioni where id=${firstResult.iscrizione}`;
    assert.equal(ins.condizione,firstApp.condizione);
    assert.ok(ins.fotografia.documentali.some(e=>e.id===firstApp.proof));
    assert.ok(ins.fotografia.economici.movimenti.includes(firstApp.incasso));
    assert.equal((await m4(A,"audit",baseKey(firstApp))).filter(x=>x.operazione==="attiva").length,1);
    console.log("DIMOSTRAZIONE "+JSON.stringify({prima:before,dopo:after,esito:firstResult,stesso_esito:true}));
  });
  await check("Permessi e perimetro di pratica, chiave riutilizzata con richiesta diversa",async()=>{
    for (const actor of [A,105,D,R]) await m4(actor,"attiva",attKey(firstApp),403);
    await m4(S2,"attiva",attKey(firstApp),404);
    await m4(null,"attiva",attKey(firstApp),401);
    await m4(S,"attiva",{...attKey(firstApp),decisione:firstApp.decisione+100},409);
    const other=await ready(await approved(11));
    await m4(S,"attiva",attKey(other,firstApp.chiave),409);
    await m4(S,"audit",baseKey(firstApp),403);
    await assert.rejects(gateway`select * from janus_attivazione.iscrizioni`,{code:"42501"});
    await assert.rejects(gateway`insert into public.studenti(codice,nome,cognome) values('SINT-000000000000','SINT-X','SINT-Y')`,{code:"42501"});
    const [{accesso}]=await sql`select bool_or(has_schema_privilege(r,'janus_attivazione','USAGE') or
      has_function_privilege(r,'janus_attivazione.esegui(uuid,uuid,text,jsonb)','EXECUTE')) accesso
      from unnest(array['anon','authenticated','service_role']) r`;
    assert.equal(accesso,false);
  });
  await check("ATT-02: forte già presente, omonimia dubbia, esito ambiguo e dati incompatibili",async()=>{
    await blocked(await ready(await approved(10,{offer:"DUE",classe:2})),"ATT-02");
    await blocked(await ready(await approved(10,{offer:"DUE",classe:2,identity:909})),"ATT-02");
    await blocked(await ready(await approved(12),{identity:{esito:"ambiguo"}}),"ATT-02");
    await blocked(await ready(await approved(13,{identity:10}),{identity:{esito:"esistente",atteso:firstResult.studente}}),"ATT-02");
    const weak=await ready(await approved(14,{identity:"SINT-DEBOLE"}),{identity:false});
    await m4(A,"riconcilia",{...baseKey(weak),esito:"nuovo",fonte:"SINT-IDENTIFICATIVO-DEBOLE"},422);
    await blocked(weak,"ATT-02");
  });
  await check("Minorenne, rappresentanza valida, referente condiviso e legami univoci",async()=>{
    const before=await counts();
    const minor=await ready(await approved(20,{minor:true}));
    const result=await m4(S,"attiva",attKey(minor));
    assert.equal(result.esito,"attivata");
    const secondMinor=await ready(await approved(21,{minor:true}));
    assert.equal((await m4(S,"attiva",attKey(secondMinor))).esito,"attivata");
    const after=await counts();
    assert.equal(after.referenti,before.referenti+1);
    assert.equal(after.legami,before.legami+2);
    const again=await ready(await approved(20,{minor:true,offer:"DUE",classe:2}),
      {identity:{esito:"esistente",atteso:result.studente}});
    assert.equal((await m4(S,"attiva",attKey(again))).studente,result.studente);
    assert.equal((await counts()).legami,after.legami);
    const [link]=await sql`select relazione,rappresentanza_verificata from public.studenti_referenti where studente_id=${result.studente}`;
    assert.deepEqual(link,{relazione:"tutore_legale",rappresentanza_verificata:true});
  });
  await check("Collegamento esplicito preesistente, offerta compatibile sovrapposta e dati invariati",async()=>{
    const external=await ready(await approved(99),{identity:{esito:"esistente",atteso:historicStudent}});
    assert.equal((await m4(S,"attiva",attKey(external))).studente,historicStudent);
    assert.equal((await sql`select comune from public.studenti_dati_personali where studente_id=${historicStudent}`)[0].comune,
      "M0-SINT-COMUNE-VERIFICATO");
    const second=await ready(await approved(10,{offer:"DUE",classe:2}),{identity:{esito:"esistente",atteso:firstResult.studente}});
    const old=(await sql`select to_jsonb(d) as row from public.studenti_dati_personali d where studente_id=${firstResult.studente}`)[0].row;
    const next=await m4(S,"attiva",attKey(second));
    assert.equal(next.studente,firstResult.studente);
    assert.notEqual(next.iscrizione,firstResult.iscrizione);
    assert.equal(next.regole["ATT-06"].esito,"superata");
    assert.deepEqual((await sql`select to_jsonb(d) row from public.studenti_dati_personali d where studente_id=${firstResult.studente}`)[0].row,old);
    const incompatible=await ready(await approved(10,{offer:"TRE",classe:3}),{identity:{esito:"esistente",atteso:firstResult.studente}});
    await blocked(incompatible,"ATT-06");
    const repeatedClass=await ready(await approved(10,{offer:"DUE",classe:1}),{identity:{esito:"esistente",atteso:firstResult.studente}});
    await blocked(repeatedClass,"ATT-06");
  });
  await check("ATT-03 e ATT-04: contratto mancante e pagamento in attesa bloccano senza scritture",async()=>{
    const a=await ready(await approved(30),{signed:false,payment:"pendente"});
    assert.equal((await blocked(a,"ATT-03")).regole["ATT-04"].esito,"da_completare");
    await contract(a);
    const outcomes=await blocked(a,"ATT-04");
    assert.equal(outcomes.regole["ATT-03"].esito,"superata");
    console.log("DIMOSTRAZIONE_NEGATIVA "+JSON.stringify({domanda:a.domanda,blocco:outcomes,database_invariato:true}));
  });
  await check("ATT-05 e configurazione assente: blocco, poi dilazione sintetica esplicita",async()=>{
    const absent=await ready(await approved(31,{offer:"SENZA"}));
    assert.equal((await blocked(absent,"ATT-04")).regole["ATT-05"].esito,"non_configurata");
    const app=await ready(await approved(32,{offer:"DILAZIONE"}));
    await blocked(app,"ATT-05");
    await contract(app,{tipo:"dilazione",versione_testo:"SINT-DILAZIONE",valida_fino:day(-1)});
    assert.equal((await blocked(app,"ATT-05")).regole["ATT-05"].esito,"bloccante");
    await contract(app,{tipo:"dilazione",versione_testo:"SINT-DILAZIONE",valida_fino:day(5)});
    const result=await m4(S,"attiva",attKey(app));
    assert.equal(result.esito,"attivata");
    assert.equal(result.regole["ATT-04"].esito,"non_applicabile");
  });
  await check("ATT-07 e ATT-08: decisione richiesta errata, prova Didattica e configurazione obbligatoria",async()=>{
    const missing=await ready(await approved(33,{offer:"DOPO"}));
    assert.equal((await blocked(missing,"ATT-08")).regole["ATT-08"].esito,"non_configurata");
    const app=await ready(await approved(34),{did:false});
    await blocked(app,"ATT-08");
    await didactic(app,"incompatibile");
    assert.equal((await blocked(app,"ATT-08")).regole["ATT-08"].esito,"bloccante");
    await didactic(app);
    await blocked(app,"ATT-07",{...attKey(app),decisione:app.decisione+100});
    assert.equal((await m4(S,"attiva",attKey(app))).esito,"attivata");
  });
  await check("ATT-01: revoca di prova documentale, approvazione senza effetti e replay della prova negato",async()=>{
    const app=await ready(await approved(35));
    await m4(A,"revocaprova",{...baseKey(app),prova:app.proof,fonte:"SINT-REVOCA"});
    await blocked(app,"ATT-01");
    await m4(A,"revocaprova",{...baseKey(app),prova:app.proof,fonte:"SINT-REVOCA"},409);
  });
  await check("Concorrenza sulla stessa pratica, doppio clic e secondo operatore fuori perimetro",async()=>{
    const app=await ready(await approved(40));
    const [one,two]=await concurrent(tx=>dbAttiva(tx,app),()=>m4(S,"attiva",attKey(app)));
    assert.deepEqual(one,two);
    const another=await ready(await approved(41));
    const [success]=await concurrent(tx=>dbAttiva(tx,another),()=>m4(S2,"attiva",attKey(another),404));
    assert.equal(success.esito,"attivata");
    assert.equal((await m4(A,"audit",baseKey(another))).filter(x=>x.operazione==="attiva").length,1);
  });
  await check("Identità condivisa fra due pratiche concorrenti e iscrizioni incompatibili concorrenti",async()=>{
    const a=await ready(await approved(42));
    const b=await ready(await approved(42,{offer:"DUE",classe:2,actor:S2}));
    const [winner,loser]=await concurrent(tx=>dbAttiva(tx,a),()=>m4(S2,"attiva",attKey(b)));
    assert.equal(winner.esito,"attivata");
    assert.equal(loser.regole["ATT-02"].bloccante,true);
    assert.equal((await sql`select count(*)::int n from public.studenti_dati_personali
      where codice_fiscale=${identifier(42).replace("-","")}`)[0].n,1);
    const member=await ready(await approved(43,{offer:"DOPO"}));
    await m4(A,"configuraprerequisito",{offerta:offers.get("DOPO").id,richiesto:false,fonte:"SINT-NON-RICHIESTO"});
    const seed=await m4(S,"attiva",attKey(member));
    const lookup={identity:{esito:"esistente",atteso:seed.studente}};
    const c=await ready(await approved(43,{classe:1}),lookup);
    const d=await ready(await approved(43,{offer:"TRE",classe:2,actor:S2}),lookup);
    const [left,right]=await concurrent(tx=>dbAttiva(tx,c),()=>m4(S2,"attiva",attKey(d)));
    assert.equal(left.esito,"attivata");
    assert.equal(right.regole["ATT-06"].bloccante,true);
    console.log("CONCORRENZA "+JSON.stringify({identita:{uno:winner.esito,due:loser.esito},
      incompatibilita:{uno:left.esito,due:right.esito},lock_osservati:true}));
  });
  await check("Revoca e revisione concorrenti vincono prima dell’attivazione obsoleta",async()=>{
    const app=await ready(await approved(44));
    const [,result]=await concurrent(async tx=>{
      await gatewayCommand(tx,"m4",A,"revoca",{...baseKey(app),fonte:"SINT-REVISIONE"});
      const data={id:app.domanda,versione:app.key.versione};
      await tx`select janus_iscrizioni.esegui(${id(S)}::uuid,${id(S+100)}::uuid,'congela',${tx.json(data)}::jsonb)`;
    },()=>m4(S,"attiva",attKey(app)));
    assert.equal(result.regole["ATT-01"].bloccante,true);
    assert.equal((await m2(A,"stato",{id:app.domanda})).stato,"integrazione");
    assert.equal((await m1(A,"revisioni",{id:app.domanda}))[0].numero,2);
  });
  await check("Storno concorrente verificato e revoca concorrente dei permessi bloccano l’attivazione",async()=>{
    const app=await ready(await approved(45));
    const reversal=await m3(R,"storno",{...econKey(app),originale:app.incasso,importo:20000,mezzo:"bonifico",
      riferimento:"SINT-STORNO-CONCORRENTE",motivo:"SINT-MOTIVO",allocazioni:[{rata:1,importo:20000}]});
    const [,result]=await concurrent(tx=>gatewayCommand(tx,"m3",V,"verifica",{...econKey(app),movimento:reversal.id,
      esito:"verificato",fonte:"SINT-VERIFICA"}),()=>m4(S,"attiva",attKey(app)));
    assert.equal(result.regole["ATT-04"].bloccante,true);
    const other=await ready(await approved(46,{actor:S2}));
    try {
      await concurrent(tx=>tx`update janus_privato.profili_aziendali set attivo=false where utente_id=${id(S2)}`,
        ()=>m4(S2,"attiva",attKey(other),403),sql);
    } finally {
      await sql`update janus_privato.profili_aziendali set attivo=true where utente_id=${id(S2)}`;
    }
  });
  await check("Rollback atomico dopo studente, iscrizione e tentativo di audit",async()=>{
    const app=await ready(await approved(47,{minor:true}));
    for (const [table,stage] of [
      ["public.studenti_dati_personali","dopo studente"],
      ["janus_attivazione.classi","dopo iscrizione"],
      ["janus_attivazione.audit","dopo cambio di stato"],
    ]) {
      await sql.unsafe(`CREATE FUNCTION janus_attivazione.fault() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE invalid_parameter_value; END $$;
        CREATE TRIGGER fault BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION janus_attivazione.fault()`).simple();
      const before=await counts();
      try {
        await m4(S,"attiva",attKey(app),422);
        assert.deepEqual(await counts(),before,stage);
        assert.equal((await m2(A,"stato",{id:app.domanda})).stato,"approvata");
      } finally {
        await sql.unsafe(`DROP TRIGGER fault ON ${table}; DROP FUNCTION janus_attivazione.fault()`).simple();
      }
    }
    assert.equal((await m4(S,"attiva",attKey(app))).esito,"attivata");
  });
  await check("Risposta persa, riavvio gateway e situazione economica ancora consultabile",async()=>{
    const app=await ready(await approved(48));
    const persisted=await gateway.begin(tx=>dbAttiva(tx,app));
    const before=await counts();
    await stop();
    await start(jwks);
    assert.deepEqual(await m4(S,"attiva",attKey(app)),persisted);
    assert.deepEqual(await counts(),before);
    assert.equal((await m3(S,"riscontro",baseKey(app))).stato,"confermata");
    const next=await m3(R,"incasso",{...econKey(app),importo:100,riferimento:"SINT-POST-ATT",mezzo:"bonifico",
      allocazioni:[{rata:1,importo:100}]});
    await m3(V,"verifica",{...econKey(app),movimento:next.id,esito:"verificato",fonte:"SINT-VERIFICA"});
    await m4(A,"revoca",{...baseKey(app),fonte:"SINT-POST-ATT"},409);
  });
  await check("Anagrafica M0, Auth e Orientamento invariati e storico append-only",async()=>{
    assert.deepEqual(await fixtureIntegrity(),fixedBaseline);
    for (const query of ["truncate janus_attivazione.audit","delete from janus_attivazione.iscrizioni",
      "update janus_attivazione.esiti set attore=attore"]) {
      await assert.rejects(sql.unsafe(query),{code:"55000"});
    }
    assert.equal((await m1(A,"dettaglio",{id:firstApp.domanda})).id,firstApp.domanda);
  });
  await check("Disattivazione puntuale M4, persistenza e lettura M2",async()=>{
    const before=await counts();
    await migrate("m4-local/disabilita.sql","m4");
    await m4(S,"stato",baseKey(firstApp),403);
    assert.deepEqual(await counts(),before);
    assert.equal((await m2(A,"stato",{id:firstApp.domanda})).stato,"attivata");
  });
  console.log("PASS totali: "+total);
} finally {
  await stop();
  await sql.end({timeout:3});
}
