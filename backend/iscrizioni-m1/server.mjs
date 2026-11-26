import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalJWKSet, jwtVerify } from "jose";
import postgres from "postgres";
import { HttpError, m5Actions, readInput, respond, respondError, routeCommand, runCommand, uuid } from "./http.mjs";
import { createLocalAuth, localCookie, localOrigin, sessionCookie } from "./local-auth.mjs";

const host = "127.0.0.1";
const issuer = "http://127.0.0.1:54321/auth/v1";
export function openGateway() {
  return postgres({
    host, port: 55432, database: "janus_m0", username: "janus_m1_gateway",
    password: process.env.JANUS_M1_LOCAL_DB_PASSWORD ?? "", ssl: false,
    max: 4, prepare: false, fetch_types: false, connect_timeout: 3,
    connection: { application_name: "janus_m1_http" },
    onnotice: () => {},
  });
}

export function createM1Server({ jwks, db, m2 = false, m3 = false, m4 = false, local = null, onError = () => {} }) {
  if (!Array.isArray(jwks?.keys) || jwks.keys.length === 0 ||
      jwks.keys.some(key => !["EC", "RSA"].includes(key?.kty) || key.d || key.k)) {
    throw new Error("Servono chiavi JWKS pubbliche del progetto locale.");
  }
  const getKey = createLocalJWKSet(jwks);

  return createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (request, response) => {
    try {
      const { namespace, action } = routeCommand(request, { local, m2, m3, m4, campusActions: local ? m5Actions : null });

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
      const dato = await runCommand(db, namespace, action, claims, input);
      if (namespace === "campus-locale" && action === "esci") response.setHeader("Set-Cookie", sessionCookie("", 0));
      respond(response, 200, { dato });
    } catch (error) {
      respondError(error, request, response, onError);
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
