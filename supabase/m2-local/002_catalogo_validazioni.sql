BEGIN;
DO $$
BEGIN
  IF current_database() <> 'janus_m0' OR current_setting('janus.m2_local', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'M2 richiede la base di collaudo locale janus_m0';
  END IF;
END
$$;
CREATE ROLE janus_m2_exec NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA janus_catalogo;
REVOKE ALL ON SCHEMA janus_catalogo FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA janus_catalogo TO janus_m2_exec, janus_m1_gateway;
GRANT USAGE ON SCHEMA janus_iscrizioni, janus_privato, auth TO janus_m2_exec;

CREATE TYPE janus_catalogo.applicabilita AS ENUM ('richiesto','non_richiesto','non_configurato');
CREATE TABLE janus_catalogo.indirizzi (
  codice text NOT NULL, versione int NOT NULL DEFAULT 1 CHECK (versione > 0),
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  PRIMARY KEY (codice, versione)
);
CREATE TABLE janus_catalogo.articolazioni (
  codice text NOT NULL, versione int NOT NULL DEFAULT 1 CHECK (versione > 0),
  indirizzo text NOT NULL, versione_indirizzo int NOT NULL,
  nome text NOT NULL CHECK (btrim(nome) <> ''),
  tipo text NOT NULL CHECK (tipo IN ('articolazione','variante','candidata')),
  PRIMARY KEY (codice, versione), UNIQUE (codice, versione, indirizzo, versione_indirizzo),
  FOREIGN KEY (indirizzo, versione_indirizzo) REFERENCES janus_catalogo.indirizzi,
  CHECK (codice NOT IN ('ART-AFM-RIM','ART-AFM-SIA') OR indirizzo = 'CF-09'),
  CHECK (codice <> 'ART-AFM-RIM' OR tipo = 'articolazione'),
  CHECK (codice <> 'ART-AFM-SIA' OR tipo = 'candidata')
);
CREATE TABLE janus_catalogo.gold (
  codice text NOT NULL, versione int NOT NULL DEFAULT 1 CHECK (versione > 0), nome text NOT NULL,
  PRIMARY KEY (codice, versione)
);
CREATE TABLE janus_catalogo.classi (anno int PRIMARY KEY CHECK (anno BETWEEN 1 AND 5));
INSERT INTO janus_catalogo.classi SELECT generate_series(1,5);
INSERT INTO janus_catalogo.indirizzi(codice,nome) VALUES
 ('CF-01','Liceo Scientifico'),('CF-02','Liceo Scientifico Sportivo'),('CF-03','Liceo Scienze Applicate'),
 ('CF-04','Liceo Classico'),('CF-05','Liceo Linguistico'),('CF-06','Liceo Scienze Umane'),
 ('CF-07','Liceo Economico Sociale'),('CF-08','Istituto Tecnico Tecnologico Informatico'),
 ('CF-09','Amministrazione Finanza e Marketing'),('CF-10','Istituto Professionale Socio Sanitario'),
 ('CF-11','Istituto Tecnico del Turismo'),('CF-12','Istituto Tecnico Meccanica, Meccatronica ed Energia (MME)'),
 ('CF-13','Istituto Professionale Enogastronomia e Ospitalità Alberghiera (IPSEOA)');
INSERT INTO janus_catalogo.articolazioni(codice,indirizzo,versione_indirizzo,nome,tipo) VALUES
 ('ART-AFM-RIM','CF-09',1,'Relazioni Internazionali per il Marketing','articolazione'),
 ('ART-AFM-SIA','CF-09',1,'Sistemi Informativi Aziendali','candidata');
INSERT INTO janus_catalogo.gold(codice,nome) VALUES
 ('gold_experience','Gold Experience'),('gold_academy_live','Gold Academy Live'),('gold_digital','Gold Digital');

CREATE TABLE janus_catalogo.annualita (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), codice text NOT NULL CHECK (codice ~ '^SINT-[A-Z0-9-]{1,50}$'),
  versione int NOT NULL CHECK (versione > 0), UNIQUE (codice, versione),
  servizio daterange NOT NULL, iscrizioni daterange NOT NULL,
  durante_servizio boolean NOT NULL, riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$'),
  CHECK (NOT isempty(servizio) AND NOT lower_inf(servizio) AND NOT upper_inf(servizio)),
  CHECK (NOT isempty(iscrizioni) AND NOT lower_inf(iscrizioni) AND NOT upper_inf(iscrizioni)),
  CHECK (upper(iscrizioni) <= upper(servizio) AND (durante_servizio OR upper(iscrizioni) <= lower(servizio)))
);
CREATE TABLE janus_catalogo.profili (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), codice text NOT NULL CHECK (codice ~ '^SINT-[A-Z0-9-]{1,50}$'),
  versione int NOT NULL CHECK (versione > 0), UNIQUE (codice, versione),
  dichiarazione janus_catalogo.applicabilita NOT NULL,
  didattica janus_catalogo.applicabilita NOT NULL,
  documenti janus_catalogo.applicabilita NOT NULL,
  rappresentanza text NOT NULL CHECK (rappresentanza IN ('richiesto','minore_o_rappresentante','non_richiesto','non_configurato'))
);
CREATE TABLE janus_catalogo.requisiti (
  profilo_id uuid NOT NULL REFERENCES janus_catalogo.profili,
  codice text NOT NULL CHECK (codice ~ '^[A-Z][A-Z0-9_-]{0,30}$'),
  tipo text NOT NULL CHECK (tipo IN ('dichiarazione','documento')),
  fase text NOT NULL CHECK (fase IN ('PRE','APP')),
  condizione text NOT NULL CHECK (condizione IN ('tutti','maggiore','minore','rappresentante')),
  obbligatorio boolean NOT NULL,
  versione_testo text NOT NULL CHECK (versione_testo ~ '^SINT-[A-Z0-9-]{1,80}$'),
  PRIMARY KEY (profilo_id,codice),
  CHECK (fase <> 'PRE' OR tipo = 'dichiarazione')
);

CREATE TABLE janus_catalogo.offerte (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), codice text NOT NULL CHECK (codice ~ '^SINT-[A-Z0-9-]{1,50}$'),
  versione int NOT NULL CHECK (versione > 0), UNIQUE (codice, versione), UNIQUE (id,profilo_id),
  indirizzo text NOT NULL, versione_indirizzo int NOT NULL DEFAULT 1,
  articolazione text, versione_articolazione int,
  gold text NOT NULL, versione_gold int NOT NULL DEFAULT 1,
  annualita_id uuid REFERENCES janus_catalogo.annualita, profilo_id uuid REFERENCES janus_catalogo.profili,
  iscrizioni daterange, servizio daterange,
  massimo int CHECK (massimo BETWEEN 1 AND 3),
  conferma_didattica text CHECK (conferma_didattica ~ '^SINT-[A-Z0-9-]{1,80}$'),
  conferma_amministrativa text CHECK (conferma_amministrativa ~ '^SINT-[A-Z0-9-]{1,80}$'),
  criterio_compatibilita text CHECK (criterio_compatibilita ~ '^SINT-[A-Z0-9-]{1,80}$'),
  FOREIGN KEY (indirizzo, versione_indirizzo) REFERENCES janus_catalogo.indirizzi,
  FOREIGN KEY (gold, versione_gold) REFERENCES janus_catalogo.gold,
  FOREIGN KEY (articolazione, versione_articolazione, indirizzo, versione_indirizzo) REFERENCES janus_catalogo.articolazioni(codice,versione,indirizzo,versione_indirizzo),
  CHECK ((articolazione IS NULL) = (versione_articolazione IS NULL)),
  CHECK (iscrizioni IS NULL OR (NOT isempty(iscrizioni) AND NOT lower_inf(iscrizioni) AND NOT upper_inf(iscrizioni))),
  CHECK (servizio IS NULL OR (NOT isempty(servizio) AND NOT lower_inf(servizio) AND NOT upper_inf(servizio)))
);
CREATE TABLE janus_catalogo.classi_offerta (
  offerta_id uuid NOT NULL REFERENCES janus_catalogo.offerte, classe int NOT NULL REFERENCES janus_catalogo.classi,
  PRIMARY KEY (offerta_id,classe)
);
CREATE TABLE janus_catalogo.coppie_classi (
  offerta_id uuid NOT NULL, classe_a int NOT NULL, classe_b int NOT NULL, ammessa boolean NOT NULL,
  riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$'),
  PRIMARY KEY (offerta_id,classe_a,classe_b), CHECK (classe_a < classe_b),
  FOREIGN KEY (offerta_id,classe_a) REFERENCES janus_catalogo.classi_offerta,
  FOREIGN KEY (offerta_id,classe_b) REFERENCES janus_catalogo.classi_offerta
);
CREATE TABLE janus_catalogo.terne_classi (
  offerta_id uuid NOT NULL, classe_a int NOT NULL, classe_b int NOT NULL, classe_c int NOT NULL,
  ammessa boolean NOT NULL, riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$'),
  PRIMARY KEY (offerta_id,classe_a,classe_b,classe_c), CHECK (classe_a < classe_b AND classe_b < classe_c),
  FOREIGN KEY (offerta_id,classe_a) REFERENCES janus_catalogo.classi_offerta,
  FOREIGN KEY (offerta_id,classe_b) REFERENCES janus_catalogo.classi_offerta,
  FOREIGN KEY (offerta_id,classe_c) REFERENCES janus_catalogo.classi_offerta
);
CREATE TABLE janus_catalogo.compatibilita (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), a uuid NOT NULL REFERENCES janus_catalogo.offerte,
  b uuid NOT NULL REFERENCES janus_catalogo.offerte, versione int NOT NULL CHECK (versione > 0),
  periodo daterange NOT NULL, esito text NOT NULL CHECK (esito IN ('compatibili','incompatibili','condizionate')),
  riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$'),
  UNIQUE (a,b,versione), CHECK (a < b),
  CHECK (NOT isempty(periodo) AND NOT lower_inf(periodo) AND NOT upper_inf(periodo))
);
CREATE TABLE janus_catalogo.autorizzazioni (
  offerta_id uuid PRIMARY KEY REFERENCES janus_catalogo.offerte,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$')
);
CREATE TABLE janus_catalogo.pubblicazioni (
  offerta_id uuid PRIMARY KEY REFERENCES janus_catalogo.autorizzazioni(offerta_id),
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE janus_catalogo.ritiri (
  offerta_id uuid PRIMARY KEY REFERENCES janus_catalogo.pubblicazioni,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  riferimento text NOT NULL CHECK (riferimento ~ '^SINT-[A-Z0-9-]{1,80}$')
);
CREATE TABLE janus_catalogo.coperture (
  offerta_id uuid NOT NULL REFERENCES janus_catalogo.pubblicazioni,
  compatibilita_id uuid NOT NULL REFERENCES janus_catalogo.compatibilita,
  PRIMARY KEY (offerta_id,compatibilita_id)
);
CREATE TABLE janus_catalogo.proposte (
  domanda_id uuid NOT NULL, revisione int NOT NULL, offerta_id uuid NOT NULL REFERENCES janus_catalogo.offerte,
  profilo_id uuid,
  classi int[] NOT NULL CHECK (cardinality(classi) BETWEEN 1 AND 5 AND array_position(classi,NULL) IS NULL),
  rappresentante uuid,
  registrata_da uuid NOT NULL REFERENCES auth.users, registrata_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (domanda_id,revisione), UNIQUE (domanda_id,revisione,profilo_id),
  FOREIGN KEY (offerta_id,profilo_id) REFERENCES janus_catalogo.offerte(id,profilo_id),
  FOREIGN KEY (domanda_id,revisione) REFERENCES janus_iscrizioni.revisioni
);
CREATE TABLE janus_catalogo.flusso (
  domanda_id uuid PRIMARY KEY, revisione int NOT NULL,
  stato text NOT NULL CHECK (stato IN ('presentata','verifica','integrazione','approvata','respinta')),
  didattica_id uuid REFERENCES auth.users,
  FOREIGN KEY (domanda_id,revisione) REFERENCES janus_catalogo.proposte
);
CREATE TABLE janus_catalogo.evidenze (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, domanda_id uuid NOT NULL, revisione int NOT NULL,
  profilo_id uuid NOT NULL REFERENCES janus_catalogo.profili, requisito text,
  tipo text NOT NULL CHECK (tipo IN ('recapito','dichiarazione','segreteria','didattica','identita','rappresentanza','documento')),
  esito text NOT NULL CHECK (esito IN ('confermata','respinta','revocata')),
  fonte text NOT NULL CHECK (fonte ~ '^SINT-[A-Z0-9-]{1,80}$'),
  responsabile uuid NOT NULL REFERENCES auth.users,
  riscontro_il timestamptz NOT NULL DEFAULT statement_timestamp(), valida_fino timestamptz,
  dettagli jsonb NOT NULL CHECK (jsonb_typeof(dettagli) = 'object' AND octet_length(dettagli::text) <= 2048),
  FOREIGN KEY (domanda_id,revisione,profilo_id) REFERENCES janus_catalogo.proposte(domanda_id,revisione,profilo_id),
  FOREIGN KEY (profilo_id,requisito) REFERENCES janus_catalogo.requisiti,
  CHECK ((requisito IS NOT NULL) = (tipo IN ('dichiarazione','documento'))),
  CHECK (valida_fino IS NULL OR valida_fino > riscontro_il)
);
CREATE INDEX evidenze_proposta_idx ON janus_catalogo.evidenze (domanda_id,revisione,tipo,requisito,id DESC);
CREATE TABLE janus_catalogo.valutazioni (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, domanda_id uuid NOT NULL, revisione int NOT NULL,
  fase text NOT NULL CHECK (fase IN ('PRE','APP')), regole jsonb NOT NULL,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY (domanda_id,revisione) REFERENCES janus_catalogo.proposte,
  UNIQUE (id,domanda_id,revisione)
);
CREATE TABLE janus_catalogo.decisioni (
  domanda_id uuid NOT NULL PRIMARY KEY, revisione int NOT NULL, valutazione_id bigint NOT NULL,
  esito text NOT NULL CHECK (esito IN ('approvata','respinta')), motivo text,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY (valutazione_id,domanda_id,revisione) REFERENCES janus_catalogo.valutazioni(id,domanda_id,revisione),
  CHECK (esito <> 'respinta' OR nullif(btrim(motivo),'') IS NOT NULL),
  CHECK (motivo IS NULL OR char_length(motivo) <= 500)
);
CREATE TABLE janus_catalogo.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, attore uuid NOT NULL REFERENCES auth.users,
  operazione text NOT NULL, oggetto uuid, revisione int, chiave text,
  data timestamptz NOT NULL DEFAULT statement_timestamp()
);

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'janus_catalogo' LOOP
    EXECUTE format('ALTER TABLE janus_catalogo.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE janus_catalogo.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY m2_runtime ON janus_catalogo.%I TO janus_m2_exec USING (true) WITH CHECK (true)',t);
    IF t <> 'flusso' THEN
      EXECUTE format('CREATE TRIGGER m2_immutabile BEFORE UPDATE OR DELETE OR TRUNCATE ON janus_catalogo.%I
        FOR EACH STATEMENT EXECUTE FUNCTION janus_iscrizioni.blocca_storico()',t);
    END IF;
  END LOOP;
END
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA janus_catalogo FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT SELECT ON ALL TABLES IN SCHEMA janus_catalogo TO janus_m2_exec;
GRANT INSERT ON janus_catalogo.articolazioni, janus_catalogo.annualita, janus_catalogo.profili,
  janus_catalogo.requisiti, janus_catalogo.offerte, janus_catalogo.classi_offerta,
  janus_catalogo.coppie_classi, janus_catalogo.terne_classi, janus_catalogo.compatibilita,
  janus_catalogo.autorizzazioni, janus_catalogo.pubblicazioni, janus_catalogo.ritiri, janus_catalogo.coperture,
  janus_catalogo.proposte, janus_catalogo.flusso, janus_catalogo.evidenze, janus_catalogo.valutazioni,
  janus_catalogo.decisioni, janus_catalogo.audit TO janus_m2_exec;
GRANT UPDATE ON janus_catalogo.flusso TO janus_m2_exec;

GRANT SELECT (id,user_id,not_after) ON auth.sessions TO janus_m2_exec;
CREATE POLICY m2_sessione ON auth.sessions FOR SELECT TO janus_m2_exec USING (
  id = nullif(current_setting('janus_m2.sessione',true),'')::uuid
  AND user_id = nullif(current_setting('janus_m2.attore',true),'')::uuid
);
GRANT SELECT (utente_id,ruolo,attivo), UPDATE (attivo) ON janus_privato.profili_aziendali TO janus_m2_exec;
CREATE POLICY m2_profili ON janus_privato.profili_aziendali FOR SELECT TO janus_m2_exec USING (true);
CREATE POLICY m2_lock_profili ON janus_privato.profili_aziendali FOR UPDATE TO janus_m2_exec USING (true) WITH CHECK(false);
GRANT SELECT, UPDATE (versione) ON janus_iscrizioni.domande TO janus_m2_exec;
GRANT SELECT ON janus_iscrizioni.revisioni TO janus_m2_exec;
CREATE POLICY m2_domande ON janus_iscrizioni.domande FOR SELECT TO janus_m2_exec USING (true);
CREATE POLICY m2_lock_domande ON janus_iscrizioni.domande FOR UPDATE TO janus_m2_exec USING (true) WITH CHECK(false);
CREATE POLICY m2_revisioni ON janus_iscrizioni.revisioni FOR SELECT TO janus_m2_exec USING (true);

CREATE FUNCTION janus_catalogo.proteggi_pratica() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM janus_catalogo.flusso WHERE domanda_id=OLD.id AND stato <> 'integrazione') THEN
    RAISE serialization_failure USING MESSAGE = 'pratica_fuori_dalla_compilazione';
  END IF;
  RETURN NEW;
END
$$;
ALTER FUNCTION janus_catalogo.proteggi_pratica() OWNER TO janus_m2_exec;
CREATE TRIGGER m2_proteggi_pratica BEFORE UPDATE ON janus_iscrizioni.domande
FOR EACH ROW EXECUTE FUNCTION janus_catalogo.proteggi_pratica();

CREATE FUNCTION janus_catalogo.log_evento(a uuid, op text, oid uuid DEFAULT NULL, rev int DEFAULT NULL, k text DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path = ''
AS $$
  INSERT INTO janus_catalogo.audit(attore,operazione,oggetto,revisione,chiave) VALUES(a,op,oid,rev,k)
$$;
CREATE FUNCTION janus_catalogo.intervallo(p jsonb, dal text, al text) RETURNS daterange
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF p->>dal IS NULL AND p->>al IS NULL THEN RETURN NULL; END IF;
  IF p->>dal IS NULL OR p->>al IS NULL THEN RAISE invalid_parameter_value USING MESSAGE='intervallo_incompleto'; END IF;
  RETURN daterange((p->>dal)::date,(p->>al)::date,'[]');
END
$$;

CREATE FUNCTION janus_catalogo.copertura(off janus_catalogo.offerte)
RETURNS TABLE (altra uuid, compatibilita_id uuid)
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT o.id, c.id FROM janus_catalogo.offerte o
  LEFT JOIN LATERAL (
    SELECT x.id, x.periodo FROM janus_catalogo.compatibilita x
    WHERE x.a=least(o.id,off.id) AND x.b=greatest(o.id,off.id)
    ORDER BY x.versione DESC LIMIT 1
  ) c ON (o.servizio * off.servizio) <@ c.periodo
  WHERE o.codice<>off.codice AND o.servizio && off.servizio
    AND NOT EXISTS (SELECT 1 FROM janus_catalogo.ritiri rt WHERE rt.offerta_id=o.id)
    AND NOT EXISTS (SELECT 1 FROM janus_catalogo.articolazioni ar
      WHERE ar.codice=o.articolazione AND ar.versione=o.versione_articolazione AND ar.tipo='candidata')
    AND (
    o.versione=(SELECT max(v.versione) FROM janus_catalogo.offerte v WHERE v.codice=o.codice)
    OR EXISTS (SELECT 1 FROM janus_catalogo.pubblicazioni p WHERE p.offerta_id=o.id
      AND NOT EXISTS (SELECT 1 FROM janus_catalogo.pubblicazioni pp
        JOIN janus_catalogo.offerte oo ON oo.id=pp.offerta_id
        WHERE oo.codice=o.codice AND oo.versione>o.versione))
  )
$$;
CREATE FUNCTION janus_catalogo.mancanze(off janus_catalogo.offerte) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  a janus_catalogo.annualita;
  p janus_catalogo.profili;
  problemi text[] := '{}';
BEGIN
  SELECT * INTO a FROM janus_catalogo.annualita WHERE id=off.annualita_id;
  SELECT * INTO p FROM janus_catalogo.profili WHERE id=off.profilo_id;
  IF off.articolazione='ART-AFM-SIA' OR EXISTS (
    SELECT 1 FROM janus_catalogo.articolazioni ar WHERE ar.codice=off.articolazione
      AND ar.versione=off.versione_articolazione AND ar.tipo='candidata') THEN
    problemi := array_append(problemi,'articolazione_non_confermata');
  END IF;
  IF a.id IS NULL OR off.servizio IS NULL OR off.iscrizioni IS NULL
    OR NOT (off.servizio <@ a.servizio AND off.iscrizioni <@ a.iscrizioni)
    OR upper(off.iscrizioni)>upper(off.servizio)
    OR (NOT a.durante_servizio AND upper(off.iscrizioni)>lower(off.servizio)) THEN
    problemi := array_append(problemi,'calendario');
  END IF;
  IF p.id IS NULL OR 'non_configurato' IN (p.dichiarazione::text,p.didattica::text,p.documenti::text,p.rappresentanza)
    OR (p.dichiarazione='richiesto' AND NOT EXISTS (SELECT 1 FROM janus_catalogo.requisiti
         WHERE profilo_id=p.id AND fase='PRE' AND obbligatorio))
    OR (p.documenti='richiesto' AND NOT EXISTS (SELECT 1 FROM janus_catalogo.requisiti
         WHERE profilo_id=p.id AND fase='APP' AND tipo='documento' AND obbligatorio)) THEN
    problemi := array_append(problemi,'profilo_requisiti');
  END IF;
  IF off.massimo IS NULL OR NOT EXISTS (SELECT 1 FROM janus_catalogo.classi_offerta WHERE offerta_id=off.id) THEN
    problemi := array_append(problemi,'classi');
  END IF;
  IF off.conferma_didattica IS NULL OR off.conferma_amministrativa IS NULL OR off.criterio_compatibilita IS NULL THEN
    problemi := array_append(problemi,'riscontri_sintetici');
  END IF;
  IF EXISTS(SELECT 1 FROM janus_catalogo.copertura(off) WHERE compatibilita_id IS NULL) THEN
    problemi := array_append(problemi,'sovrapposizioni_non_coperte');
  END IF;
  RETURN problemi;
END
$$;

CREATE FUNCTION janus_catalogo.configura(a uuid, op text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  k text := p->>'codice';
  ver int;
  i uuid;
  j uuid;
  off janus_catalogo.offerte;
  prof janus_catalogo.profili;
  problemi text[];
  risposta jsonb;
BEGIN
  -- Serializza la numerazione e il controllo di completezza tra comandi di catalogo.
  PERFORM pg_advisory_xact_lock(733303,2);
  CASE op
  WHEN 'annualita' THEN
    SELECT coalesce(max(versione),0)+1 INTO ver FROM janus_catalogo.annualita WHERE codice=k;
    INSERT INTO janus_catalogo.annualita(codice,versione,servizio,iscrizioni,durante_servizio,riferimento)
    VALUES (k,ver,janus_catalogo.intervallo(p,'servizio_dal','servizio_al'),
      janus_catalogo.intervallo(p,'iscrizioni_dal','iscrizioni_al'),(p->>'durante_servizio')::boolean,p->>'riferimento')
    RETURNING id INTO i;
  WHEN 'variante' THEN
    IF coalesce(k,'') !~ '^SINT-[A-Z0-9-]{1,50}$' OR coalesce(p->>'nome','') !~ '^SINT-[A-Z0-9-]{1,80}$'
      THEN RAISE invalid_parameter_value USING MESSAGE='variante_sintetica_richiesta'; END IF;
    SELECT coalesce(max(versione),0)+1 INTO ver FROM janus_catalogo.articolazioni WHERE codice=k;
    INSERT INTO janus_catalogo.articolazioni(codice,versione,indirizzo,versione_indirizzo,nome,tipo)
    VALUES (k,ver,p->>'indirizzo',coalesce((p->>'versione_indirizzo')::int,1),p->>'nome','variante');
  WHEN 'profilo' THEN
    SELECT coalesce(max(versione),0)+1 INTO ver FROM janus_catalogo.profili WHERE codice=k;
    INSERT INTO janus_catalogo.profili(codice,versione,dichiarazione,didattica,documenti,rappresentanza)
    VALUES (k,ver,(p->>'dichiarazione')::janus_catalogo.applicabilita,
      (p->>'didattica')::janus_catalogo.applicabilita,(p->>'documenti')::janus_catalogo.applicabilita,p->>'rappresentanza')
    RETURNING * INTO prof;
    i := prof.id;
    INSERT INTO janus_catalogo.requisiti(profilo_id,codice,tipo,fase,condizione,obbligatorio,versione_testo)
    SELECT i,r.codice,r.tipo,r.fase,r.condizione,r.obbligatorio,r.versione_testo
    FROM jsonb_to_recordset(coalesce(p->'requisiti','[]')) AS
      r(codice text,tipo text,fase text,condizione text,obbligatorio boolean,versione_testo text);
    IF EXISTS (SELECT 1 FROM janus_catalogo.requisiti
      WHERE profilo_id=i AND obbligatorio AND (
        (fase='PRE' AND prof.dichiarazione='non_richiesto') OR (fase='APP' AND prof.documenti='non_richiesto'))) THEN
      RAISE invalid_parameter_value USING MESSAGE='profilo_incoerente';
    END IF;
  WHEN 'offerta' THEN
    SELECT coalesce(max(versione),0)+1 INTO ver FROM janus_catalogo.offerte WHERE codice=k;
    INSERT INTO janus_catalogo.offerte(codice,versione,indirizzo,versione_indirizzo,articolazione,versione_articolazione,
      gold,versione_gold,annualita_id,profilo_id,iscrizioni,servizio,massimo,conferma_didattica,
      conferma_amministrativa,criterio_compatibilita)
    VALUES (k,ver,p->>'indirizzo',coalesce((p->>'versione_indirizzo')::int,1),p->>'articolazione',
      CASE WHEN p->>'articolazione' IS NOT NULL THEN coalesce((p->>'versione_articolazione')::int,1) END,
      p->>'gold',coalesce((p->>'versione_gold')::int,1),(p->>'annualita_id')::uuid,(p->>'profilo_id')::uuid,
      janus_catalogo.intervallo(p,'iscrizioni_dal','iscrizioni_al'),janus_catalogo.intervallo(p,'servizio_dal','servizio_al'),
      (p->>'massimo')::int,p->>'conferma_didattica',p->>'conferma_amministrativa',p->>'criterio_compatibilita')
    RETURNING id INTO i;
    INSERT INTO janus_catalogo.classi_offerta SELECT i, valore::int
      FROM jsonb_array_elements_text(coalesce(p->'classi','[]')) c(valore);
    INSERT INTO janus_catalogo.coppie_classi
      SELECT i,least(r.a,r.b),greatest(r.a,r.b),r.ammessa,r.riferimento
      FROM jsonb_to_recordset(coalesce(p->'coppie_classi','[]')) r(a int,b int,ammessa boolean,riferimento text);
    INSERT INTO janus_catalogo.terne_classi
      SELECT i,r.a,r.b,r.c,r.ammessa,r.riferimento
      FROM jsonb_to_recordset(coalesce(p->'terne_classi','[]')) r(a int,b int,c int,ammessa boolean,riferimento text);
  WHEN 'compatibilita' THEN
    IF p->>'a' IS NULL OR p->>'b' IS NULL THEN RAISE invalid_parameter_value; END IF;
    i := least((p->>'a')::uuid,(p->>'b')::uuid);
    j := greatest((p->>'a')::uuid,(p->>'b')::uuid);
    IF NOT EXISTS(SELECT 1 FROM janus_catalogo.offerte x JOIN janus_catalogo.offerte y ON y.id=j
      WHERE x.id=i AND x.codice<>y.codice AND x.servizio && y.servizio) THEN
      RAISE invalid_parameter_value USING MESSAGE='coppia_non_pertinente';
    END IF;
    SELECT coalesce(max(versione),0)+1 INTO ver FROM janus_catalogo.compatibilita c WHERE c.a=i AND c.b=j;
    INSERT INTO janus_catalogo.compatibilita(a,b,versione,periodo,esito,riferimento,responsabile,condizioni)
    VALUES(i,j,ver,janus_catalogo.intervallo(p,'dal','al'),p->>'esito',p->>'riferimento',a,p->>'condizioni') RETURNING id INTO i;
  WHEN 'ritira' THEN
    INSERT INTO janus_catalogo.ritiri(offerta_id,attore,riferimento)
    VALUES((p->>'offerta_id')::uuid,a,p->>'riferimento') RETURNING offerta_id INTO i;
    SELECT codice,versione INTO k,ver FROM janus_catalogo.offerte WHERE id=i;
  WHEN 'offertastato','autorizza','pubblica' THEN
    SELECT * INTO off FROM janus_catalogo.offerte WHERE id=(p->>'offerta_id')::uuid;
    IF NOT FOUND THEN RAISE no_data_found USING MESSAGE='offerta_non_disponibile'; END IF;
    problemi := janus_catalogo.mancanze(off);
    IF op='offertastato' THEN
      RETURN jsonb_build_object('completa',cardinality(problemi)=0,'mancanze',problemi,
        'autorizzata',EXISTS(SELECT 1 FROM janus_catalogo.autorizzazioni WHERE offerta_id=off.id),
        'pubblicata',EXISTS(SELECT 1 FROM janus_catalogo.pubblicazioni WHERE offerta_id=off.id),
        'ritirata',EXISTS(SELECT 1 FROM janus_catalogo.ritiri WHERE offerta_id=off.id));
    END IF;
    IF EXISTS (SELECT 1 FROM janus_catalogo.offerte v WHERE v.codice=off.codice AND v.versione>off.versione)
      THEN RAISE serialization_failure; END IF;
    IF cardinality(problemi)>0 THEN RETURN jsonb_build_object('esito','bloccata','mancanze',problemi); END IF;
    IF op='autorizza' THEN
      INSERT INTO janus_catalogo.autorizzazioni(offerta_id,attore,riferimento) VALUES(off.id,a,p->>'riferimento');
    ELSE
      IF NOT EXISTS(SELECT 1 FROM janus_catalogo.autorizzazioni WHERE offerta_id=off.id) THEN
        RETURN jsonb_build_object('esito','bloccata','mancanze',ARRAY['autorizzazione_sintetica']);
      END IF;
      IF EXISTS(SELECT 1 FROM janus_catalogo.pubblicazioni pp JOIN janus_catalogo.offerte o ON o.id=pp.offerta_id
          JOIN janus_catalogo.annualita aa ON aa.id=o.annualita_id
          JOIN janus_catalogo.annualita ab ON ab.id=off.annualita_id
        WHERE o.codice<>off.codice AND o.indirizzo=off.indirizzo AND o.articolazione IS NOT DISTINCT FROM off.articolazione
          AND o.gold=off.gold AND aa.codice=ab.codice AND o.iscrizioni && off.iscrizioni
          AND NOT EXISTS (SELECT 1 FROM janus_catalogo.ritiri t WHERE t.offerta_id=o.id)
          AND NOT EXISTS (SELECT 1 FROM janus_catalogo.pubblicazioni px JOIN janus_catalogo.offerte vx ON vx.id=px.offerta_id
            WHERE vx.codice=o.codice AND vx.versione>o.versione)) THEN
        RETURN jsonb_build_object('esito','bloccata','mancanze',ARRAY['combinazione_ambigua']);
      END IF;
      IF EXISTS(SELECT 1 FROM janus_catalogo.pubblicazioni pp JOIN janus_catalogo.offerte o ON o.id=pp.offerta_id
        WHERE o.codice=off.codice AND o.versione>off.versione) THEN RAISE serialization_failure; END IF;
      INSERT INTO janus_catalogo.pubblicazioni(offerta_id,attore) VALUES(off.id,a);
      INSERT INTO janus_catalogo.coperture SELECT off.id,c.compatibilita_id FROM janus_catalogo.copertura(off) c;
    END IF;
    i := off.id;
    ver := off.versione;
    k := off.codice;
  ELSE
    RAISE invalid_parameter_value USING MESSAGE='azione_non_valida';
  END CASE;
  PERFORM janus_catalogo.log_evento(a,op,i,NULL,k);
  RETURN jsonb_build_object('id',i,'codice',k,'versione',ver);
END
$$;

ALTER TABLE janus_catalogo.flusso ADD COLUMN presentata_il date NOT NULL;
ALTER TABLE janus_catalogo.proposte ADD COLUMN firma text NOT NULL CHECK (firma IN ('propria','rappresentante'));
ALTER TABLE janus_catalogo.compatibilita ADD COLUMN responsabile uuid NOT NULL REFERENCES auth.users;
ALTER TABLE janus_catalogo.compatibilita ADD COLUMN condizioni text
  CHECK (condizioni ~ '^SINT-[A-Z0-9-]{1,80}$');
ALTER TABLE janus_catalogo.compatibilita ADD CHECK (esito <> 'condizionate' OR condizioni IS NOT NULL);

GRANT USAGE ON SCHEMA public TO janus_m2_exec;
GRANT SELECT (id,stato) ON public.richieste_contatto TO janus_m2_exec;
CREATE POLICY m2_origine ON public.richieste_contatto FOR SELECT TO janus_m2_exec USING (true);

CREATE FUNCTION janus_catalogo.nascita(dati jsonb) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
  IF dati->>'data_nascita' ~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN (dati->>'data_nascita')::date;
  END IF;
  RETURN NULL;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
  RETURN NULL;
END
$$;

CREATE FUNCTION janus_catalogo.applicabile(condizione text, minore boolean, referente boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = ''
RETURN CASE condizione WHEN 'tutti' THEN true WHEN 'minore' THEN minore
  WHEN 'maggiore' THEN NOT minore WHEN 'rappresentante' THEN referente ELSE false END;

CREATE FUNCTION janus_catalogo.esito_evidenza(o janus_catalogo.proposte, tipo text, codice text DEFAULT NULL)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((
    SELECT CASE WHEN e.esito <> 'confermata' THEN 'bloccante'
      WHEN e.tipo='didattica' AND NOT EXISTS (
        SELECT 1 FROM janus_catalogo.flusso f JOIN janus_privato.profili_aziendali a ON a.utente_id=f.didattica_id
        WHERE f.domanda_id=o.domanda_id AND f.revisione=o.revisione AND f.didattica_id=e.responsabile
          AND a.attivo AND a.ruolo='Didattica') THEN 'bloccante'
      WHEN e.valida_fino <= statement_timestamp() THEN 'bloccante' ELSE 'superata' END
    FROM janus_catalogo.evidenze e
    WHERE e.domanda_id=o.domanda_id AND e.revisione=o.revisione AND e.tipo=$2
      AND e.requisito IS NOT DISTINCT FROM $3
    ORDER BY e.id DESC LIMIT 1
  ),'da_completare')
$$;

CREATE FUNCTION janus_catalogo.requisiti_esito(o janus_catalogo.proposte, p janus_catalogo.profili,
  fase_regola text, minore boolean, referente boolean) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH applicabili AS (
    SELECT janus_catalogo.esito_evidenza(o,r.tipo,r.codice) AS esito
    FROM janus_catalogo.requisiti r WHERE r.profilo_id=p.id AND r.fase=fase_regola AND r.obbligatorio
      AND janus_catalogo.applicabile(r.condizione,minore,referente)
  )
  SELECT CASE WHEN (CASE fase_regola WHEN 'PRE' THEN p.dichiarazione ELSE p.documenti END) IS NULL
      OR (CASE fase_regola WHEN 'PRE' THEN p.dichiarazione ELSE p.documenti END)='non_configurato' THEN 'non_configurata'
    WHEN EXISTS (SELECT 1 FROM applicabili WHERE esito='bloccante') THEN 'bloccante'
    WHEN EXISTS (SELECT 1 FROM applicabili WHERE esito='da_completare') THEN 'da_completare'
    WHEN EXISTS (SELECT 1 FROM applicabili) THEN 'superata'
    WHEN (CASE fase_regola WHEN 'PRE' THEN p.dichiarazione ELSE p.documenti END)='richiesto'
      AND NOT EXISTS(SELECT 1 FROM janus_catalogo.requisiti r WHERE r.profilo_id=p.id AND r.fase=fase_regola AND r.obbligatorio)
      THEN 'non_configurata'
    ELSE 'non_applicabile' END
$$;

CREATE FUNCTION janus_catalogo.valuta(d janus_iscrizioni.domande, r janus_iscrizioni.revisioni,
  o janus_catalogo.proposte, f janus_catalogo.flusso, fase text, ruolo text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  off janus_catalogo.offerte;
  p janus_catalogo.profili;
  oggi date := (statement_timestamp() AT TIME ZONE 'Europe/Rome')::date;
  nata date := janus_catalogo.nascita(r.dati);
  minore boolean := nata + interval '18 years' > coalesce(f.presentata_il,oggi);
  referente boolean := o.firma='rappresentante';
  pubblicata boolean;
  percorso text;
  dichiarazione text;
  documenti text;
  rapp text;
  esiti jsonb;
BEGIN
  SELECT * INTO off FROM janus_catalogo.offerte WHERE id=o.offerta_id;
  SELECT * INTO p FROM janus_catalogo.profili WHERE id=off.profilo_id;
  dichiarazione := janus_catalogo.requisiti_esito(o,p,'PRE',minore,referente);
  IF minore AND NOT referente AND dichiarazione <> 'non_applicabile' THEN dichiarazione := 'bloccante'; END IF;
  IF fase = 'PRE' THEN
    SELECT EXISTS (SELECT 1 FROM janus_catalogo.pubblicazioni pub WHERE pub.offerta_id=off.id
      AND NOT EXISTS (SELECT 1 FROM janus_catalogo.ritiri rt WHERE rt.offerta_id=off.id)
      AND NOT EXISTS (SELECT 1 FROM janus_catalogo.pubblicazioni pp JOIN janus_catalogo.offerte v ON v.id=pp.offerta_id
        WHERE v.codice=off.codice AND v.versione>off.versione)) INTO pubblicata;
    percorso := CASE
      WHEN off.id IS NULL THEN 'da_completare'
      WHEN EXISTS (SELECT 1 FROM janus_catalogo.ritiri rt WHERE rt.offerta_id=off.id) THEN 'bloccante'
      WHEN NOT pubblicata THEN 'non_configurata'
      WHEN NOT off.iscrizioni @> oggi THEN 'bloccante'
      WHEN cardinality(o.classi)>off.massimo OR EXISTS (
        SELECT 1 FROM unnest(o.classi) c WHERE NOT EXISTS (
          SELECT 1 FROM janus_catalogo.classi_offerta x WHERE x.offerta_id=off.id AND x.classe=c))
        OR cardinality(o.classi)<>(SELECT count(DISTINCT c) FROM unnest(o.classi) c) THEN 'bloccante'
      WHEN EXISTS (SELECT 1 FROM unnest(o.classi) a CROSS JOIN unnest(o.classi) b WHERE a<b AND EXISTS (
        SELECT 1 FROM janus_catalogo.coppie_classi c WHERE c.offerta_id=off.id AND c.classe_a=a AND c.classe_b=b AND NOT c.ammessa))
        THEN 'bloccante'
      WHEN EXISTS (SELECT 1 FROM unnest(o.classi) a CROSS JOIN unnest(o.classi) b WHERE a<b AND NOT EXISTS (
        SELECT 1 FROM janus_catalogo.coppie_classi c WHERE c.offerta_id=off.id AND c.classe_a=a AND c.classe_b=b))
        THEN 'non_configurata'
      WHEN cardinality(o.classi)=3 THEN coalesce((
        SELECT CASE WHEN t.ammessa THEN 'superata' ELSE 'bloccante' END
        FROM janus_catalogo.terne_classi t WHERE t.offerta_id=off.id
          AND ARRAY[t.classe_a,t.classe_b,t.classe_c]=o.classi),'non_configurata')
      ELSE 'superata' END;
    esiti := jsonb_build_object(
      'PRE-01', CASE WHEN nata IS NULL OR nata>oggi THEN 'bloccante'
        WHEN EXISTS (SELECT 1 FROM unnest(ARRAY['nome','cognome','comune_residenza','provincia_residenza']) k
          WHERE nullif(btrim(r.dati->>k),'') IS NULL) THEN 'da_completare' ELSE 'superata' END,
      'PRE-02', janus_catalogo.esito_evidenza(o,'recapito'),
      'PRE-03', percorso,
      'PRE-04', dichiarazione,
      'PRE-05', CASE WHEN d.origine='manuale' THEN 'non_applicabile'
        WHEN EXISTS (SELECT 1 FROM public.richieste_contatto q WHERE q.id=d.richiesta_id
          AND q.stato IN ('nuova','contattata','in_valutazione')) THEN 'superata' ELSE 'bloccante' END,
      'PRE-06', CASE WHEN ruolo<>'Segreteria' OR r.versione_bozza+1<>d.versione THEN 'bloccante'
        WHEN NOT pubblicata OR p.id IS NULL THEN 'non_configurata' ELSE 'superata' END);
  ELSE
    documenti := janus_catalogo.requisiti_esito(o,p,'APP',minore,referente);
    IF dichiarazione NOT IN ('superata','non_applicabile')
      AND documenti IN ('superata','non_applicabile') THEN documenti := dichiarazione; END IF;
    rapp := CASE WHEN p.rappresentanza='non_configurato' THEN 'non_configurata'
      WHEN p.rappresentanza='richiesto' OR minore OR referente
        THEN CASE WHEN o.rappresentante IS NULL THEN 'da_completare' ELSE janus_catalogo.esito_evidenza(o,'rappresentanza') END
      ELSE 'non_applicabile' END;
    esiti := jsonb_build_object(
      'APP-01', CASE WHEN ruolo='Admin' AND f.stato='verifica' AND f.revisione=r.numero
        AND r.versione_bozza+1=d.versione THEN 'superata' ELSE 'bloccante' END,
      'APP-02', janus_catalogo.esito_evidenza(o,'segreteria'),
      'APP-03', CASE p.didattica WHEN 'richiesto' THEN janus_catalogo.esito_evidenza(o,'didattica')
        WHEN 'non_richiesto' THEN 'non_applicabile' ELSE 'non_configurata' END,
      'APP-04', janus_catalogo.esito_evidenza(o,'identita'),
      'APP-05', rapp,
      'APP-06', documenti);
  END IF;
  RETURN (SELECT jsonb_object_agg(k,jsonb_build_object('versione',1,'esito',v,
    'bloccante',v NOT IN ('superata','non_applicabile'))) FROM jsonb_each_text(esiti) e(k,v));
END
$$;

CREATE FUNCTION janus_catalogo.registra_evidenza(a uuid, o janus_catalogo.proposte,
  r janus_iscrizioni.revisioni, f janus_catalogo.flusso, ruolo text, p jsonb) RETURNS bigint
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  t text := p->>'tipo';
  e text := p->>'esito';
  k text := p->>'requisito';
  prof uuid;
  requisito janus_catalogo.requisiti;
  det jsonb := coalesce(p->'dettagli','{}');
  data_rif date := coalesce(f.presentata_il,(statement_timestamp() AT TIME ZONE 'Europe/Rome')::date);
  minore boolean := janus_catalogo.nascita(r.dati)+interval '18 years'>data_rif;
  pre boolean := f.domanda_id IS NULL OR f.revisione<>o.revisione;
  i bigint;
  chiavi text[];
BEGIN
  chiavi := CASE t
    WHEN 'recapito' THEN ARRAY['soggetto','soggetto_id']
    WHEN 'dichiarazione' THEN ARRAY['testo','informativa','firmatario','soggetto_id']
    WHEN 'segreteria' THEN ARRAY['verifica_completa']
    WHEN 'didattica' THEN ARRAY['carriera','classi','offerta_id','prerequisiti_verificati']
    WHEN 'identita' THEN ARRAY['identificatore','conflitti']
    WHEN 'rappresentanza' THEN ARRAY['soggetto_id','titolo','potere_dichiarare']
    WHEN 'documento' THEN ARRAY['facsimile','testo','finalizzato']
  END;
  prof := o.profilo_id;
  IF chiavi IS NULL OR e IS NULL OR prof IS NULL OR jsonb_typeof(det)<>'object'
    THEN RAISE invalid_parameter_value; END IF;
  IF (e <> 'confermata' AND det <> '{}')
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(det) AS j(chiave) WHERE j.chiave<>ALL(chiavi)) THEN RAISE invalid_parameter_value; END IF;
  IF t='didattica' THEN
    IF ruolo<>'Didattica' OR f.didattica_id IS DISTINCT FROM a THEN RAISE insufficient_privilege; END IF;
  ELSIF ruolo<>'Segreteria' THEN RAISE insufficient_privilege;
  END IF;
  IF t IN ('dichiarazione','documento') THEN
    SELECT * INTO requisito FROM janus_catalogo.requisiti WHERE profilo_id=prof AND codice=k AND tipo=t;
    IF NOT FOUND OR NOT coalesce(janus_catalogo.applicabile(requisito.condizione,minore,o.firma='rappresentante'),false)
      THEN RAISE invalid_parameter_value USING MESSAGE='requisito_non_applicabile'; END IF;
  END IF;
  IF pre AND t<>'recapito' AND requisito.fase IS DISTINCT FROM 'PRE' THEN RAISE serialization_failure; END IF;
  IF NOT pre AND f.stato<>'verifica' THEN RAISE serialization_failure; END IF;
  IF e='confermata' AND NOT coalesce(CASE t
    WHEN 'recapito' THEN (det->>'soggetto'='proprio' AND
        (length(regexp_replace(r.dati->>'telefono','[^0-9]','','g')) BETWEEN 6 AND 15 OR r.dati->>'email' ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
      OR (det->>'soggetto'='rappresentante' AND minore AND o.rappresentante IS NOT NULL
        AND det->>'soggetto_id'=o.rappresentante::text)
    WHEN 'dichiarazione' THEN det->>'testo'=requisito.versione_testo AND det->>'informativa' ~ '^SINT-[A-Z0-9-]{1,80}$'
      AND det->>'firmatario'=o.firma AND (o.firma='propria' OR det->>'soggetto_id'=o.rappresentante::text)
    WHEN 'segreteria' THEN det @> '{"verifica_completa":true}'
    WHEN 'didattica' THEN det->>'carriera' ~ '^SINT-[A-Z0-9-]{1,80}$'
      AND det->'classi'=to_jsonb(o.classi) AND det->>'offerta_id'=o.offerta_id::text
      AND det @> '{"prerequisiti_verificati":true}'
    WHEN 'identita' THEN det->>'identificatore' ~ '^SINT-[A-Z0-9-]{1,80}$' AND det @> '{"conflitti":false}'
    WHEN 'rappresentanza' THEN det->>'soggetto_id'=o.rappresentante::text
      AND det->>'titolo' ~ '^SINT-[A-Z0-9-]{1,80}$' AND det @> '{"potere_dichiarare":true}'
      AND p->>'valida_fino' IS NOT NULL
    WHEN 'documento' THEN det->>'facsimile' ~ '^SINT-[A-Z0-9-]{1,80}$' AND det->>'testo'=requisito.versione_testo
      AND det @> '{"finalizzato":true}'
    ELSE false END,false) THEN RAISE invalid_parameter_value USING MESSAGE='riscontro_incompleto'; END IF;
  IF e='revocata' AND janus_catalogo.esito_evidenza(o,t,k)='da_completare' THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO janus_catalogo.evidenze(domanda_id,revisione,profilo_id,requisito,tipo,esito,fonte,responsabile,valida_fino,dettagli)
  VALUES(o.domanda_id,o.revisione,prof,k,t,e,p->>'fonte',a,(p->>'valida_fino')::timestamptz,det)
  RETURNING id INTO i;
  PERFORM janus_catalogo.log_evento(a,'evidenza_'||e,o.domanda_id,o.revisione,i::text);
  RETURN i;
END
$$;

CREATE FUNCTION janus_catalogo.esegui(a uuid, s uuid, azione text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  ruolo text;
  d janus_iscrizioni.domande;
  r janus_iscrizioni.revisioni;
  o janus_catalogo.proposte;
  f janus_catalogo.flusso;
  rev int := (p->>'revisione')::int;
  regole jsonb;
  fase text;
  val bigint;
  prossimo text;
  incaricato uuid;
  chiavi text[];
BEGIN
  PERFORM set_config('janus_m2.attore',coalesce(a::text,''),true);
  PERFORM set_config('janus_m2.sessione',coalesce(s::text,''),true);
  IF NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=s AND x.user_id=a
      AND (x.not_after IS NULL OR x.not_after>statement_timestamp())) THEN RAISE invalid_authorization_specification; END IF;
  SELECT pa.ruolo INTO ruolo FROM janus_privato.profili_aziendali pa WHERE pa.utente_id=a AND pa.attivo FOR SHARE;
  IF NOT FOUND OR ruolo NOT IN ('Admin','Segreteria','Didattica') THEN RAISE insufficient_privilege; END IF;
  IF p IS NULL OR jsonb_typeof(p)<>'object' OR octet_length(p::text)>8192 THEN RAISE invalid_parameter_value; END IF;
  chiavi := CASE azione
    WHEN 'annualita' THEN ARRAY['codice','servizio_dal','servizio_al','iscrizioni_dal','iscrizioni_al','durante_servizio','riferimento']
    WHEN 'variante' THEN ARRAY['codice','indirizzo','versione_indirizzo','nome']
    WHEN 'profilo' THEN ARRAY['codice','dichiarazione','didattica','documenti','rappresentanza','requisiti']
    WHEN 'offerta' THEN ARRAY['codice','indirizzo','versione_indirizzo','articolazione','versione_articolazione',
      'gold','versione_gold','annualita_id','profilo_id','iscrizioni_dal','iscrizioni_al','servizio_dal','servizio_al',
      'massimo','conferma_didattica','conferma_amministrativa','criterio_compatibilita','classi','coppie_classi','terne_classi']
    WHEN 'compatibilita' THEN ARRAY['a','b','dal','al','esito','riferimento','condizioni']
    WHEN 'autorizza' THEN ARRAY['offerta_id','riferimento']
    WHEN 'pubblica' THEN ARRAY['offerta_id']
    WHEN 'ritira' THEN ARRAY['offerta_id','riferimento']
    WHEN 'offertastato' THEN ARRAY['offerta_id']
    WHEN 'stato' THEN ARRAY['id']
    WHEN 'auditm2' THEN ARRAY['id','prima_di']
    ELSE ARRAY['id','revisione','versione'] || CASE azione
      WHEN 'proponi' THEN ARRAY['offerta_id','classi','rappresentante','firma']
      WHEN 'evidenza' THEN ARRAY['tipo','esito','fonte','requisito','valida_fino','dettagli']
      WHEN 'assegnadidattica' THEN ARRAY['utente_id']
      WHEN 'integra' THEN ARRAY['motivo']
      WHEN 'respingi' THEN ARRAY['motivo']
      ELSE '{}'::text[] END
  END;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p) k WHERE k<>ALL(chiavi)) THEN RAISE invalid_parameter_value; END IF;
  IF azione IN ('annualita','variante','profilo','offerta','compatibilita','autorizza','pubblica','ritira','offertastato') THEN
    IF ruolo<>'Admin' THEN RAISE insufficient_privilege; END IF;
    RETURN janus_catalogo.configura(a,azione,p);
  END IF;
  IF azione IN ('assegnadidattica','approva','respingi','auditm2') AND ruolo<>'Admin' THEN RAISE insufficient_privilege; END IF;
  IF azione IN ('proponi','presenta','avviaverifica','integra') AND ruolo<>'Segreteria' THEN RAISE insufficient_privilege; END IF;
  IF ruolo='Didattica' AND azione<>'evidenza' THEN RAISE insufficient_privilege; END IF;
  IF azione NOT IN ('stato','proponi','presenta','avviaverifica','integra','assegnadidattica','approva','respingi','evidenza','auditm2')
    THEN RAISE invalid_parameter_value; END IF;
  SELECT * INTO d FROM janus_iscrizioni.domande WHERE id=(p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR (ruolo='Segreteria' AND d.assegnata_a IS DISTINCT FROM a) THEN RAISE no_data_found; END IF;
  SELECT * INTO f FROM janus_catalogo.flusso WHERE domanda_id=d.id;
  IF ruolo='Didattica' AND (f.didattica_id IS DISTINCT FROM a OR p->>'tipo' IS DISTINCT FROM 'didattica') THEN
    RAISE no_data_found;
  END IF;
  IF azione='stato' THEN
    RETURN jsonb_build_object('stato',coalesce(f.stato,'bozza'),'revisione',f.revisione,'versione',d.versione);
  ELSIF azione='auditm2' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(storia) ORDER BY id DESC),'[]') FROM (
      SELECT * FROM janus_catalogo.audit WHERE oggetto=d.id AND id<coalesce((p->>'prima_di')::bigint,9223372036854775807)
      ORDER BY id DESC LIMIT 50) storia);
  END IF;
  SELECT * INTO r FROM janus_iscrizioni.revisioni WHERE domanda_id=d.id AND numero=rev;
  IF NOT FOUND OR r.versione_bozza+1<>d.versione OR d.versione IS DISTINCT FROM (p->>'versione')::int THEN
    RAISE serialization_failure USING MESSAGE='revisione_superata';
  END IF;
  SELECT * INTO o FROM janus_catalogo.proposte WHERE domanda_id=d.id AND revisione=rev;
  IF azione='proponi' THEN
    IF f.domanda_id IS NOT NULL AND (f.stato<>'integrazione' OR f.revisione>=rev) THEN RAISE serialization_failure; END IF;
    INSERT INTO janus_catalogo.proposte(domanda_id,revisione,offerta_id,profilo_id,classi,rappresentante,registrata_da,firma)
    VALUES(d.id,rev,(p->>'offerta_id')::uuid,
      (SELECT x.profilo_id FROM janus_catalogo.offerte x WHERE x.id=(p->>'offerta_id')::uuid),
      ARRAY(SELECT c::int FROM jsonb_array_elements_text(p->'classi') c ORDER BY c::int),
      (p->>'rappresentante')::uuid,a,p->>'firma');
    PERFORM janus_catalogo.log_evento(a,azione,d.id,rev);
    RETURN jsonb_build_object('revisione',rev);
  END IF;
  IF o.domanda_id IS NULL THEN RAISE no_data_found; END IF;
  IF azione='evidenza' THEN
    RETURN jsonb_build_object('evidenza_id',janus_catalogo.registra_evidenza(a,o,r,f,ruolo,p));
  END IF;
  IF azione='presenta' THEN
    IF f.domanda_id IS NOT NULL AND (f.stato<>'integrazione' OR f.revisione>=rev) THEN RAISE serialization_failure; END IF;
    PERFORM pg_advisory_xact_lock(733303,2);
    fase := 'PRE';
    prossimo := 'presentata';
  ELSE
    IF f.revisione IS DISTINCT FROM rev THEN RAISE serialization_failure; END IF;
    CASE azione
      WHEN 'avviaverifica' THEN
        IF f.stato<>'presentata' THEN RAISE serialization_failure; END IF;
        prossimo := 'verifica';
      WHEN 'integra' THEN
        IF f.stato<>'verifica' THEN RAISE serialization_failure; END IF;
        IF (p->>'motivo') IS NULL OR p->>'motivo' !~ '^SINT-[A-Z0-9-]{1,80}$' THEN RAISE invalid_parameter_value; END IF;
        prossimo := 'integrazione';
      WHEN 'assegnadidattica' THEN
        IF f.stato<>'verifica' OR f.didattica_id IS NOT NULL THEN RAISE serialization_failure; END IF;
        incaricato := (p->>'utente_id')::uuid;
        PERFORM 1 FROM janus_privato.profili_aziendali pa
          WHERE pa.utente_id=incaricato AND pa.attivo AND pa.ruolo='Didattica' FOR SHARE;
        IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
        UPDATE janus_catalogo.flusso SET didattica_id=incaricato WHERE domanda_id=d.id;
        PERFORM janus_catalogo.log_evento(a,azione,d.id,rev,incaricato::text);
        RETURN jsonb_build_object('stato',f.stato,'revisione',rev);
      ELSE
        IF f.stato<>'verifica' THEN RAISE serialization_failure; END IF;
        IF azione='respingi' AND (p->>'motivo' IS NULL OR p->>'motivo' !~ '^SINT-[A-Z0-9-]{1,80}$') THEN RAISE invalid_parameter_value; END IF;
        fase := 'APP';
        prossimo := CASE azione WHEN 'approva' THEN 'approvata' ELSE 'respinta' END;
    END CASE;
  END IF;
  IF fase IS NOT NULL THEN
    regole := janus_catalogo.valuta(d,r,o,f,fase,ruolo);
    INSERT INTO janus_catalogo.valutazioni(domanda_id,revisione,fase,regole,attore)
    VALUES(d.id,rev,fase,regole,a) RETURNING id INTO val;
    PERFORM janus_catalogo.log_evento(a,'valutazione_'||fase,d.id,rev,val::text);
    IF EXISTS(SELECT 1 FROM jsonb_each(regole) x WHERE (x.value->>'bloccante')::boolean) THEN
      RETURN jsonb_build_object('esito','bloccata','regole',regole,'valutazione_id',val);
    END IF;
  END IF;
  IF fase='PRE' THEN
    INSERT INTO janus_catalogo.flusso(domanda_id,revisione,stato,presentata_il)
    VALUES(d.id,rev,prossimo,(statement_timestamp() AT TIME ZONE 'Europe/Rome')::date)
    ON CONFLICT (domanda_id) DO UPDATE SET revisione=excluded.revisione,stato=excluded.stato,
      presentata_il=excluded.presentata_il,didattica_id=NULL;
  ELSE
    UPDATE janus_catalogo.flusso SET stato=prossimo WHERE domanda_id=d.id;
  END IF;
  IF fase='APP' THEN
    INSERT INTO janus_catalogo.decisioni(domanda_id,revisione,valutazione_id,esito,motivo,attore)
    VALUES(d.id,rev,val,prossimo,p->>'motivo',a);
  END IF;
  PERFORM janus_catalogo.log_evento(a,azione,d.id,rev,CASE WHEN azione='integra' THEN p->>'motivo' END);
  RETURN jsonb_build_object('stato',prossimo,'revisione',rev,'regole',regole,'valutazione_id',val);
END
$$;

ALTER FUNCTION janus_catalogo.esegui(uuid,uuid,text,jsonb) OWNER TO janus_m2_exec;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA janus_catalogo FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_catalogo TO janus_m2_exec;
GRANT EXECUTE ON FUNCTION janus_catalogo.esegui(uuid,uuid,text,jsonb) TO janus_m1_gateway;
COMMIT;
