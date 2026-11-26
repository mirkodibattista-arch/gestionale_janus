import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createCloudServer } from "../../backend/iscrizioni-m1/cloud-server.mjs";
import { onRequest } from "../../deploy/campus-staging/functions/api-janus/[[path]].js";

const origin = "https://janus-campus-staging.pages.dev";
const proxyKey = randomBytes(32).toString("base64url");
const uid = "10000000-0000-4000-8000-000000000001";
const sid = "20000000-0000-4000-8000-000000000001";
const factorId = "30000000-0000-4000-8000-000000000001";

test("Gateway Campus: origine, firma proxy, MFA, cookie, profilo e revoca", async () => {
  let active = false;
  const claim = aal => ({ sub: uid, session_id: sid, aal, exp: Math.floor(Date.now()/1000)+1200 });
  const identity = {
    verify: async token => {
      assert.ok(["first", "second"].includes(token));
      return claim(token === "first" ? "aal1" : "aal2");
    },
    async request(path) {
      if (path.includes("grant_type")) return { access_token: "first" };
      if (path === "/user") return { factors: [{ id: factorId, status: "verified", factor_type: "totp" }] };
      if (path.endsWith("/challenge")) return { id: factorId };
      if (path.endsWith("/verify")) return { access_token: "second" };
      return null;
    },
  };
  function db(strings, ...values) {
    const sql = strings.join("");
    if (!sql.startsWith("select ")) return sql;
    if (sql.includes("pronta")) return [{ pronta: true }];
    if (sql.includes("ruolo")) return [{ ruolo: "Admin" }];
    if (sql.includes("registra")) {
      assert.equal(values[3], "aal2");
      active = true;
      return [];
    }
    if (sql.includes("revoca")) {
      active = false;
      return [];
    }
    if (!active) throw Object.assign(new Error(), { code: "28000" });
    return [{ dato: { id: uid, ruolo: "Admin" } }];
  }
  db.begin = callback => callback(db);
  db.json = JSON.stringify;
  const server = createCloudServer({ origin, proxyKey, db, identity });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (action, data = {}, headers = {}) => fetch(base + "/v1/campus-locale/" + action, {
    method: "POST", body: JSON.stringify(data),
    headers: { Origin: origin, "Content-Type": "application/json", "X-Janus-Proxy": proxyKey, ...headers },
  });

  try {
    assert.equal((await fetch(base + "/healthz")).status, 200);
    assert.equal((await post("profilo", {}, { "X-Janus-Proxy": "errata" })).status, 403);
    assert.equal((await post("profilo", {}, { Origin: "https://example.test" })).status, 403);
    assert.equal((await post("profilo")).status, 401);
    const login = await post("accedi", { email: "admin@janus-campus.test", password: "test-only" });
    assert.equal((await login.json()).dato.mfa, true);
    assert.equal(active, false);
    const mfa = login.headers.getSetCookie()[0];
    assert.match(mfa, /Secure; HttpOnly; SameSite=Strict/);
    const response = await post("verificamfa", { factorId, code: "123456" }, { Cookie: mfa.split(";")[0] });
    assert.equal((await response.json()).dato.ruolo, "Admin");
    const session = response.headers.getSetCookie()[0].split(";")[0];
    assert.equal((await post("profilo", {}, { Cookie: session })).status, 200);
    assert.equal((await post("esci", {}, { Cookie: session })).status, 200);
    assert.equal((await post("profilo", {}, { Cookie: session })).status, 401);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("Proxy Pages: vieta origini estranee e richieste oltre il limite", async () => {
  const env = { JANUS_CAMPUS_ORIGIN: origin, JANUS_CAMPUS_BACKEND: "https://campus-test.onrender.com", JANUS_CAMPUS_PROXY_KEY: proxyKey };
  const req = (from, body) => new Request(origin + "/api-janus/v1/campus-locale/profilo", {
    method: "POST", body, headers: { Origin: from, "Content-Type": "application/json" },
  });
  assert.equal((await onRequest({ request: req("https://example.test", "{}"), env })).status, 403);
  assert.equal((await onRequest({ request: req(origin, "a".repeat(10241)), env })).status, 413);
});

test("Render autonomo: serve le rotte SPA e conserva i controlli API", async () => {
  const hostname = "janus-campus-staging-api.onrender.com";
  const standaloneOrigin = "https://" + hostname;
  const server = createCloudServer({
    origin: standaloneOrigin, siteDirectory: "tests/m6/static", db: () => {}, identity: {},
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const send = (path, options) => new Promise((resolve, reject) => {
    const request = httpRequest(base + path, { ...options, headers: { Host: hostname, ...options?.headers } }, async response => {
      try {
        const parts = [];
        for await (const chunk of response) parts.push(chunk);
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts).toString("utf8") });
      } catch (error) { reject(error); }
    });
    request.on("error", reject);
    request.end(options?.body);
  });
  try {
    const spa = await send("/campus/iscrizioni");
    assert.equal(spa.status, 200);
    assert.match(spa.headers["content-security-policy"], /frame-ancestors 'none'/);
    assert.match(spa.body, /Campus staging/);
    assert.equal((await send("/backend/iscrizioni-m1/server.mjs")).status, 404);
    const post = origin => send("/api-janus/v1/campus-locale/profilo", {
      method: "POST", body: "{}", headers: { Origin: origin, "Content-Type": "application/json" },
    });
    assert.equal((await post(standaloneOrigin)).status, 401);
    assert.equal((await post("https://external.example.test")).status, 403);
  } finally {
    server.close();
    await once(server, "close");
  }
});
