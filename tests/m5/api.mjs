import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const credentials = JSON.parse(await readFile(process.env.JANUS_M5_ACCESS_FILE,"utf8"));
const base="http://127.0.0.1:5174";
async function post(path, body={}, cookie="", origin=base) {
  return fetch(base+"/api-janus/v1/"+path,{method:"POST",headers:{"Content-Type":"application/json",origin,cookie},
    body:JSON.stringify(body)});
}
const account=alias=>credentials.find(c=>c.email.startsWith(alias+"@"));
const payload=async(r,status=200)=>{
  const json=await r.json();
  assert.equal(r.status,status,JSON.stringify(json));
  return json.dato??json;
};
const login=async(alias)=>{
  const response=await post("campus-locale/accedi",account(alias));
  const profile=await payload(response);
  const raw=response.headers.get("set-cookie");
  assert.match(raw,/HttpOnly; SameSite=Strict/);
  assert.deepEqual(Object.keys(profile).sort(),["email","id","ruolo","scade"]);
  return {cookie:raw.split(";")[0],profile};
};
await payload(await post("campus-locale/accedi",account("admin"),"","http://127.0.0.1:8888"),403);
await payload(await post("campus-locale/profilo"),401);
await payload(await post("campus-locale/accedi",{...account("admin"),password:"errata"}),401);
const [{cookie:admin},{cookie:office},{cookie:other},{cookie:educator}]=await Promise.all(
  ["admin","segreteria","segreteria2","didattica"].map(login));
const listed=await payload(await post("campus-locale/catalogo",{},office));
assert.equal(listed.length,1);
assert.equal(listed[0].requisiti.length,2);
await payload(await post("campus-locale/catalogo",{},educator),403);
await payload(await post("campus-locale/studenti",{},educator),403);
const source = (await payload(await post("campus-locale/orientamento",{},office))).find(x=>!x.pratica);
const first=await payload(await post("pratiche/converti",{richiesta_id:source.id},office));
const again=await payload(await post("pratiche/converti",{richiesta_id:source.id},office));
assert.equal(first.id,again.id);
assert.equal((await payload(await post("campus-locale/scheda",{id:first.id},admin))).origine,"orientamento");
await payload(await post("campus-locale/scheda",{id:first.id},other),404);
const key={id:first.id,versione:first.versione};
const [saved,stale]=await Promise.all([
  post("pratiche/salva",{...key,dati:{nome:"SINT-CONCORRENTE-A"}},office),
  post("pratiche/salva",{...key,dati:{nome:"SINT-CONCORRENTE-B"}},office),
]);
assert.deepEqual([saved.status,stale.status].sort(),[200,409]);
const result=await payload(await post("campus-locale/elenco",{q:first.codice},office));
assert.equal(result.totale,1);
assert.equal(result.righe[0].id,first.id);
await payload(await post("campus-locale/esci",{},office));
await payload(await post("campus-locale/profilo",{},office),401);
console.log("PASS API persistenti: cookie/CSRF, credenziali, ambito, catalogo, conversione idempotente, conflitto e revoca.");
