import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { cloudDatabaseTls } from "./cloud-db-tls.mjs";
import { serveCampus } from "./cloud-static.mjs";
import { campusAuth, supabaseIdentity } from "./cloud-auth.mjs";
import { HttpError, m5Actions, readInput, respond, respondError, routeCommand, runCommand } from "./http.mjs";

const excluded = new Set(["rwaotjfhiyhndlgljuuo", "xengiuzlqjymjusajcih"]);
const hash = text => createHash("sha256").update(text).digest();
const campusActions = new Set([...m5Actions, "accedi", "verificamfa"]);
const flags = { m2: true, m3: true, m4: true, campusActions };

export function openCloudSettings(env) {
  const project = env.JANUS_CAMPUS_PROJECT_REF;
  const origin = env.JANUS_CAMPUS_ORIGIN;
  const key = env.JANUS_CAMPUS_PUBLISHABLE_KEY;
  const proxyKey = env.JANUS_CAMPUS_PROXY_KEY;
  const siteDirectory = env.JANUS_CAMPUS_STATIC_DIR;
  const originPattern = siteDirectory
    ? /^https:\/\/[a-z0-9-]+\.onrender\.com$/
    : /^https:\/\/[a-z0-9-]+\.pages\.dev$/;
  const port = Number(env.PORT ?? 10000);
  const url = new URL(env.JANUS_CAMPUS_DATABASE_URL ?? "invalid:");
  const username = decodeURIComponent(url.username);
  const direct = url.hostname === `db.${project}.supabase.co` && username === "janus_m1_gateway";
  const pooled = url.hostname.endsWith(".pooler.supabase.com") && username === `janus_m1_gateway.${project}`;
  if (!/^[a-z0-9]{20}$/.test(project ?? "") || excluded.has(project) ||
      !originPattern.test(origin ?? "") ||
      !key?.startsWith("sb_publishable_") || (!siteDirectory && !/^[A-Za-z0-9_-]{43,128}$/.test(proxyKey ?? "")) ||
      url.protocol !== "postgresql:" || url.pathname !== "/postgres" || url.search || url.hash ||
      !url.password || (url.port && url.port !== "5432") || !(direct || pooled) ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Configurazione Campus staging incompleta o non isolata.");
  }
  return { origin, key, project, proxyKey, port, url, siteDirectory, ssl: cloudDatabaseTls(url.hostname, env) };
}

export function createCloudServer({ origin, proxyKey, db, identity, siteDirectory, onError = () => {} }) {
  const serve = siteDirectory ? serveCampus(siteDirectory) : null;
  const expected = serve ? null : hash(proxyKey);
  const hostname = new URL(origin).host;
  const profile = (sql, claims) => runCommand(sql, "campus-locale", "profilo", claims, {});
  const auth = campusAuth(identity, db, profile);
  const attempts = new Map();
  function limitAuthentication(request) {
    const client = serve
      ? request.headers["x-forwarded-for"]?.split(",").at(-1).trim() ?? ""
      : request.headers["x-janus-client"] ?? "";
    const bucket = isIP(client) ? client : "unknown";
    const now = Date.now();
    if (!attempts.has(bucket) && attempts.size >= 4096) {
      for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
      if (attempts.size >= 4096) throw new HttpError(429, "troppi_tentativi");
    }
    let entry = attempts.get(bucket);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + 60_000 };
      attempts.set(bucket, entry);
    }
    if (entry.count++ >= 15) throw new HttpError(429, "troppi_tentativi");
  }

  return createServer({ requestTimeout: 15_000, headersTimeout: 5000, maxHeaderSize: 12_288 }, async (request, response) => {
    try {
      if (request.method === "GET" && request.url === "/healthz") {
        const [{ pronta }] = await db`select janus_sessioni.pronta() as pronta`;
        if (!pronta) throw new HttpError(503, "servizio_indisponibile");
        return respond(response, 200, { dato: { pronto: true } });
      }
      if (serve) {
        if (request.headers.host !== hostname) throw new HttpError(403, "accesso_negato");
        if (!request.url.startsWith("/api-janus/")) {
          if (await serve(request, response)) return;
          throw new HttpError(404, "rotta_non_disponibile");
        }
        request.url = request.url.slice("/api-janus".length);
      } else {
        const provided = request.headers["x-janus-proxy"];
        if (typeof provided !== "string" || !timingSafeEqual(hash(provided), expected)) {
          throw new HttpError(403, "accesso_negato");
        }
      }
      if (request.headers.origin !== origin) throw new HttpError(403, "accesso_negato");
      const { namespace, action } = routeCommand(request, flags);
      let dato;
      if (namespace === "campus-locale" && action === "accedi") {
        limitAuthentication(request);
        dato = await auth.login(response, await readInput(request));
      } else if (namespace === "campus-locale" && action === "verificamfa") {
        limitAuthentication(request);
        dato = await auth.finishMfa(request, response, await readInput(request));
      } else {
        const claims = await auth.authenticate(request);
        const input = await readInput(request);
        dato = namespace === "campus-locale" && action === "esci"
          ? await auth.logout(request, response, claims)
          : await runCommand(db, namespace, action, claims, input);
      }
      respond(response, 200, { dato });
    } catch (error) {
      respondError(error, request, response, onError);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const settings = openCloudSettings(process.env);
  const db = postgres(settings.url.href, {
    ssl: settings.ssl,
    max: 4, prepare: false, fetch_types: false, connect_timeout: 5, idle_timeout: 30,
    connection: { application_name: "janus_campus_staging", statement_timeout: 5000 },
    onnotice: () => {},
  });
  const identity = supabaseIdentity(`https://${settings.project}.supabase.co`, settings.key);
  const server = createCloudServer({ ...settings, db, identity, onError: code => console.error("JANUS Campus:", code) });
  server.listen(settings.port, "0.0.0.0");
  server.once("close", () => db.end({ timeout: 3 }));
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
}
