import { randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { importJWK, SignJWT } from "jose";

const derive = promisify(scrypt);
const cookieName = "janus_m5_session";
export const localOrigin = "http://127.0.0.1:5174";

export function localCookie(req) {
  const cookie = req.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith(cookieName + "="));
  return cookie?.slice(cookieName.length + 1);
}

export function sessionCookie(token, ttl = 7200) {
  return `${cookieName}=${token}; Path=/api-janus/v1; HttpOnly; SameSite=Strict; Max-Age=${ttl}`;
}

export async function createLocalAuth(config) {
  const key = await importJWK(config.privateKey, "ES256");
  const accounts = new Map(config.accounts.map(account => [account.email, account]));
  const attempts = new Map();
  return {
    async verify(input) {
      const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
      const password = typeof input.password === "string" ? input.password : "";
      if (email.length > 90 || password.length > 128) return null;
      const known = accounts.get(email);
      const now = Date.now();
      const throttleKey = known ? email : "?";
      const recent = (attempts.get(throttleKey) ?? []).filter(time => now - time < 60_000);
      if (recent.length >= 8) return null;
      attempts.set(throttleKey, [...recent, now]);
      const actual = await derive(password, Buffer.from(known?.salt ?? "00000000000000000000000000000000", "hex"), 32);
      const expected = Buffer.from(known?.digest ?? "00".repeat(32), "hex");
      if (!timingSafeEqual(actual, expected) || !known) return null;
      attempts.delete(throttleKey);
      return email;
    },
    async sign(a, s) {
      return new SignJWT({ role: "authenticated", session_id: s })
        .setProtectedHeader({ alg: "ES256", kid: config.privateKey.kid })
        .setSubject(a).setIssuer("http://127.0.0.1:54321/auth/v1").setAudience("authenticated")
        .setIssuedAt().setExpirationTime("2h").sign(key);
    },
    randomUUID,
  };
}
