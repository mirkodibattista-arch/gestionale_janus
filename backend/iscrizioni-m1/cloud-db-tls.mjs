import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";

export function cloudDatabaseTls(hostname, env) {
  const inline = env.JANUS_CAMPUS_DATABASE_CA;
  const file = env.JANUS_CAMPUS_DATABASE_CA_FILE;
  const options = { rejectUnauthorized: true, servername: hostname };

  if (inline !== undefined && file !== undefined) {
    throw new Error("Configurare una sola sorgente per la CA del database Campus.");
  }
  if (inline === undefined && file === undefined) return options;

  let pem;
  try {
    pem = file === undefined ? inline : readFileSync(file, "utf8");
  } catch {
    throw new Error("Il file della CA del database Campus non è leggibile.");
  }

  const block = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
  const certificates = pem.match(block);
  try {
    if (!certificates || pem.replace(block, "").trim() ||
        !certificates.every(certificate => new X509Certificate(certificate).ca)) throw new Error();
  } catch {
    throw new Error("La CA del database Campus deve contenere solo certificati CA in formato PEM.");
  }

  return { ...options, ca: certificates };
}
