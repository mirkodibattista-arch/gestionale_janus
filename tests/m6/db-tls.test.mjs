import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connect, createServer } from "node:tls";
import { cloudDatabaseTls } from "../../backend/iscrizioni-m1/cloud-db-tls.mjs";

test("TLS del database Campus verifica la CA configurata e il nome del server", async t => {
  const directory = mkdtempSync(join(tmpdir(), "janus-db-tls-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const openssl = (...args) => execFileSync("openssl", args, { cwd: directory, stdio: "pipe" });
  openssl("req", "-x509", "-newkey", "rsa:2048", "-noenc", "-days", "1",
    "-subj", "/CN=JANUS TLS Test CA", "-addext", "basicConstraints=critical,CA:TRUE",
    "-addext", "keyUsage=critical,keyCertSign", "-keyout", "ca.key", "-out", "ca.pem");
  openssl("req", "-new", "-newkey", "rsa:2048", "-noenc",
    "-subj", "/CN=campus.example.test", "-keyout", "leaf.key", "-out", "leaf.csr");
  writeFileSync(join(directory, "leaf.ext"), "basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:campus.example.test\n");
  openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
    "-CAcreateserial", "-days", "1", "-extfile", "leaf.ext", "-out", "leaf.pem");
  const caFile = join(directory, "ca.pem");
  const ca = readFileSync(caFile, "utf8");
  const leaf = readFileSync(join(directory, "leaf.pem"), "utf8");
  const inline = { JANUS_CAMPUS_DATABASE_CA: ca };
  const file = { JANUS_CAMPUS_DATABASE_CA_FILE: caFile };
  const host = "campus.example.test";

  assert.deepEqual(cloudDatabaseTls(host, inline), cloudDatabaseTls(host, file));
  assert.throws(() => cloudDatabaseTls(host, { ...inline, ...file }), /una sola sorgente/);
  assert.throws(() => cloudDatabaseTls(host, { JANUS_CAMPUS_DATABASE_CA_FILE: join(directory, "missing") }), /non è leggibile/);
  assert.throws(() => cloudDatabaseTls(host, { JANUS_CAMPUS_DATABASE_CA: leaf }), /certificati CA/);
  assert.throws(() => cloudDatabaseTls(host, { JANUS_CAMPUS_DATABASE_CA: "" }), /certificati CA/);
  assert.throws(() => cloudDatabaseTls(host, { JANUS_CAMPUS_DATABASE_CA: ca + "-----BEGIN PRIVATE KEY-----" }), /certificati CA/);

  const server = createServer({
    key: readFileSync(join(directory, "leaf.key")),
    cert: leaf + ca,
  }, socket => socket.end());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const handshake = (hostname, env) => {
    const socket = connect({
      host: "127.0.0.1", port: server.address().port, ...cloudDatabaseTls(hostname, env),
    });
    return once(socket, "secureConnect").then(() => {
      const verified = socket.authorized;
      socket.end();
      return verified;
    });
  };
  assert.equal(await handshake(host, file), true);
  await assert.rejects(handshake(host, {}), { code: "SELF_SIGNED_CERT_IN_CHAIN" });
  await assert.rejects(handshake("altro.example.test", file), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
});
