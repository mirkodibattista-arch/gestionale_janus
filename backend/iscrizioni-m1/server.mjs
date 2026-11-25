import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalJWKSet, jwtVerify } from "jose";
import postgres from "postgres";
import { createLocalAuth, localCookie, localOrigin, sessionCookie } from "./local-auth.mjs";

const host = "127.0.0.1";
const issuer = "http://127.0.0.1:54321/auth/v1";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const actions = new Set(["crea", "converti", "elenco", "dettaglio", "salva", "congela",
  "revisioni", "revisione", "assegna", "collega", "audit"]);
const m2Actions = new Set(["annualita", "variante", "profilo", "offerta", "compatibilita",
  "autorizza", "pubblica", "ritira", "offertastato", "stato", "proponi", "presenta", "avviaverifica",
  "integra", "assegnadidattica", "approva", "respingi", "evidenza", "auditm2"]);
const m3Actions = new Set(["tariffa", "pubblicatariffa", "cessatariffa", "tariffario", "politica", "incarica",
  "prepara", "autorizzasconto", "conferma", "incasso", "storno", "rettifica", "verifica", "evidenza", "sollecito",
  "riscontro", "storico", "storicoeffettivo", "audit", "auditconfig"]);
const m4Actions = new Set(["stato", "decisione", "attiva", "audit", "riconcilia", "revoca", "revocaprova",
  "configuraprerequisito", "riscontrodidattico", "valida"]);
const m5Actions = new Set(["profilo", "esci", "operatori", "catalogo", "orientamento", "studenti", "elenco", "scheda"]);
const errors = new Map([
  ["28000", [401, "sessione_non_valida"]], ["42501", [403, "accesso_negato"]],
  ["P0002", [404, "pratica_non_disponibile"]], ["40001", [409, "conflitto"]],
  ["40P01", [409, "conflitto"]], ["22023", [422, "input_non_valido"]],
  ["22P02", [422, "input_non_valido"]], ["22003", [422, "input_non_valido"]],
  ["23505", [409, "conflitto"]], ["22007", [422, "input_non_valido"]],
  ["22008", [422, "input_non_valido"]], ["23502", [422, "input_non_valido"]], ["23503", [422, "riferimento_non_valido"]],
  ["23514", [422, "input_non_valido"]], ["57014", [503, "servizio_indisponibile"]],
]);

export function openGateway() {
  return postgres({
    host, port: 55432, database: "janus_m0", username: "janus_m1_gateway",
    password: process.env.JANUS_M1_LOCAL_DB_PASSWORD ?? "", ssl: false,
    max: 4, prepare: false, fetch_types: false, connect_timeout: 3,
    connection: { application_name: "janus_m1_http" },
    onnotice: () => {},
  });
}

async function readInput(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
    throw new HttpError(415, "formato_non_valido");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 10_240) throw new HttpError(413, "richiesta_troppo_grande");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, "json_non_valido");
  }
}
class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function respond(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(data));
}

export function createM1Server({ jwks, db, m2 = false, m3 = false, m4 = false, local = null, onError = () => {} }) {
  if (!Array.isArray(jwks?.keys) || jwks.keys.length === 0 ||
      jwks.keys.some(key => !["EC", "RSA"].includes(key?.kty) || key.d || key.k)) {
    throw new Error("Servono chiavi JWKS pubbliche del progetto locale.");
  }
  const getKey = createLocalJWKSet(jwks);

  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (request, response) => {
    try {
      const route = /^\/v1\/(pratiche|iscrizioni-m2|iscrizioni-m3|iscrizioni-m4|campus-locale)\/([a-z0-9]+)$/.exec(request.url);
      const [, namespace, action] = route ?? [];
      const allowed = namespace === "campus-locale" ? local && (action === "accedi" || m5Actions.has(action))
        : namespace === "iscrizioni-m4" ? m4 && m4Actions.has(action)
        : namespace === "iscrizioni-m3" ? m3 && m3Actions.has(action)
        : namespace === "iscrizioni-m2" ? m2 && m2Actions.has(action) : actions.has(action);
      if (!allowed) throw new HttpError(404, "rotta_non_disponibile");
      if (request.method !== "POST") throw new HttpError(405, "metodo_non_consentito");

      const fromBrowser = namespace === "campus-locale" || Boolean(local && !request.headers.authorization);
      if (fromBrowser && (request.headers.origin !== localOrigin || request.headers.host !== "127.0.0.1:55433")) {
        throw new HttpError(403, "accesso_negato");
      }
      if (namespace === "campus-locale" && action === "accedi") {
        const email = await local.verify(await readInput(request));
        if (!email) throw new HttpError(401, "credenziali_non_valide");
        const sid = local.randomUUID();
        const [{ attore }] = await db`select janus_campus_locale.sessione(${email},${sid}::uuid) attore`;
        const [{ dato }] = await db`select janus_campus_locale.leggi(${attore}::uuid,${sid}::uuid,'profilo','{}') dato`;
        response.setHeader("Set-Cookie", sessionCookie(await local.sign(attore, sid)));
        respond(response, 200, { dato });
        return;
      }
      const token = (fromBrowser ? localCookie(request) : /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "")?.[1]);
      if (!token || token.length > 4096) throw new HttpError(401, "sessione_non_valida");
      let claims;
      try {
        ({ payload: claims } = await jwtVerify(token, getKey, {
          issuer, audience: "authenticated", algorithms: ["ES256", "RS256"],
          requiredClaims: ["exp", "sub", "session_id"],
        }));
      } catch {
        throw new HttpError(401, "sessione_non_valida");
      }
      if (claims.role !== "authenticated" || claims.is_anonymous === true ||
          typeof claims.session_id !== "string" || !uuid.test(claims.session_id) || !uuid.test(claims.sub)) {
        throw new HttpError(401, "sessione_non_valida");
      }

      const input = await readInput(request);
      const command = namespace === "campus-locale" ? db`janus_campus_locale.leggi`
        : namespace === "iscrizioni-m4" ? db`janus_attivazione.esegui`
        : namespace === "iscrizioni-m3" ? db`janus_economia.esegui`
        : namespace === "iscrizioni-m2" ? db`janus_catalogo.esegui` : db`janus_iscrizioni.esegui`;
      const [result] = await db`select ${command}(
        ${claims.sub}::uuid, ${claims.session_id}::uuid, ${action}, ${db.json(input)}::jsonb
      ) as dato`;
      if (namespace === "campus-locale" && action === "esci") response.setHeader("Set-Cookie", sessionCookie("", 0));
      respond(response, 200, { dato: result.dato });
    } catch (error) {
      if (!request.complete) response.setHeader("Connection", "close");
      if (error instanceof HttpError) {
        respond(response, error.status, { errore: error.message });
        return;
      }
      const expected = errors.get(error.code);
      if (!expected) onError(error.code ?? "errore_interno");
      const [status, code] = expected ?? [503, "servizio_indisponibile"];
      respond(response, status, { errore: code });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const fixturePath = process.env.JANUS_M5_LOCAL_AUTH_FILE;
  const fixture = fixturePath ? JSON.parse(await readFile(fixturePath, "utf8")) : null;
  const local = fixture ? await createLocalAuth(fixture) : null;
  const jwksPath = process.env.JANUS_M1_LOCAL_JWKS;
  if (!jwksPath && !fixture) throw new Error("Imposta JANUS_M1_LOCAL_JWKS al file di chiavi pubbliche locali.");
  const jwks = fixture?.jwks ?? JSON.parse(await readFile(jwksPath, "utf8"));
  const db = openGateway();
  const server = createM1Server({ jwks, db, local, m2: !!local || process.env.JANUS_M2_LOCAL_ENABLED === "1",
    m3: !!local || process.env.JANUS_M3_LOCAL_ENABLED === "1", m4: !!local || process.env.JANUS_M4_LOCAL_ENABLED === "1",
    onError: code => console.error("JANUS locale:", code) });
  server.listen(55433, host, () => console.log("Gateway JANUS locale · http://127.0.0.1:55433"));
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => server.close(() => db.end({ timeout: 3 })));
  }
}
