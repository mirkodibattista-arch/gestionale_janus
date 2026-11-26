import { createRemoteJWKSet, jwtVerify } from "jose";
import { HttpError, uuid } from "./http.mjs";

const cookieName = "__Host-janus-campus";
const pendingName = "__Host-janus-mfa";
const cookie = (name, value, age) =>
  `${name}=${value}; Max-Age=${age}; Path=/; Secure; HttpOnly; SameSite=Strict`;

function readCookie(request, name) {
  const value = request.headers.cookie?.split(/;\s*/).find(item => item.startsWith(name + "="))?.slice(name.length + 1);
  if (!value || value.length > 3600) throw new HttpError(401, "sessione_non_valida");
  return value;
}

export function supabaseIdentity(project, key) {
  const issuer = project + "/auth/v1";
  const jwks = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"), { timeoutDuration: 3000 });
  let privateUntil = 0;
  return {
    async requirePrivateSignup() {
      if (privateUntil > Date.now()) return;
      const response = await fetch(issuer + "/settings", {
        headers: { apikey: key }, redirect: "error", signal: AbortSignal.timeout(3500),
      });
      if (!response.ok || (await response.json()).disable_signup !== true) {
        throw new HttpError(503, "servizio_indisponibile");
      }
      privateUntil = Date.now() + 60_000;
    },
    async verify(token) {
      try {
        if (typeof token !== "string" || token.length > 3600) throw new Error();
        const { payload } = await jwtVerify(token, jwks, {
          issuer, audience: "authenticated", algorithms: ["ES256", "RS256"],
          requiredClaims: ["exp", "sub", "session_id", "aal"],
        });
        if (payload.role !== "authenticated" || payload.is_anonymous ||
            !uuid.test(payload.sub ?? "") || !uuid.test(payload.session_id) ||
            !["aal1", "aal2"].includes(payload.aal)) throw new Error();
        return payload;
      } catch (error) {
        if (error.code === "ERR_JWKS_TIMEOUT" || error instanceof TypeError) {
          throw new HttpError(503, "servizio_indisponibile");
        }
        throw new HttpError(401, "sessione_non_valida");
      }
    },
    async request(path, { token, payload, method = "POST" } = {}) {
      const headers = { apikey: key, "Content-Type": "application/json" };
      if (token) headers.Authorization = "Bearer " + token;
      const response = await fetch(issuer + path, {
        method, headers, body: payload === undefined ? undefined : JSON.stringify(payload),
        redirect: "error", signal: AbortSignal.timeout(7000),
      });
      if (response.ok) return response.status === 204 ? null : response.json();
      if (response.status === 429) throw new HttpError(429, "troppi_tentativi");
      if (response.status >= 500) throw new HttpError(503, "servizio_indisponibile");
      if (path.startsWith("/factors")) throw new HttpError(422, "codice_mfa_non_valido");
      throw new HttpError(401, "credenziali_non_valide");
    },
  };
}

export function campusAuth(identity, db, profile) {
  async function finalize(response, token, claims) {
    const age = Math.min(7200, claims.exp - Math.floor(Date.now() / 1000));
    if (age < 1) throw new HttpError(401, "sessione_non_valida");
    const expiry = new Date((Math.floor(Date.now() / 1000) + age) * 1000);
    const result = await db.begin(async sql => {
      await sql`select janus_sessioni.registra(${claims.sub}::uuid,${claims.session_id}::uuid,${expiry},${claims.aal})`;
      return profile(sql, claims);
    });
    response.setHeader("Set-Cookie", [cookie(cookieName, token, age), cookie(pendingName, "", 0)]);
    return result;
  }

  return {
    async login(response, { email, password }) {
      if (typeof email !== "string" || email.length > 254 || !/@janus-campus\.test$/i.test(email) ||
          typeof password !== "string" || password.length < 1 || password.length > 200) {
        throw new HttpError(401, "credenziali_non_valide");
      }
      await identity.requirePrivateSignup?.();
      const { access_token: token } = await identity.request("/token?grant_type=password", { payload: { email, password } });
      const claims = await identity.verify(token);
      const [{ ruolo }] = await db`select janus_sessioni.ruolo(${claims.sub}::uuid,${claims.session_id}::uuid) as ruolo`;
      if (!ruolo) throw new HttpError(401, "credenziali_non_valide");
      if (claims.aal === "aal2") return finalize(response, token, claims);
      const user = await identity.request("/user", { token, method: "GET" });
      const verified = user?.factors?.find(item => item.factor_type === "totp" && item.status === "verified");
      if (ruolo !== "Admin" && !verified) return finalize(response, token, claims);

      const factor = verified ?? await identity.request("/factors", {
        token, payload: { factor_type: "totp", issuer: "JANUS Digital Campus" },
      });
      if (!uuid.test(factor?.id ?? "")) throw new HttpError(503, "servizio_indisponibile");
      response.setHeader("Set-Cookie", cookie(pendingName, token, 300));
      return { mfa: true, factorId: factor.id, setupKey: verified ? undefined : factor.totp?.secret };
    },
    async finishMfa(request, response, { factorId, code }) {
      if (typeof factorId !== "string" || !uuid.test(factorId) ||
          typeof code !== "string" || !/^\d{6}$/.test(code)) throw new HttpError(422, "codice_mfa_non_valido");
      const pending = readCookie(request, pendingName);
      const initial = await identity.verify(pending);
      const path = "/factors/" + factorId;
      const challenge = await identity.request(path + "/challenge", { token: pending });
      const { access_token: token } = await identity.request(path + "/verify", {
        token: pending, payload: { challenge_id: challenge.id, code },
      });
      const claims = await identity.verify(token);
      if (claims.aal !== "aal2" || claims.sub !== initial.sub || claims.session_id !== initial.session_id) {
        throw new HttpError(401, "sessione_non_valida");
      }
      return finalize(response, token, claims);
    },
    authenticate(request) {
      return identity.verify(readCookie(request, cookieName));
    },
    async logout(request, response, claims) {
      await db`select janus_sessioni.revoca(${claims.sub}::uuid,${claims.session_id}::uuid)`;
      response.setHeader("Set-Cookie", [cookie(cookieName, "", 0), cookie(pendingName, "", 0)]);
      await identity.request("/logout?scope=local", { token: readCookie(request, cookieName) }).catch(() => {});
      return {};
    },
  };
}
