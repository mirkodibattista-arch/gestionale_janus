-- M1, migrazione locale da applicare dopo la baseline riprodotta M0.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'janus_m0'
     OR current_setting('janus.m1_local', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'M1 richiede il cluster di collaudo locale janus_m0';
  END IF;
END
$$;

CREATE ROLE janus_m1_exec NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE janus_m1_gateway LOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 8;
ALTER ROLE janus_m1_gateway SET statement_timeout = '5s';
ALTER ROLE janus_m1_gateway SET idle_in_transaction_session_timeout = '5s';

CREATE SCHEMA janus_iscrizioni;
REVOKE ALL ON SCHEMA janus_iscrizioni FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA janus_iscrizioni TO janus_m1_exec, janus_m1_gateway;

CREATE FUNCTION janus_iscrizioni.dati_validi(dati jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF dati IS NULL OR jsonb_typeof(dati) <> 'object' OR octet_length(dati::text) > 4096 THEN
    RETURN false;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM jsonb_each(dati) AS f(chiave, valore)
    WHERE jsonb_typeof(valore) <> 'string'
      OR char_length(valore #>> '{}') > CASE chiave
        WHEN 'nome' THEN 80 WHEN 'cognome' THEN 80 WHEN 'email' THEN 254 WHEN 'telefono' THEN 32
        WHEN 'data_nascita' THEN 10 WHEN 'comune_residenza' THEN 120 WHEN 'provincia_residenza' THEN 2
        WHEN 'indirizzo_interesse' THEN 120 WHEN 'modalita_interesse' THEN 40 ELSE -1 END
  );
END
$$;

CREATE TABLE janus_iscrizioni.domande (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codice bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  stato text NOT NULL DEFAULT 'bozza' CHECK (stato = 'bozza'),
  creata_da uuid NOT NULL REFERENCES auth.users(id),
  assegnata_a uuid REFERENCES auth.users(id),
  richiesta_id uuid UNIQUE REFERENCES public.richieste_contatto(id),
  studente_id uuid REFERENCES public.studenti(id),
  origine text NOT NULL CHECK (origine IN ('manuale', 'orientamento')),
  dati_origine jsonb NOT NULL DEFAULT '{}' CHECK (janus_iscrizioni.dati_validi(dati_origine)),
  versione integer NOT NULL DEFAULT 1 CHECK (versione > 0),
  aggiornata_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  creata_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK ((origine = 'orientamento') = (richiesta_id IS NOT NULL)),
  CHECK (origine <> 'manuale' OR dati_origine = '{}'::jsonb)
);
CREATE INDEX domande_perimetro_idx ON janus_iscrizioni.domande (assegnata_a, codice DESC);
CREATE INDEX domande_studente_idx ON janus_iscrizioni.domande (studente_id) WHERE studente_id IS NOT NULL;

CREATE TABLE janus_iscrizioni.bozze (
  domanda_id uuid PRIMARY KEY REFERENCES janus_iscrizioni.domande(id),
  dati jsonb NOT NULL CHECK (janus_iscrizioni.dati_validi(dati))
);
CREATE TABLE janus_iscrizioni.revisioni (
  domanda_id uuid NOT NULL REFERENCES janus_iscrizioni.domande(id),
  numero integer NOT NULL CHECK (numero > 0),
  versione_bozza integer NOT NULL CHECK (versione_bozza > 0),
  schema_dati smallint NOT NULL DEFAULT 1 CHECK (schema_dati = 1),
  dati jsonb NOT NULL CHECK (janus_iscrizioni.dati_validi(dati)),
  studente_id uuid REFERENCES public.studenti(id),
  congelata_da uuid NOT NULL REFERENCES auth.users(id),
  congelata_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (domanda_id, numero),
  UNIQUE (domanda_id, versione_bozza)
);
CREATE TABLE janus_iscrizioni.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domanda_id uuid NOT NULL REFERENCES janus_iscrizioni.domande(id),
  attore_id uuid NOT NULL REFERENCES auth.users(id),
  azione text NOT NULL CHECK (azione IN ('creazione', 'conversione', 'salvataggio', 'congelamento',
    'assegnazione', 'collegamento', 'lettura_dettaglio', 'lettura_revisione', 'lettura_audit')),
  versione integer NOT NULL CHECK (versione > 0),
  revisione integer,
  assegnazione_precedente uuid REFERENCES auth.users(id),
  assegnazione_successiva uuid REFERENCES auth.users(id),
  avvenuta_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY (domanda_id, revisione) REFERENCES janus_iscrizioni.revisioni(domanda_id, numero),
  CHECK (azione IN ('congelamento', 'lettura_revisione') OR revisione IS NULL),
  CHECK (azione = 'assegnazione' OR (assegnazione_precedente IS NULL AND assegnazione_successiva IS NULL))
);
CREATE INDEX audit_domanda_idx ON janus_iscrizioni.audit (domanda_id, id DESC);

CREATE FUNCTION janus_iscrizioni.blocca_storico() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'storico_immutabile';
END
$$;
CREATE TRIGGER revisioni_immutabili BEFORE UPDATE OR DELETE OR TRUNCATE ON janus_iscrizioni.revisioni
FOR EACH STATEMENT EXECUTE FUNCTION janus_iscrizioni.blocca_storico();
CREATE TRIGGER audit_immutabile BEFORE UPDATE OR DELETE OR TRUNCATE ON janus_iscrizioni.audit
FOR EACH STATEMENT EXECUTE FUNCTION janus_iscrizioni.blocca_storico();

CREATE FUNCTION janus_iscrizioni.attore() RETURNS uuid
LANGUAGE sql STABLE SET search_path = ''
RETURN nullif(current_setting('janus_m1.attore', true), '')::uuid;
CREATE FUNCTION janus_iscrizioni.ruolo() RETURNS text
LANGUAGE sql STABLE SET search_path = ''
RETURN nullif(current_setting('janus_m1.ruolo', true), '');

ALTER TABLE janus_iscrizioni.domande ENABLE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.bozze ENABLE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.revisioni ENABLE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.domande FORCE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.bozze FORCE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.revisioni FORCE ROW LEVEL SECURITY;
ALTER TABLE janus_iscrizioni.audit FORCE ROW LEVEL SECURITY;
CREATE POLICY domande_lettura ON janus_iscrizioni.domande FOR SELECT TO janus_m1_exec USING (
  janus_iscrizioni.ruolo() = 'Admin' OR (
    janus_iscrizioni.ruolo() = 'Segreteria' AND (assegnata_a IS NULL OR assegnata_a = janus_iscrizioni.attore())
  )
);
CREATE POLICY domande_creazione ON janus_iscrizioni.domande FOR INSERT TO janus_m1_exec WITH CHECK (
  janus_iscrizioni.ruolo() = 'Segreteria' AND creata_da = janus_iscrizioni.attore() AND assegnata_a = creata_da
);
CREATE POLICY domande_modifica ON janus_iscrizioni.domande FOR UPDATE TO janus_m1_exec
USING (janus_iscrizioni.ruolo() = 'Admin' OR (janus_iscrizioni.ruolo() = 'Segreteria' AND assegnata_a = janus_iscrizioni.attore()))
WITH CHECK (janus_iscrizioni.ruolo() = 'Admin' OR (janus_iscrizioni.ruolo() = 'Segreteria' AND assegnata_a = janus_iscrizioni.attore()));
CREATE POLICY bozze_lettura ON janus_iscrizioni.bozze FOR SELECT TO janus_m1_exec USING (
  EXISTS (SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id
    AND (janus_iscrizioni.ruolo() = 'Admin' OR d.assegnata_a = janus_iscrizioni.attore()))
);
CREATE POLICY bozze_scrittura ON janus_iscrizioni.bozze FOR ALL TO janus_m1_exec
USING (janus_iscrizioni.ruolo() = 'Segreteria' AND EXISTS (
  SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id AND d.assegnata_a = janus_iscrizioni.attore()
))
WITH CHECK (janus_iscrizioni.ruolo() = 'Segreteria' AND EXISTS (
  SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id AND d.assegnata_a = janus_iscrizioni.attore()
));
CREATE POLICY revisioni_lettura ON janus_iscrizioni.revisioni FOR SELECT TO janus_m1_exec USING (
  EXISTS (SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id
    AND (janus_iscrizioni.ruolo() = 'Admin' OR d.assegnata_a = janus_iscrizioni.attore()))
);
CREATE POLICY revisioni_inserimento ON janus_iscrizioni.revisioni FOR INSERT TO janus_m1_exec WITH CHECK (
  janus_iscrizioni.ruolo() = 'Segreteria' AND congelata_da = janus_iscrizioni.attore() AND EXISTS (
    SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id AND d.assegnata_a = janus_iscrizioni.attore()
  )
);
CREATE POLICY audit_lettura ON janus_iscrizioni.audit FOR SELECT TO janus_m1_exec
USING (janus_iscrizioni.ruolo() = 'Admin');
CREATE POLICY audit_inserimento ON janus_iscrizioni.audit FOR INSERT TO janus_m1_exec WITH CHECK (
  attore_id = janus_iscrizioni.attore() AND EXISTS (
    SELECT 1 FROM janus_iscrizioni.domande d WHERE d.id = domanda_id
      AND (janus_iscrizioni.ruolo() = 'Admin' OR d.assegnata_a = janus_iscrizioni.attore())
  )
);

REVOKE ALL ON ALL TABLES IN SCHEMA janus_iscrizioni FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA janus_iscrizioni FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT SELECT ON janus_iscrizioni.domande, janus_iscrizioni.bozze, janus_iscrizioni.revisioni, janus_iscrizioni.audit TO janus_m1_exec;
GRANT INSERT (creata_da, assegnata_a, richiesta_id, origine, dati_origine)
  ON janus_iscrizioni.domande TO janus_m1_exec;
GRANT UPDATE (assegnata_a, studente_id, versione, aggiornata_il) ON janus_iscrizioni.domande TO janus_m1_exec;
GRANT INSERT ON janus_iscrizioni.bozze, janus_iscrizioni.revisioni, janus_iscrizioni.audit TO janus_m1_exec;
GRANT UPDATE (dati) ON janus_iscrizioni.bozze TO janus_m1_exec;

GRANT USAGE ON SCHEMA auth, janus_privato, public TO janus_m1_exec;
GRANT SELECT (id, user_id, not_after) ON auth.sessions TO janus_m1_exec;
CREATE POLICY m1_sessione_corrente ON auth.sessions FOR SELECT TO janus_m1_exec USING (
  user_id = janus_iscrizioni.attore()
  AND id = nullif(current_setting('janus_m1.sessione', true), '')::uuid
);
GRANT SELECT (utente_id, ruolo, attivo), UPDATE (attivo)
  ON janus_privato.profili_aziendali TO janus_m1_exec;
CREATE POLICY m1_profili_lettura ON janus_privato.profili_aziendali FOR SELECT TO janus_m1_exec USING (true);
-- SELECT FOR SHARE richiede un privilegio UPDATE. WITH CHECK false nega la mutazione del profilo.
CREATE POLICY m1_profili_solo_lock ON janus_privato.profili_aziendali FOR UPDATE TO janus_m1_exec
USING (true) WITH CHECK (false);
GRANT SELECT (id, nome, cognome, email, telefono, indirizzo_interesse, modalita_interesse, stato)
  ON public.richieste_contatto TO janus_m1_exec;
CREATE POLICY m1_origine_lettura ON public.richieste_contatto FOR SELECT TO janus_m1_exec
USING (janus_iscrizioni.ruolo() = 'Segreteria');


CREATE FUNCTION janus_iscrizioni.riepilogo(d janus_iscrizioni.domande) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = ''
RETURN jsonb_build_object('id', d.id, 'codice', 'M1-' || d.codice, 'progressivo', d.codice::text,
  'stato', d.stato, 'origine', d.origine, 'versione', d.versione, 'aggiornata_il', d.aggiornata_il,
  'assegnata_a', d.assegnata_a);

CREATE FUNCTION janus_iscrizioni.registra(d janus_iscrizioni.domande, evento text,
  rev integer DEFAULT NULL, precedente uuid DEFAULT NULL) RETURNS void
LANGUAGE sql SET search_path = ''
AS $$
  INSERT INTO janus_iscrizioni.audit (domanda_id, attore_id, azione, versione, revisione,
      assegnazione_precedente, assegnazione_successiva)
  VALUES (d.id, janus_iscrizioni.attore(), evento, d.versione, rev, precedente,
          CASE WHEN evento = 'assegnazione' THEN d.assegnata_a END)
$$;

CREATE FUNCTION janus_iscrizioni.crea(richiesta uuid, contenuto jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  d janus_iscrizioni.domande;
  fonte jsonb := '{}'::jsonb;
BEGIN
  IF richiesta IS NOT NULL THEN
    SELECT * INTO d FROM janus_iscrizioni.domande
      WHERE richiesta_id = richiesta FOR SHARE;
    IF FOUND THEN
      IF d.assegnata_a IS DISTINCT FROM janus_iscrizioni.attore() THEN
        RAISE no_data_found USING MESSAGE = 'pratica_non_disponibile';
      END IF;
      RETURN janus_iscrizioni.riepilogo(d);
    END IF;
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'nome', r.nome, 'cognome', r.cognome, 'email', r.email, 'telefono', r.telefono,
      'indirizzo_interesse', r.indirizzo_interesse, 'modalita_interesse', r.modalita_interesse
    )) INTO fonte FROM public.richieste_contatto r
    WHERE r.id = richiesta AND r.stato IN ('nuova', 'contattata', 'in_valutazione');
    IF NOT FOUND THEN RAISE no_data_found USING MESSAGE = 'pratica_non_disponibile'; END IF;
    contenuto := fonte;
  END IF;

  IF NOT janus_iscrizioni.dati_validi(contenuto) THEN
    RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido';
  END IF;
  INSERT INTO janus_iscrizioni.domande (creata_da, assegnata_a, richiesta_id, origine, dati_origine)
  VALUES (janus_iscrizioni.attore(), janus_iscrizioni.attore(), richiesta,
    CASE WHEN richiesta IS NULL THEN 'manuale' ELSE 'orientamento' END, fonte)
  ON CONFLICT (richiesta_id) DO NOTHING RETURNING * INTO d;

  IF NOT FOUND THEN
    -- A READ COMMITTED la rilettura avviene dopo il commit del vincitore.
    SELECT * INTO d FROM janus_iscrizioni.domande
      WHERE richiesta_id = richiesta AND assegnata_a = janus_iscrizioni.attore() FOR SHARE;
    IF NOT FOUND THEN RAISE no_data_found USING MESSAGE = 'pratica_non_disponibile'; END IF;
    RETURN janus_iscrizioni.riepilogo(d);
  END IF;

  INSERT INTO janus_iscrizioni.bozze (domanda_id, dati) VALUES (d.id, contenuto);
  PERFORM janus_iscrizioni.registra(d, CASE WHEN richiesta IS NULL THEN 'creazione' ELSE 'conversione' END);
  RETURN janus_iscrizioni.riepilogo(d);
END
$$;

CREATE FUNCTION janus_iscrizioni.esegui(p_attore uuid, p_sessione uuid, azione text, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ruolo_corrente text;
  d janus_iscrizioni.domande;
  chiavi text[];
  identificativo uuid;
  assegnazione_precedente uuid;
  versione_attesa integer;
  numero_revisione integer;
  risposta jsonb;
BEGIN
  -- I valori dell'attore e della sessione provengono dal JWT verificato dal gateway.
  PERFORM set_config('janus_m1.attore', coalesce(p_attore::text, ''), true);
  PERFORM set_config('janus_m1.sessione', coalesce(p_sessione::text, ''), true);
  IF NOT EXISTS (SELECT 1 FROM auth.sessions s
    WHERE s.id = p_sessione AND s.user_id = p_attore
      AND (s.not_after IS NULL OR s.not_after > statement_timestamp())) THEN
    RAISE invalid_authorization_specification USING MESSAGE = 'sessione_non_valida';
  END IF;
  SELECT pa.ruolo INTO ruolo_corrente FROM janus_privato.profili_aziendali pa
    WHERE pa.utente_id = p_attore AND pa.attivo FOR SHARE;
  IF NOT FOUND OR ruolo_corrente NOT IN ('Admin', 'Segreteria') THEN
    RAISE insufficient_privilege USING MESSAGE = 'accesso_negato';
  END IF;
  PERFORM set_config('janus_m1.ruolo', ruolo_corrente, true);

  chiavi := CASE azione
    WHEN 'crea' THEN ARRAY['dati']
    WHEN 'converti' THEN ARRAY['richiesta_id']
    WHEN 'elenco' THEN ARRAY['prima_di']
    WHEN 'dettaglio' THEN ARRAY['id']
    WHEN 'salva' THEN ARRAY['id', 'versione', 'dati']
    WHEN 'congela' THEN ARRAY['id', 'versione']
    WHEN 'revisioni' THEN ARRAY['id', 'prima_di']
    WHEN 'revisione' THEN ARRAY['id', 'numero']
    WHEN 'assegna' THEN ARRAY['id', 'versione', 'assegnata_a']
    WHEN 'collega' THEN ARRAY['id', 'versione', 'studente_id']
    WHEN 'audit' THEN ARRAY['id', 'prima_di']
  END;
  IF chiavi IS NULL OR p IS NULL OR jsonb_typeof(p) <> 'object' OR octet_length(p::text) > 8192 THEN
    RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p) AS k WHERE k <> ALL(chiavi)) THEN
    RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido';
  END IF;
  IF ((azione IN ('crea', 'converti', 'salva', 'congela') AND ruolo_corrente <> 'Segreteria')
     OR (azione IN ('assegna', 'collega', 'audit') AND ruolo_corrente <> 'Admin')) THEN
    RAISE insufficient_privilege USING MESSAGE = 'accesso_negato';
  END IF;

  IF azione = 'crea' THEN
    RETURN janus_iscrizioni.crea(NULL, coalesce(p->'dati', '{}'::jsonb));
  ELSIF azione = 'converti' THEN
    identificativo := (p->>'richiesta_id')::uuid;
    IF identificativo IS NULL THEN RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido'; END IF;
    RETURN janus_iscrizioni.crea(identificativo, NULL);
  ELSIF azione = 'elenco' THEN
    SELECT coalesce(jsonb_agg(janus_iscrizioni.riepilogo(l) ORDER BY l.codice DESC), '[]'::jsonb)
      INTO risposta FROM (
        SELECT * FROM janus_iscrizioni.domande
        WHERE codice < coalesce((p->>'prima_di')::bigint, 9223372036854775807)
        ORDER BY codice DESC LIMIT 50
      ) l;
    RETURN risposta;
  END IF;

  identificativo := (p->>'id')::uuid;
  IF identificativo IS NULL THEN RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido'; END IF;
  IF azione IN ('salva', 'congela', 'assegna', 'collega') THEN
    SELECT * INTO d FROM janus_iscrizioni.domande WHERE id = identificativo FOR UPDATE;
  ELSE
    SELECT * INTO d FROM janus_iscrizioni.domande WHERE id = identificativo FOR SHARE;
  END IF;
  IF NOT FOUND OR (ruolo_corrente = 'Segreteria' AND d.assegnata_a IS DISTINCT FROM p_attore) THEN
    RAISE no_data_found USING MESSAGE = 'pratica_non_disponibile';
  END IF;

  IF azione = 'dettaglio' THEN
    SELECT b.dati INTO risposta FROM janus_iscrizioni.bozze b WHERE b.domanda_id = d.id;
    PERFORM janus_iscrizioni.registra(d, 'lettura_dettaglio');
    RETURN janus_iscrizioni.riepilogo(d) || jsonb_build_object(
      'dati', risposta, 'studente_id', d.studente_id, 'provenienza',
      CASE WHEN d.richiesta_id IS NOT NULL THEN jsonb_build_object(
        'richiesta_id', d.richiesta_id, 'dati_importati', d.dati_origine, 'verificato', false) END);
  ELSIF azione = 'revisioni' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.numero DESC), '[]'::jsonb) INTO risposta FROM (
      SELECT numero, versione_bozza, schema_dati, congelata_il FROM janus_iscrizioni.revisioni
      WHERE domanda_id = d.id AND numero < coalesce((p->>'prima_di')::integer, 2147483647)
      ORDER BY numero DESC LIMIT 50
    ) r;
    RETURN risposta;
  ELSIF azione = 'revisione' THEN
    numero_revisione := (p->>'numero')::integer;
    SELECT to_jsonb(r) - 'congelata_da' INTO risposta FROM janus_iscrizioni.revisioni r
      WHERE r.domanda_id = d.id AND r.numero = numero_revisione;
    IF NOT FOUND THEN RAISE no_data_found USING MESSAGE = 'pratica_non_disponibile'; END IF;
    PERFORM janus_iscrizioni.registra(d, 'lettura_revisione', numero_revisione);
    RETURN risposta;
  ELSIF azione = 'audit' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id DESC), '[]'::jsonb) INTO risposta FROM (
      SELECT * FROM janus_iscrizioni.audit
      WHERE domanda_id = d.id AND id < coalesce((p->>'prima_di')::bigint, 9223372036854775807)
      ORDER BY id DESC LIMIT 50
    ) a;
    PERFORM janus_iscrizioni.registra(d, 'lettura_audit');
    RETURN risposta;
  END IF;

  versione_attesa := (p->>'versione')::integer;
  IF versione_attesa IS NULL OR versione_attesa < 1 THEN
    RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido';
  END IF;
  IF versione_attesa <> d.versione THEN RAISE serialization_failure USING MESSAGE = 'versione_superata'; END IF;
  assegnazione_precedente := d.assegnata_a;

  CASE azione
    WHEN 'salva' THEN
      IF NOT janus_iscrizioni.dati_validi(p->'dati') THEN
        RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido';
      END IF;
      UPDATE janus_iscrizioni.bozze SET dati = p->'dati' WHERE domanda_id = d.id;
    WHEN 'congela' THEN
      SELECT coalesce(max(numero), 0) + 1 INTO numero_revisione FROM janus_iscrizioni.revisioni WHERE domanda_id = d.id;
      INSERT INTO janus_iscrizioni.revisioni (domanda_id, numero, versione_bozza, dati, studente_id, congelata_da)
      SELECT d.id, numero_revisione, d.versione, b.dati, d.studente_id, p_attore
      FROM janus_iscrizioni.bozze b WHERE b.domanda_id = d.id;
    WHEN 'assegna' THEN
      IF NOT (p ? 'assegnata_a') THEN RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido'; END IF;
      d.assegnata_a := (p->>'assegnata_a')::uuid;
      IF d.assegnata_a IS NOT NULL THEN
        PERFORM 1 FROM janus_privato.profili_aziendali pa
          WHERE pa.utente_id = d.assegnata_a AND pa.attivo AND pa.ruolo = 'Segreteria' FOR SHARE;
        IF NOT FOUND THEN RAISE invalid_parameter_value USING MESSAGE = 'destinatario_non_valido'; END IF;
      END IF;
    WHEN 'collega' THEN
      IF NOT (p ? 'studente_id') THEN RAISE invalid_parameter_value USING MESSAGE = 'input_non_valido'; END IF;
      d.studente_id := (p->>'studente_id')::uuid;
  END CASE;

  UPDATE janus_iscrizioni.domande SET assegnata_a = d.assegnata_a, studente_id = d.studente_id,
    aggiornata_il = statement_timestamp(), versione = versione + 1 WHERE id = d.id RETURNING * INTO d;
  PERFORM janus_iscrizioni.registra(d, CASE azione
    WHEN 'salva' THEN 'salvataggio' WHEN 'congela' THEN 'congelamento'
    WHEN 'assegna' THEN 'assegnazione' WHEN 'collega' THEN 'collegamento' END,
    numero_revisione, CASE WHEN azione = 'assegna' THEN assegnazione_precedente END);
  RETURN janus_iscrizioni.riepilogo(d) || CASE WHEN numero_revisione IS NOT NULL
    THEN jsonb_build_object('revisione', numero_revisione) ELSE '{}'::jsonb END;
END
$$;

ALTER FUNCTION janus_iscrizioni.esegui(uuid, uuid, text, jsonb) OWNER TO janus_m1_exec;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_iscrizioni FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_iscrizioni TO janus_m1_exec;
GRANT EXECUTE ON FUNCTION janus_iscrizioni.esegui(uuid, uuid, text, jsonb) TO janus_m1_gateway;
COMMIT;
