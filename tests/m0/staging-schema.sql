-- Snapshot applicativo di janus-staging del 25 novembre 2026.
-- Usare con run-db.mjs su un cluster PostgreSQL 17 dedicato e vuoto.
-- Nessun record staging, password, hash di password o identità Auth reale.
SET search_path = pg_catalog, public;

CREATE ROLE anon NOLOGIN INHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE authenticated NOLOGIN INHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE authenticator LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE janus_orientation_edge LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 6;
CREATE ROLE janus_orientation_reader NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE service_role NOLOGIN INHERIT BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

GRANT anon TO authenticator WITH ADMIN false, INHERIT false, SET true;
GRANT authenticated TO authenticator WITH ADMIN false, INHERIT false, SET true;
GRANT service_role TO authenticator WITH ADMIN false, INHERIT false, SET true;
GRANT janus_orientation_reader TO janus_orientation_edge WITH ADMIN false, INHERIT false, SET true;

ALTER ROLE janus_orientation_edge SET default_transaction_read_only = 'on';
ALTER ROLE janus_orientation_edge SET statement_timeout = '3s';
ALTER ROLE janus_orientation_edge SET idle_in_transaction_session_timeout = '5s';

CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE SCHEMA janus_privato;
-- Proiezione di Auth per verificare le FK su PostgreSQL nativo.
CREATE TABLE auth.users (id uuid PRIMARY KEY);
REVOKE ALL ON SCHEMA auth, private, janus_privato FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO PUBLIC, postgres, anon, authenticated, service_role, janus_orientation_reader;
GRANT USAGE ON SCHEMA janus_privato TO janus_orientation_reader;

CREATE TABLE janus_privato.profili_aziendali (
  utente_id uuid NOT NULL,
  ruolo text NOT NULL,
  attivo boolean DEFAULT false NOT NULL,
  creato_il timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.referenti (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  nome text NOT NULL,
  cognome text NOT NULL,
  codice_fiscale text,
  email text,
  telefono text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.richieste_contatto (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  nome text NOT NULL,
  cognome text NOT NULL,
  email text NOT NULL,
  telefono text NOT NULL,
  indirizzo_interesse text,
  modalita_interesse text,
  messaggio text,
  informativa_letta boolean NOT NULL,
  versione_informativa text DEFAULT 'consultazione-v1'::text NOT NULL,
  consenso_marketing boolean DEFAULT false NOT NULL,
  stato text DEFAULT 'nuova'::text NOT NULL,
  ricevuta_il timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.studenti (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  codice text NOT NULL,
  nome text NOT NULL,
  cognome text NOT NULL,
  stato text DEFAULT 'attivo'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.studenti_dati_personali (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  studente_id uuid NOT NULL,
  data_nascita date,
  luogo_nascita text,
  codice_fiscale text,
  email text,
  telefono text,
  indirizzo text,
  comune text,
  provincia text,
  regione text,
  cap text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.studenti_referenti (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  studente_id uuid NOT NULL,
  referente_id uuid NOT NULL,
  relazione text NOT NULL,
  qualifiche text[] DEFAULT ARRAY['contatto'::text] NOT NULL,
  rappresentanza_verificata boolean DEFAULT false NOT NULL,
  rappresentanza_verificata_il timestamp with time zone,
  rappresentanza_verificata_da uuid,
  note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE janus_privato.profili_aziendali ADD CONSTRAINT profili_aziendali_pkey PRIMARY KEY (utente_id);
ALTER TABLE janus_privato.profili_aziendali ADD CONSTRAINT profili_aziendali_ruolo_check CHECK ((ruolo = ANY (ARRAY['Admin'::text, 'Supervisore'::text, 'Segreteria'::text, 'Didattica'::text, 'Amministrazione'::text, 'Tutor'::text, 'Audit'::text])));
ALTER TABLE public.referenti ADD CONSTRAINT referenti_codice_fiscale_check CHECK (((codice_fiscale IS NULL) OR ((codice_fiscale = upper(btrim(codice_fiscale))) AND (codice_fiscale ~ '^[A-Z0-9]{16}$'::text))));
ALTER TABLE public.referenti ADD CONSTRAINT referenti_cognome_check CHECK ((length(btrim(cognome)) > 0));
ALTER TABLE public.referenti ADD CONSTRAINT referenti_nome_check CHECK ((length(btrim(nome)) > 0));
ALTER TABLE public.referenti ADD CONSTRAINT referenti_pkey PRIMARY KEY (id);
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_cognome_check CHECK (((length(btrim(cognome)) >= 1) AND (length(btrim(cognome)) <= 80)));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_email_check CHECK (((length(email) <= 254) AND (email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'::text)));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_indirizzo_interesse_check CHECK (((indirizzo_interesse IS NULL) OR (length(indirizzo_interesse) <= 120)));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_informativa_letta_check CHECK ((informativa_letta = true));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_messaggio_check CHECK (((messaggio IS NULL) OR (length(messaggio) <= 1500)));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_modalita_interesse_check CHECK (((modalita_interesse IS NULL) OR (modalita_interesse = ANY (ARRAY['gold_experience'::text, 'gold_academy_live'::text, 'gold_digital'::text]))));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_nome_check CHECK (((length(btrim(nome)) >= 1) AND (length(btrim(nome)) <= 80)));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_pkey PRIMARY KEY (id);
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_stato_check CHECK ((stato = ANY (ARRAY['nuova'::text, 'contattata'::text, 'in_valutazione'::text, 'chiusa'::text])));
ALTER TABLE public.richieste_contatto ADD CONSTRAINT richieste_contatto_telefono_check CHECK (((length(telefono) >= 6) AND (length(telefono) <= 32)));
ALTER TABLE public.studenti ADD CONSTRAINT studenti_codice_key UNIQUE (codice);
ALTER TABLE public.studenti ADD CONSTRAINT studenti_cognome_check CHECK ((length(btrim(cognome)) > 0));
ALTER TABLE public.studenti ADD CONSTRAINT studenti_nome_check CHECK ((length(btrim(nome)) > 0));
ALTER TABLE public.studenti ADD CONSTRAINT studenti_pkey PRIMARY KEY (id);
ALTER TABLE public.studenti ADD CONSTRAINT studenti_stato_check CHECK ((stato = ANY (ARRAY['attivo'::text, 'sospeso'::text, 'concluso'::text, 'archiviato'::text])));
ALTER TABLE public.studenti_dati_personali ADD CONSTRAINT studenti_dati_personali_codice_fiscale_check CHECK (((codice_fiscale IS NULL) OR (codice_fiscale ~ '^[A-Z0-9]{16}$'::text)));
ALTER TABLE public.studenti_dati_personali ADD CONSTRAINT studenti_dati_personali_codice_fiscale_key UNIQUE (codice_fiscale);
ALTER TABLE public.studenti_dati_personali ADD CONSTRAINT studenti_dati_personali_pkey PRIMARY KEY (id);
ALTER TABLE public.studenti_dati_personali ADD CONSTRAINT studenti_dati_personali_studente_id_key UNIQUE (studente_id);
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_pkey PRIMARY KEY (id);
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_qualifiche_check CHECK (((cardinality(qualifiche) > 0) AND (qualifiche <@ ARRAY['contatto'::text, 'rappresentante_legale'::text, 'autorizzato_comunicazioni'::text, 'referente_amministrativo'::text])));
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_relazione_check CHECK ((relazione = ANY (ARRAY['madre'::text, 'padre'::text, 'tutore_legale'::text, 'affidatario'::text, 'altro_familiare'::text, 'altro'::text])));
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_univoco UNIQUE (studente_id, referente_id);
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_verifica_check CHECK ((((rappresentanza_verificata = false) AND (rappresentanza_verificata_il IS NULL) AND (rappresentanza_verificata_da IS NULL)) OR ((rappresentanza_verificata = true) AND ('rappresentante_legale'::text = ANY (qualifiche)) AND (rappresentanza_verificata_il IS NOT NULL) AND (rappresentanza_verificata_da IS NOT NULL))));
ALTER TABLE janus_privato.profili_aziendali ADD CONSTRAINT profili_aziendali_utente_id_fkey FOREIGN KEY (utente_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.studenti_dati_personali ADD CONSTRAINT studenti_dati_personali_studente_id_fkey FOREIGN KEY (studente_id) REFERENCES public.studenti(id);
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_referente_fk FOREIGN KEY (referente_id) REFERENCES public.referenti(id) ON DELETE RESTRICT;
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_studente_fk FOREIGN KEY (studente_id) REFERENCES public.studenti(id) ON DELETE CASCADE;
ALTER TABLE public.studenti_referenti ADD CONSTRAINT studenti_referenti_verificatore_fk FOREIGN KEY (rappresentanza_verificata_da) REFERENCES auth.users(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX referenti_codice_fiscale_uidx ON public.referenti USING btree (codice_fiscale) WHERE (codice_fiscale IS NOT NULL);
CREATE INDEX referenti_nome_cognome_idx ON public.referenti USING btree (lower(cognome), lower(nome));
CREATE INDEX richieste_contatto_ricevuta_il_idx ON public.richieste_contatto USING btree (ricevuta_il DESC);
CREATE INDEX richieste_contatto_stato_ricevuta_idx ON public.richieste_contatto USING btree (stato, ricevuta_il DESC);
CREATE INDEX studenti_dati_personali_studente_id_fk_idx ON public.studenti_dati_personali USING btree (studente_id);
CREATE INDEX studenti_referenti_referente_id_idx ON public.studenti_referenti USING btree (referente_id);

COMMENT ON TABLE public.referenti IS 'Anagrafica condivisa dei referenti degli studenti JANUS';
COMMENT ON TABLE public.studenti_referenti IS 'Associazione tra studenti e referenti, con qualifiche e verifica della rappresentanza legale';
COMMENT ON TABLE public.richieste_contatto IS 'Richieste pubbliche di orientamento/preventivo; non costituiscono iscrizioni ufficiali.';
COMMENT ON COLUMN public.richieste_contatto.versione_informativa IS 'Identificativo della versione del testo informativo mostrato nel form.';

ALTER TABLE janus_privato.profili_aziendali ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referenti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.richieste_contatto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studenti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studenti_dati_personali ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studenti_referenti ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.janus_set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION private.janus_set_updated_at() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC;

CREATE TRIGGER referenti_set_updated_at BEFORE UPDATE ON public.referenti FOR EACH ROW EXECUTE FUNCTION private.janus_set_updated_at();
CREATE TRIGGER studenti_set_updated_at BEFORE UPDATE ON public.studenti FOR EACH ROW EXECUTE FUNCTION private.janus_set_updated_at();
CREATE TRIGGER studenti_dati_personali_set_updated_at BEFORE UPDATE ON public.studenti_dati_personali FOR EACH ROW EXECUTE FUNCTION private.janus_set_updated_at();
CREATE TRIGGER studenti_referenti_set_updated_at BEFORE UPDATE ON public.studenti_referenti FOR EACH ROW EXECUTE FUNCTION private.janus_set_updated_at();

CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION public.rls_auto_enable();

CREATE POLICY janus_orientation_reader_profili ON janus_privato.profili_aziendali
  AS PERMISSIVE FOR SELECT TO janus_orientation_reader USING (true);
CREATE POLICY janus_orientation_reader_richieste ON public.richieste_contatto
  AS PERMISSIVE FOR SELECT TO janus_orientation_reader USING (true);

GRANT SELECT (attivo, ruolo, utente_id)
  ON janus_privato.profili_aziendali TO janus_orientation_reader;
GRANT SELECT (cognome, email, id, indirizzo_interesse, messaggio, modalita_interesse, nome, ricevuta_il, stato, telefono)
  ON public.richieste_contatto TO janus_orientation_reader;
GRANT INSERT (cognome, consenso_marketing, email, indirizzo_interesse, informativa_letta, messaggio, modalita_interesse, nome, telefono, versione_informativa)
  ON public.richieste_contatto TO service_role;
