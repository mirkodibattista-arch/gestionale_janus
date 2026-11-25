import assert from "node:assert/strict";
import { test } from "node:test";
import { activationKey, LocalApiError, persistentAdapter } from "../../src/modules/campus-local/api.ts";

test("chiave di attivazione stabile per pratica, revisione e decisione", async()=>{
  const key=await activationKey("pratica",1,10);
  assert.match(key,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(await activationKey("pratica",1,10),key);
  assert.notEqual(await activationKey("pratica",1,11),key);
  assert.notEqual(await activationKey("pratica",2,10),key);
});

test("adapter usa un solo endpoint locale, stesso origin e nessun fallback",async t=>{
  const attempted:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
    attempted.push(url);
    assert.equal(options.credentials,"same-origin");
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(String(options.body)),{q:"SINT"});
    throw TypeError("offline");
  });
  await assert.rejects(()=>persistentAdapter.call("campus-locale","elenco",{q:"SINT"}),
    (e:unknown)=>e instanceof LocalApiError&&e.code==="rete");
  assert.deepEqual(attempted,["/api-janus/v1/campus-locale/elenco"]);
});
test("conflitto e risposta inattesa non diventano successi",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({errore:"conflitto"},{status:409}),{times:1});
  await assert.rejects(()=>persistentAdapter.call("pratiche","salva",{id:"pratica",versione:3,dati:{}}),
    (e:unknown)=>e instanceof LocalApiError&&e.status===409);
  t.mock.method(globalThis,"fetch",async()=>Response.json(42));
  await assert.rejects(()=>persistentAdapter.call("campus-locale","catalogo",{}),
    (e:unknown)=>e instanceof LocalApiError&&e.code==="risposta_non_valida");
});
