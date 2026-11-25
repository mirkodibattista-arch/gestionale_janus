import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const sourcePath = process.argv[2];
assert.ok(sourcePath, "Passare il percorso locale dell'index.ts della funzione v4 distribuita.");
const source = readFileSync(sourcePath);
const expected = JSON.parse(readFileSync(new URL("edge-source-hashes.json", import.meta.url)))
  .find(file => file.path === "supabase/functions/richiesta-contatto/index.ts");
assert.equal(createHash("sha256").update(source).digest("hex"), expected.staging_sha256);
const metadata = JSON.parse(readFileSync(new URL("staging-metadata.json", import.meta.url)));
const destination = "https://" + metadata.staging + ".supabase.co";
const origin = "https://janus-m0.example.test";
const payload = {
  nome: "Nome sintetico", cognome: "Collaudo", email: "M0@EXAMPLE.TEST", telefono: "0000000000",
  informativa_letta: true, modalita_interesse: "gold_digital",
};
const compiled = ts.transpileModule(source.toString("utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function setup({ configuredOrigin = origin, configuredUrl = destination, insertError = null } = {}) {
  let handler;
  const writes = [];
  const env = {
    JANUS_STAGING_ALLOWED_ORIGINS: configuredOrigin,
    SUPABASE_URL: configuredUrl,
    SUPABASE_SERVICE_ROLE_KEY: "fake-m0-sdk-key",
  };
  runInNewContext(compiled, {
    exports: {},
    URL, Headers, Response,
    console: { error() {} },
    Deno: { env: { get: name => env[name] }, serve(fn) { handler = fn; } },
    require(id) {
      assert.equal(id, "npm:@supabase/supabase-js@2.95.0");
      return {
        createClient(url, key) {
          assert.equal(url, destination);
          assert.equal(key, env.SUPABASE_SERVICE_ROLE_KEY);
          return { from(table) {
            assert.equal(table, "richieste_contatto");
            return { insert(body) { writes.push(body); return { error: insertError }; } };
          } };
        },
      };
    },
    fetch() { throw new Error("Rete disabilitata"); },
  }, { timeout: 1000, filename: "richiesta-contatto-v4.ts" });
  assert.equal(typeof handler, "function");
  const send = ({ method = "POST", requestOrigin = origin, body = payload, contentType = "application/json" } = {}) =>
    handler(new Request(origin, {
      method, headers: { Origin: requestOrigin, "Content-Type": contentType },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    }));
  return { send, writes };
}

const cases = [
  ["Preflight consentito", async () => {
    const { send, writes } = setup();
    const response = await send({ method: "OPTIONS" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(writes.length, 0);
  }],
  ["Origine estranea rifiutata", async () => {
    const { send, writes } = setup();
    const response = await send({ requestOrigin: "https://estraneo.example.test", method: "OPTIONS" });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(writes.length, 0);
  }],
  ["Origini mancanti o non valide", async () => {
    for (const configuredOrigin of ["", "*", origin + "/"]) {
      const { send, writes } = setup({ configuredOrigin });
      assert.equal((await send()).status, 503);
      assert.equal(writes.length, 0);
    }
  }],
  ["Progetto diverso bloccato", async () => {
    const { send, writes } = setup({ configuredUrl: "https://m0-estraneo.example.test" });
    assert.equal((await send()).status, 503);
    assert.equal(writes.length, 0);
  }],
  ["Metodo, formato e informativa verificati", async () => {
    const { send, writes } = setup();
    assert.equal((await send({ method: "GET" })).status, 405);
    assert.equal((await send({ contentType: "text/plain" })).status, 415);
    assert.equal((await send({ body: { ...payload, informativa_letta: false } })).status, 400);
    assert.equal(writes.length, 0);
  }],
  ["Honeypot senza scrittura", async () => {
    const { send, writes } = setup();
    assert.equal((await send({ body: { ...payload, website: "sintetico" } })).status, 200);
    assert.equal(writes.length, 0);
  }],
  ["Inserimento simulato con payload limitato alle 10 colonne concesse", async () => {
    const { send, writes } = setup();
    const response = await send({ body: { ...payload, stato: "chiusa", id: "sintetico" } });
    assert.equal(response.status, 201);
    assert.equal(writes.length, 1);
    const columns = metadata.column_grants.filter(([role]) => role === "service_role").map(grant => grant[4]);
    assert.deepEqual(Object.keys(writes[0]).sort(), columns.sort());
    assert.equal(writes[0].email, "m0@example.test");
  }],
  ["Errore di persistenza simulato", async () => {
    const { send, writes } = setup({ insertError: { code: "XX000" } });
    assert.equal((await send()).status, 500);
    assert.equal(writes.length, 1);
  }],
];

for (const [label, check] of cases) {
  await check();
  console.log("PASS " + label);
}
console.log("PASS totali: " + cases.length);
