import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
const origin="http://127.0.0.1:5174";
const account=JSON.parse(await readFile(process.env.JANUS_M5_ACCESS_FILE,"utf8")).find(x=>x.email.startsWith("segreteria@"));
const req=(p,obj,cookie="")=>fetch(origin+"/api-janus/v1/campus-locale/"+p,
  {method:"POST",headers:{Origin:origin,"Content-Type":"application/json",cookie},body:JSON.stringify(obj)});
let response;
for(let i=0;i<50;i++) {
  try { response=await req("accedi",account); if(response.ok)break; } catch {}
  await sleep(100);
}
assert.ok(response?.ok,"Il gateway deve ripartire con le chiavi persistite");
const result=await req("studenti",{q:"SINT-POS"},response.headers.get("set-cookie").split(";")[0]);
assert.equal(result.status,200);
const {dato}=await result.json();
assert.ok(dato.length>0);
assert.ok(dato.every(x=>x.iscrizioni.length===1));
console.log("PASS dopo riavvio PostgreSQL e gateway: "+dato.length+" studenti sintetici, una iscrizione per studente.");
