import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");
const stages = [
  ["m1-local/001_pratiche", "janus_iscrizioni"],
  ["m2-local/002_catalogo_validazioni", "janus_catalogo"],
  ["m3-local/003_economia", "janus_economia"],
  ["m4-local/004_attivazione", "janus_attivazione"],
  ["m5-local/005_campus", "janus_campus_locale"],
];

function replace(sql, anchor, next = "") {
  if (typeof anchor === "string" ? sql.split(anchor).length !== 2 : !anchor.test(sql)) {
    throw new Error("Sorgente SQL M5 inattesa. Rivedere l’adattamento: " + anchor);
  }
  return sql.replace(anchor, next);
}

const preflight = `
DO $$
BEGIN
  IF current_user <> 'postgres' OR current_database() <> 'postgres'
     OR current_setting('server_version_num')::int < 170000
     OR to_regclass('auth.users') IS NULL OR to_regclass('auth.sessions') IS NULL
     OR NOT has_table_privilege(current_user,'auth.sessions','SELECT')
     OR to_regnamespace('janus_privato') IS NOT NULL
     OR to_regclass('public.studenti') IS NOT NULL
     OR EXISTS (SELECT FROM pg_roles WHERE rolname = 'janus_m1_gateway')
  THEN RAISE EXCEPTION 'Serve il nuovo progetto Campus vuoto con PostgreSQL 17+ e Supabase Auth'; END IF;
END $$;
`;

export async function campusSchema() {
  const base = await read("tests/m0/staging-schema.sql");
  let m0 = replace(base, /^[\s\S]+?(?=CREATE SCHEMA private;)/, "SET LOCAL search_path = pg_catalog, public;\n");
  m0 = replace(m0, /-- Proiezione di Auth[^\n]*\nCREATE TABLE auth\.users[^\n]*\n/);
  m0 = replace(m0, "REVOKE ALL ON SCHEMA auth, private, janus_privato FROM PUBLIC;", "REVOKE ALL ON SCHEMA private, janus_privato FROM PUBLIC, anon, authenticated, service_role;");
  m0 = replace(m0, /REVOKE ALL ON SCHEMA public[^\n]+\nGRANT USAGE ON SCHEMA public[^\n]+\nGRANT USAGE ON SCHEMA janus_privato TO janus_orientation_reader;\n/);
  m0 = replace(m0, /CREATE OR REPLACE FUNCTION public\.rls_auto_enable\(\)[\s\S]+?(?=CREATE TRIGGER referenti_set_updated_at)/);
  m0 = replace(m0, /CREATE EVENT TRIGGER ensure_rls[\s\S]+$/, `
REVOKE ALL ON janus_privato.profili_aziendali, public.referenti, public.richieste_contatto,
  public.studenti, public.studenti_dati_personali, public.studenti_referenti
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.janus_set_updated_at() FROM anon, authenticated, service_role;
`);

  const statements = [preflight, m0, await read("supabase/campus-staging/sessioni.sql")];
  for (const [index, [path, schema]] of stages.entries()) {
    const role = `janus_m${index + 1}_exec`;
    let sql = await read(`supabase/${path}.sql`);
    sql = replace(sql, /^[\s\S]*?\bBEGIN;\s*DO \$\$[\s\S]+?\$\$;\s*/, "");
    sql = replace(sql, /\bCOMMIT;\s*$/);
    sql = replace(sql, `CREATE SCHEMA ${schema};`, `
GRANT ${role} TO postgres WITH INHERIT TRUE, SET TRUE;
CREATE SCHEMA ${schema};
GRANT CREATE ON SCHEMA ${schema} TO ${role};
GRANT USAGE ON SCHEMA janus_sessioni TO ${role};
GRANT EXECUTE ON FUNCTION janus_sessioni.autorizzata(uuid,uuid,text) TO ${role};
`);
    sql = replace(sql, /^GRANT USAGE ON SCHEMA .*\bauth\b.* TO janus_m\d_exec;$/m,
      line => line.replace(/auth,\s*|,\s*auth(?= TO)/, ""));
    sql = sql.replaceAll("auth.sessions", "janus_sessioni.sessioni");
    if (index === 4) {
      sql = replace(sql, /CREATE FUNCTION janus_campus_locale\.sessione\(email_account text,s uuid\)[\s\S]*?(?=CREATE FUNCTION janus_campus_locale\.incaricato)/);
      sql = replace(sql, /CREATE POLICY m5_sessione_insert[\s\S]+?(?=GRANT SELECT\(utente_id,ruolo,attivo\))/);
      sql = replace(sql, /, INSERT\(id,user_id,not_after\),DELETE/);
      sql = replace(sql, /  IF op='esci' THEN DELETE FROM janus_sessioni\.sessioni[^\n]+\n/);
      sql = replace(sql, "ALTER FUNCTION janus_campus_locale.sessione(text,uuid) OWNER TO janus_m5_exec;\n");
      sql = replace(sql, "janus_campus_locale.sessione(text,uuid),");
      sql = replace(sql, "@janus-local[.]test", "@janus-campus[.]test");
    }
    statements.push(sql, `
CREATE POLICY ${role}_sessione_attiva ON janus_sessioni.sessioni
  AS RESTRICTIVE FOR SELECT TO ${role}
  USING (janus_sessioni.autorizzata(user_id,id,livello));
REVOKE CREATE ON SCHEMA ${schema} FROM ${role};
`);
  }

  return statements.join("\n") + `
GRANT USAGE ON SCHEMA janus_sessioni TO janus_m1_gateway;
GRANT EXECUTE ON FUNCTION janus_sessioni.pronta(), janus_sessioni.ruolo(uuid,uuid),
  janus_sessioni.registra(uuid,uuid,timestamptz,text), janus_sessioni.revoca(uuid,uuid)
  TO janus_m1_gateway;
REVOKE ALL ON ALL TABLES IN SCHEMA janus_sessioni FROM janus_m1_gateway;
`;
}

if (process.argv[1] && import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1]).href) {
  process.stdout.write("BEGIN;\n" + await campusSchema() + "\nCOMMIT;\n");
}
