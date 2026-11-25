BEGIN;
DO $$
BEGIN
  IF current_database()<>'janus_m0' OR current_setting('janus.m4_local',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'M4 richiede la base sintetica locale janus_m0'; END IF;
END
$$;
CREATE ROLE janus_m4_exec NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA janus_attivazione;
REVOKE ALL ON SCHEMA janus_attivazione FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA janus_attivazione TO janus_m4_exec, janus_m1_gateway;
GRANT USAGE ON SCHEMA janus_iscrizioni,janus_catalogo,janus_economia,janus_privato,auth,public TO janus_m4_exec;
ALTER TABLE janus_catalogo.flusso DROP CONSTRAINT flusso_stato_check;
ALTER TABLE janus_catalogo.flusso ADD CHECK (stato IN ('presentata','verifica','integrazione','approvata','respinta','attivata'));
ALTER TABLE janus_catalogo.decisioni DROP CONSTRAINT decisioni_pkey;
ALTER TABLE janus_catalogo.decisioni ADD PRIMARY KEY(domanda_id,revisione);
ALTER TABLE janus_catalogo.decisioni ADD UNIQUE(domanda_id,revisione,valutazione_id);
ALTER TABLE janus_catalogo.proposte ADD UNIQUE(domanda_id,revisione,offerta_id);
ALTER TABLE janus_economia.conferme ADD UNIQUE(condizione,domanda,revisione);

-- Continua il ciclo contabile M3 dopo l'attivazione. La conferma resta riservata
-- alla fase approvata. Prima di adattare la funzione verifica la baseline.
DO $$
DECLARE
  originale text := pg_get_functiondef('janus_economia.esegui(uuid,uuid,text,jsonb)'::regprocedure);
  aggiornato text;
BEGIN
  IF strpos(originale, 'stato NOT IN (''presentata'',''verifica'',''approvata'')')=0
    OR strpos(originale, 'IF NOT confermata OR stato<>''approvata'' THEN')=0 THEN
    RAISE EXCEPTION 'Contratto M3 inatteso';
  END IF;
  aggiornato := replace(originale,'stato NOT IN (''presentata'',''verifica'',''approvata'')',
    'stato NOT IN (''presentata'',''verifica'',''approvata'',''attivata'')');
  EXECUTE replace(aggiornato,'IF NOT confermata OR stato<>''approvata'' THEN',
    'IF NOT confermata OR stato NOT IN (''approvata'',''attivata'') THEN');
END
$$;

CREATE DOMAIN janus_attivazione.fonte AS text CHECK(VALUE ~ '^SINT-[A-Z0-9-]{1,80}$');
CREATE DOMAIN janus_attivazione.identificatore AS text CHECK(VALUE ~ '^SINT[A-Z0-9]{12}$');
CREATE TABLE janus_attivazione.riconciliazioni (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domanda uuid NOT NULL, revisione int NOT NULL, prova_identita bigint NOT NULL REFERENCES janus_catalogo.evidenze,
  codice janus_attivazione.identificatore NOT NULL,
  esito text NOT NULL CHECK(esito IN ('nuovo','esistente','ambiguo','incompatibile')),
  atteso uuid REFERENCES public.studenti,
  referente_prova bigint REFERENCES janus_catalogo.evidenze, referente_codice janus_attivazione.identificatore,
  referente_nome janus_attivazione.fonte, referente_cognome janus_attivazione.fonte, relazione text,
  fonte janus_attivazione.fonte NOT NULL, operatore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY(domanda,revisione) REFERENCES janus_catalogo.proposte,
  UNIQUE(id,domanda,revisione),
  CHECK((esito='esistente')=(atteso IS NOT NULL)),
  CHECK((referente_prova IS NULL AND referente_codice IS NULL AND referente_nome IS NULL
      AND referente_cognome IS NULL AND relazione IS NULL) OR
    (referente_prova IS NOT NULL AND referente_codice IS NOT NULL AND referente_nome IS NOT NULL
      AND referente_cognome IS NOT NULL AND relazione IN ('madre','padre','tutore_legale') AND relazione IS NOT NULL)),
  CHECK(referente_codice IS DISTINCT FROM codice)
);
CREATE INDEX m4_riconciliazioni ON janus_attivazione.riconciliazioni(domanda,revisione,id DESC);
CREATE TABLE janus_attivazione.revoche (
  domanda uuid NOT NULL, revisione int NOT NULL, decisione bigint NOT NULL,
  motivo janus_attivazione.fonte NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(domanda,revisione),
  FOREIGN KEY(domanda,revisione,decisione) REFERENCES janus_catalogo.decisioni(domanda_id,revisione,valutazione_id)
);
CREATE TABLE janus_attivazione.prerequisiti (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offerta uuid NOT NULL REFERENCES janus_catalogo.offerte,
  richiesto boolean NOT NULL, fonte janus_attivazione.fonte NOT NULL,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE(id,offerta)
);
CREATE INDEX m4_prerequisiti ON janus_attivazione.prerequisiti(offerta,id DESC);
CREATE TABLE janus_attivazione.riscontri_didattici (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domanda uuid NOT NULL, revisione int NOT NULL, offerta uuid NOT NULL, prerequisito bigint NOT NULL,
  esito text NOT NULL CHECK(esito IN ('verificato','incompatibile','revocato')),
  valida_fino timestamptz NOT NULL, fonte janus_attivazione.fonte NOT NULL,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY(domanda,revisione,offerta) REFERENCES janus_catalogo.proposte(domanda_id,revisione,offerta_id),
  FOREIGN KEY(prerequisito,offerta) REFERENCES janus_attivazione.prerequisiti(id,offerta),
  CHECK(valida_fino>data)
);
CREATE INDEX m4_riscontri ON janus_attivazione.riscontri_didattici(domanda,revisione,id DESC);
CREATE TABLE janus_attivazione.iscrizioni (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  riferimento text NOT NULL UNIQUE, studente uuid NOT NULL REFERENCES public.studenti,
  domanda uuid NOT NULL UNIQUE, revisione int NOT NULL, decisione bigint NOT NULL,
  offerta uuid NOT NULL, condizione uuid NOT NULL, riconciliazione bigint NOT NULL,
  referente uuid REFERENCES public.referenti,
  servizio daterange NOT NULL, stato text NOT NULL DEFAULT 'attiva' CHECK(stato='attiva'),
  fotografia jsonb NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE(id,offerta),
  FOREIGN KEY(domanda,revisione,decisione) REFERENCES janus_catalogo.decisioni(domanda_id,revisione,valutazione_id),
  FOREIGN KEY(domanda,revisione,offerta) REFERENCES janus_catalogo.proposte(domanda_id,revisione,offerta_id),
  FOREIGN KEY(condizione,domanda,revisione) REFERENCES janus_economia.conferme(condizione,domanda,revisione),
  FOREIGN KEY(riconciliazione,domanda,revisione) REFERENCES janus_attivazione.riconciliazioni(id,domanda,revisione),
  CHECK(riferimento='ATT-'||domanda::text), CHECK(NOT isempty(servizio))
);
CREATE INDEX m4_studente_iscrizioni ON janus_attivazione.iscrizioni(studente);
CREATE TABLE janus_attivazione.classi (
  iscrizione uuid NOT NULL, offerta uuid NOT NULL, classe int NOT NULL,
  PRIMARY KEY(iscrizione,classe),
  FOREIGN KEY(iscrizione,offerta) REFERENCES janus_attivazione.iscrizioni(id,offerta),
  FOREIGN KEY(offerta,classe) REFERENCES janus_catalogo.classi_offerta
);
CREATE TABLE janus_attivazione.esiti (
  chiave uuid PRIMARY KEY, iscrizione uuid NOT NULL REFERENCES janus_attivazione.iscrizioni,
  attore uuid NOT NULL REFERENCES auth.users, creato_il timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE janus_attivazione.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domanda uuid, revisione int, offerta uuid REFERENCES janus_catalogo.offerte,
  operazione text NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  dati jsonb NOT NULL DEFAULT '{}', data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY(domanda,revisione) REFERENCES janus_catalogo.proposte
);
CREATE INDEX m4_audit ON janus_attivazione.audit(domanda,id DESC);

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='janus_attivazione' LOOP
    EXECUTE format('ALTER TABLE janus_attivazione.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE janus_attivazione.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY m4_runtime ON janus_attivazione.%I TO janus_m4_exec USING (true) WITH CHECK (true)',t);
    EXECUTE format('CREATE TRIGGER m4_immutabile BEFORE UPDATE OR DELETE OR TRUNCATE ON janus_attivazione.%I
      FOR EACH STATEMENT EXECUTE FUNCTION janus_iscrizioni.blocca_storico()',t);
  END LOOP;
END
$$;
GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA janus_attivazione TO janus_m4_exec;
REVOKE ALL ON ALL TABLES IN SCHEMA janus_attivazione FROM PUBLIC,anon,authenticated,service_role,janus_m1_gateway;

GRANT SELECT(id,user_id,not_after), UPDATE(not_after) ON auth.sessions TO janus_m4_exec;
CREATE POLICY m4_sessione ON auth.sessions FOR SELECT TO janus_m4_exec USING(
  id=nullif(current_setting('janus_m4.sessione',true),'')::uuid AND user_id=nullif(current_setting('janus_m4.attore',true),'')::uuid
);
CREATE POLICY m4_lock_sessione ON auth.sessions FOR UPDATE TO janus_m4_exec USING(true) WITH CHECK(false);
GRANT SELECT(utente_id,ruolo,attivo), UPDATE(attivo) ON janus_privato.profili_aziendali TO janus_m4_exec;
CREATE POLICY m4_profili ON janus_privato.profili_aziendali FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_lock_profili ON janus_privato.profili_aziendali FOR UPDATE TO janus_m4_exec USING(true) WITH CHECK(false);
GRANT SELECT,UPDATE(versione) ON janus_iscrizioni.domande TO janus_m4_exec;
CREATE POLICY m4_domande ON janus_iscrizioni.domande FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_lock_domande ON janus_iscrizioni.domande FOR UPDATE TO janus_m4_exec USING(true) WITH CHECK(false);

DO $$
DECLARE elemento text;
DECLARE v text[];
BEGIN
  FOREACH elemento IN ARRAY ARRAY[
    'janus_iscrizioni.revisioni','janus_catalogo.proposte','janus_catalogo.flusso','janus_catalogo.decisioni',
    'janus_catalogo.valutazioni','janus_catalogo.evidenze','janus_catalogo.offerte','janus_catalogo.pubblicazioni',
    'janus_catalogo.ritiri','janus_catalogo.compatibilita','janus_catalogo.profili','janus_catalogo.requisiti',
    'janus_economia.condizioni','janus_economia.conferme','janus_economia.politiche','janus_economia.evidenze',
    'janus_economia.rate','janus_economia.movimenti','janus_economia.allocazioni','janus_economia.verifiche','janus_economia.solleciti'
  ] LOOP
    v := string_to_array(elemento,'.');
    EXECUTE format('GRANT SELECT ON %I.%I TO janus_m4_exec',v[1],v[2]);
    EXECUTE format('CREATE POLICY m4_read ON %I.%I FOR SELECT TO janus_m4_exec USING(true)',v[1],v[2]);
  END LOOP;
END
$$;
GRANT UPDATE(stato) ON janus_catalogo.flusso TO janus_m4_exec;
CREATE POLICY m4_flusso ON janus_catalogo.flusso FOR UPDATE TO janus_m4_exec USING(stato='approvata')
  WITH CHECK(stato IN ('attivata','integrazione'));
GRANT INSERT(domanda_id,revisione,profilo_id,requisito,tipo,esito,fonte,responsabile,dettagli)
  ON janus_catalogo.evidenze TO janus_m4_exec;
CREATE POLICY m4_revoca_prova ON janus_catalogo.evidenze FOR INSERT TO janus_m4_exec WITH CHECK(esito='revocata');
GRANT EXECUTE ON FUNCTION janus_catalogo.nascita(jsonb),
  janus_catalogo.valuta(janus_iscrizioni.domande,janus_iscrizioni.revisioni,janus_catalogo.proposte,janus_catalogo.flusso,text,text),
  janus_catalogo.esito_evidenza(janus_catalogo.proposte,text,text),
  janus_catalogo.requisiti_esito(janus_catalogo.proposte,janus_catalogo.profili,text,boolean,boolean),
  janus_catalogo.applicabile(text,boolean,boolean) TO janus_m4_exec;
GRANT EXECUTE ON FUNCTION janus_economia.valuta(janus_economia.condizioni,boolean),
  janus_economia.bilancio(uuid),janus_economia.oggi() TO janus_m4_exec;

GRANT SELECT(id,nome,cognome,stato), INSERT(codice,nome,cognome) ON public.studenti TO janus_m4_exec;
CREATE POLICY m4_studenti_read ON public.studenti FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_studenti_insert ON public.studenti FOR INSERT TO janus_m4_exec WITH CHECK(codice ~ '^SINT-[A-Z0-9]{12}$');
GRANT SELECT(studente_id,codice_fiscale,data_nascita), INSERT(studente_id,codice_fiscale,data_nascita,comune,provincia)
  ON public.studenti_dati_personali TO janus_m4_exec;
CREATE POLICY m4_dati_read ON public.studenti_dati_personali FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_dati_insert ON public.studenti_dati_personali FOR INSERT TO janus_m4_exec WITH CHECK(codice_fiscale ~ '^SINT[A-Z0-9]{12}$');
GRANT SELECT(id,codice_fiscale,nome,cognome), INSERT(codice_fiscale,nome,cognome) ON public.referenti TO janus_m4_exec;
CREATE POLICY m4_referente_read ON public.referenti FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_referente_insert ON public.referenti FOR INSERT TO janus_m4_exec WITH CHECK(codice_fiscale ~ '^SINT[A-Z0-9]{12}$');
GRANT SELECT(studente_id,referente_id,relazione,rappresentanza_verificata),
  INSERT(studente_id,referente_id,relazione,qualifiche,rappresentanza_verificata,rappresentanza_verificata_il,rappresentanza_verificata_da)
  ON public.studenti_referenti TO janus_m4_exec;
CREATE POLICY m4_legami_read ON public.studenti_referenti FOR SELECT TO janus_m4_exec USING(true);
CREATE POLICY m4_legami_insert ON public.studenti_referenti FOR INSERT TO janus_m4_exec WITH CHECK(
  rappresentanza_verificata AND qualifiche=ARRAY['rappresentante_legale']
);

CREATE FUNCTION janus_attivazione.regola(esito text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT jsonb_build_object('versione',1,'esito',esito,'bloccante',esito NOT IN ('superata','non_applicabile'))
$$;

CREATE FUNCTION janus_attivazione.compatibilita(stud uuid, proposta janus_catalogo.proposte, off janus_catalogo.offerte)
RETURNS text LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  attiva record;
  coppia janus_catalogo.compatibilita;
  precedente boolean := false;
BEGIN
  IF off.criterio_compatibilita IS NULL OR off.servizio IS NULL THEN RETURN 'non_configurata'; END IF;
  IF EXISTS(SELECT 1 FROM janus_catalogo.ritiri r WHERE r.offerta_id=off.id) THEN RETURN 'bloccante'; END IF;
  IF stud IS NULL THEN RETURN 'non_applicabile'; END IF;
  FOR attiva IN
    SELECT i.id,i.offerta,i.servizio FROM janus_attivazione.iscrizioni i
    WHERE i.studente=stud AND i.servizio && off.servizio AND i.stato='attiva'
  LOOP
    precedente := true;
    IF attiva.offerta=off.id OR EXISTS (SELECT 1 FROM janus_attivazione.classi c
        WHERE c.iscrizione=attiva.id AND c.classe=ANY(proposta.classi)) THEN RETURN 'bloccante'; END IF;
    SELECT * INTO coppia FROM janus_catalogo.compatibilita x
      WHERE x.a=least(attiva.offerta,off.id) AND x.b=greatest(attiva.offerta,off.id)
      ORDER BY x.versione DESC LIMIT 1;
    IF coppia.id IS NULL OR NOT (attiva.servizio * off.servizio) <@ coppia.periodo THEN RETURN 'non_configurata'; END IF;
    IF coppia.esito<>'compatibili' THEN RETURN 'bloccante'; END IF;
  END LOOP;
  IF EXISTS(
    WITH sovrapposte AS (
      SELECT i.id,i.servizio FROM janus_attivazione.iscrizioni i
      WHERE i.studente=stud AND i.servizio && off.servizio AND i.stato='attiva'
    ), istanti AS (
      SELECT lower(off.servizio) AS giorno UNION SELECT greatest(lower(servizio),lower(off.servizio)) FROM sovrapposte
    )
    SELECT 1 FROM istanti t JOIN sovrapposte s ON s.servizio @> t.giorno
      JOIN janus_attivazione.classi c ON c.iscrizione=s.id
      GROUP BY t.giorno HAVING count(*)+cardinality(proposta.classi)>3
  ) THEN RETURN 'bloccante'; END IF;
  RETURN CASE WHEN precedente THEN 'superata' ELSE 'non_applicabile' END;
END
$$;

CREATE FUNCTION janus_attivazione.riscontro_identita(r janus_iscrizioni.revisioni, o janus_catalogo.proposte,
  rc janus_attivazione.riconciliazioni)
RETURNS TABLE(esito text, studente uuid, referente uuid) LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE
  nata date := janus_catalogo.nascita(r.dati);
  persona record;
  rappresentante record;
  evidenza janus_catalogo.evidenze;
BEGIN
  esito := 'bloccante';
  SELECT * INTO evidenza FROM janus_catalogo.evidenze e
    WHERE e.domanda_id=o.domanda_id AND e.revisione=o.revisione AND e.tipo='identita' ORDER BY e.id DESC LIMIT 1;
  IF rc.id IS NULL OR rc.prova_identita IS DISTINCT FROM evidenza.id OR rc.esito IN ('ambiguo','incompatibile')
    OR janus_catalogo.esito_evidenza(o,'identita')<>'superata'
    OR replace(evidenza.dettagli->>'identificatore','-','') IS DISTINCT FROM rc.codice::text
    OR nata IS NULL OR nata>janus_economia.oggi()
    OR NOT coalesce((r.dati->>'nome') ~ '^SINT-[A-Z0-9-]{1,72}$' AND
      (r.dati->>'cognome') ~ '^SINT-[A-Z0-9-]{1,72}$' AND (r.dati->>'comune_residenza') ~ '^SINT-[A-Z0-9-]{1,72}$',false)
  THEN RETURN NEXT; RETURN; END IF;
  -- Per intercettare anche due identificatori divergenti con gli stessi dati deboli.
  PERFORM pg_advisory_xact_lock(733304,hashtext(lower(r.dati->>'nome')||'|'||lower(r.dati->>'cognome')||'|'||nata));
  PERFORM pg_advisory_xact_lock(733305,hashtext(rc.codice::text));
  SELECT s.id,s.nome,s.cognome,s.stato,d.data_nascita INTO persona FROM public.studenti s
    JOIN public.studenti_dati_personali d ON d.studente_id=s.id WHERE d.codice_fiscale=rc.codice;
  IF rc.esito='esistente' THEN
    IF persona.id IS DISTINCT FROM rc.atteso OR persona.nome IS DISTINCT FROM r.dati->>'nome'
      OR persona.cognome IS DISTINCT FROM r.dati->>'cognome' OR persona.data_nascita IS DISTINCT FROM nata
      OR persona.stato IS DISTINCT FROM 'attivo' OR (r.studente_id IS NOT NULL AND r.studente_id<>persona.id)
    THEN RETURN NEXT; RETURN; END IF;
    studente := persona.id;
  ELSIF persona.id IS NOT NULL OR r.studente_id IS NOT NULL OR EXISTS(
    SELECT 1 FROM public.studenti s LEFT JOIN public.studenti_dati_personali d ON d.studente_id=s.id
      WHERE lower(s.nome)=lower(r.dati->>'nome') AND lower(s.cognome)=lower(r.dati->>'cognome')
      AND (d.data_nascita IS NULL OR d.data_nascita=nata)
  ) THEN RETURN NEXT; RETURN; END IF;
  IF rc.referente_prova IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(733308,hashtext(lower(rc.referente_nome)||'|'||lower(rc.referente_cognome)));
    PERFORM pg_advisory_xact_lock(733306,hashtext(rc.referente_codice::text));
    SELECT * INTO evidenza FROM janus_catalogo.evidenze e
      WHERE e.domanda_id=o.domanda_id AND e.revisione=o.revisione AND e.tipo='rappresentanza' ORDER BY e.id DESC LIMIT 1;
    IF evidenza.id IS DISTINCT FROM rc.referente_prova
      OR janus_catalogo.esito_evidenza(o,'rappresentanza')<>'superata'
      OR evidenza.dettagli->>'soggetto_id' IS DISTINCT FROM o.rappresentante::text
      THEN RETURN NEXT; RETURN; END IF;
    SELECT v.id,v.nome,v.cognome INTO rappresentante FROM public.referenti v WHERE v.codice_fiscale=rc.referente_codice;
    IF rappresentante.id IS NOT NULL AND (rappresentante.nome<>rc.referente_nome OR rappresentante.cognome<>rc.referente_cognome
      OR EXISTS(SELECT 1 FROM public.studenti_referenti sr WHERE sr.studente_id=studente AND sr.referente_id=rappresentante.id
         AND (sr.relazione<>rc.relazione OR NOT sr.rappresentanza_verificata))) THEN RETURN NEXT; RETURN; END IF;
    IF rappresentante.id IS NULL AND EXISTS(SELECT 1 FROM public.referenti v
      WHERE lower(v.nome)=lower(rc.referente_nome) AND lower(v.cognome)=lower(rc.referente_cognome)) THEN RETURN NEXT; RETURN; END IF;
    referente := rappresentante.id;
  END IF;
  esito := 'superata';
  RETURN NEXT;
END
$$;

CREATE FUNCTION janus_attivazione.fotografia(o janus_catalogo.proposte, cf janus_economia.condizioni,
  off janus_catalogo.offerte, pr bigint, regole jsonb) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object(
    'offerta_versione',off.versione, 'indirizzo',off.indirizzo,'indirizzo_versione',off.versione_indirizzo,
    'articolazione',off.articolazione,'articolazione_versione',off.versione_articolazione,
    'gold',off.gold,'gold_versione',off.versione_gold,'annualita',off.annualita_id,'profilo',o.profilo_id,
    'classi',o.classi,'regole',regole,'riscontro_didattico',pr,
    'documentali',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
      SELECT DISTINCT ON (e.tipo,e.requisito) e.tipo,e.requisito,e.id,e.esito
      FROM janus_catalogo.evidenze e WHERE e.domanda_id=o.domanda_id AND e.revisione=o.revisione
      ORDER BY e.tipo,e.requisito,e.id DESC) x),'[]'),
    'economici',jsonb_build_object('politica',cf.politica_id,'tariffa',cf.tariffa_id,
      'netto_verificato',coalesce((SELECT sum(b.verificato) FROM janus_economia.bilancio(cf.id) b),0),
      'riscontri',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
        SELECT DISTINCT ON (e.tipo) e.tipo,e.id,e.esito FROM janus_economia.evidenze e
        WHERE e.condizione=cf.id ORDER BY e.tipo,e.id DESC) x),'[]'),
      'movimenti',coalesce((SELECT jsonb_agg(m.id ORDER BY m.id) FROM janus_economia.movimenti m
        JOIN janus_economia.verifiche v ON v.movimento=m.id AND v.esito='verificato'
        WHERE m.condizione=cf.id),'[]'))
  )
$$;

CREATE FUNCTION janus_attivazione.dto(i janus_attivazione.iscrizioni) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('esito','attivata','iscrizione',i.id,'studente',i.studente,'domanda',i.domanda,
    'revisione',i.revisione,'decisione',i.decisione,'riferimento',i.riferimento,'data',i.data,
    'regole',i.fotografia->'regole','classi',i.fotografia->'classi')
$$;

CREATE FUNCTION janus_attivazione.esegui(a uuid,s uuid,op text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  ruolo text;
  d janus_iscrizioni.domande;
  r janus_iscrizioni.revisioni;
  o janus_catalogo.proposte;
  f janus_catalogo.flusso;
  f_attuale janus_catalogo.flusso;
  off janus_catalogo.offerte;
  pf janus_catalogo.profili;
  dec janus_catalogo.decisioni;
  cf janus_economia.condizioni;
  rc janus_attivazione.riconciliazioni;
  cpr janus_attivazione.prerequisiti;
  vpr janus_attivazione.riscontri_didattici;
  e janus_catalogo.evidenze;
  rapp janus_catalogo.evidenze;
  ins janus_attivazione.iscrizioni;
  esito_chiave janus_attivazione.esiti;
  chiavi text[];
  k uuid;
  iscrizione_id uuid;
  rep uuid;
  stu uuid;
  identita text;
  app jsonb;
  regole jsonb;
  oggi date := janus_economia.oggi();
  nata date;
  minore boolean;
  rapp_richiesta boolean;
  rev int;
  decisione_attesa bigint;
  prova bigint;
  tipologia text;
  prerequisito_esito text;
BEGIN
  PERFORM set_config('janus_m4.attore',coalesce(a::text,''),true);
  PERFORM set_config('janus_m4.sessione',coalesce(s::text,''),true);
  PERFORM 1 FROM auth.sessions x WHERE x.id=s AND x.user_id=a AND (x.not_after IS NULL OR x.not_after>statement_timestamp()) FOR SHARE;
  IF NOT FOUND THEN RAISE invalid_authorization_specification; END IF;
  SELECT x.ruolo INTO ruolo FROM janus_privato.profili_aziendali x WHERE x.utente_id=a AND x.attivo FOR SHARE;
  IF NOT FOUND OR ruolo NOT IN ('Admin','Segreteria','Didattica') THEN RAISE insufficient_privilege; END IF;
  IF p IS NULL OR jsonb_typeof(p)<>'object' OR octet_length(p::text)>8192 THEN RAISE invalid_parameter_value; END IF;
  chiavi := CASE op
    WHEN 'configuraprerequisito' THEN ARRAY['offerta','richiesto','fonte']
    ELSE ARRAY['domanda','revisione'] || CASE op
      WHEN 'attiva' THEN ARRAY['chiave','decisione']
      WHEN 'riconcilia' THEN ARRAY['esito','atteso','fonte','referente_codice','referente_nome','referente_cognome','relazione']
      WHEN 'revoca' THEN ARRAY['fonte']
      WHEN 'revocaprova' THEN ARRAY['prova','fonte']
      WHEN 'riscontrodidattico' THEN ARRAY['esito','valida_fino','fonte']
      WHEN 'audit' THEN ARRAY['prima_di']
      ELSE '{}'::text[] END
    END;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p) AS j(campo) WHERE j.campo<>ALL(chiavi)) THEN RAISE invalid_parameter_value; END IF;
  IF op IN ('configuraprerequisito','riconcilia','revoca','revocaprova','audit') AND ruolo<>'Admin'
    OR op='attiva' AND ruolo<>'Segreteria'
    OR op='riscontrodidattico' AND ruolo<>'Didattica'
    OR ruolo='Didattica' AND op<>'riscontrodidattico' THEN RAISE insufficient_privilege; END IF;
  IF op='configuraprerequisito' THEN
    PERFORM pg_advisory_xact_lock(733303,2);
    INSERT INTO janus_attivazione.prerequisiti(offerta,richiesto,fonte,attore)
      VALUES((p->>'offerta')::uuid,(p->>'richiesto')::boolean,p->>'fonte',a) RETURNING id INTO prova;
    INSERT INTO janus_attivazione.audit(offerta,operazione,attore,dati)
      VALUES((p->>'offerta')::uuid,op,a,jsonb_build_object('configurazione',prova));
    RETURN jsonb_build_object('id',prova);
  END IF;
  IF op NOT IN ('stato','decisione','audit','attiva','riconcilia','revoca','revocaprova','riscontrodidattico')
    THEN RAISE invalid_parameter_value; END IF;
  rev := (p->>'revisione')::int;
  IF rev IS NULL OR rev<1 THEN RAISE invalid_parameter_value; END IF;
  SELECT * INTO d FROM janus_iscrizioni.domande x WHERE id=(p->>'domanda')::uuid FOR UPDATE;
  IF NOT FOUND OR (ruolo='Segreteria' AND d.assegnata_a IS DISTINCT FROM a) THEN RAISE no_data_found; END IF;
  SELECT * INTO f FROM janus_catalogo.flusso WHERE domanda_id=d.id;
  IF NOT FOUND OR (ruolo='Didattica' AND f.didattica_id IS DISTINCT FROM a) THEN RAISE no_data_found; END IF;
  SELECT * INTO dec FROM janus_catalogo.decisioni WHERE domanda_id=d.id AND revisione=rev;
  SELECT * INTO ins FROM janus_attivazione.iscrizioni x WHERE x.domanda=d.id;
  IF op='stato' THEN
    RETURN CASE WHEN ins.revisione=rev THEN janus_attivazione.dto(ins)
      ELSE jsonb_build_object('esito',CASE WHEN f.revisione=rev THEN f.stato ELSE 'superata' END,'revisione',rev) END;
  ELSIF op='decisione' THEN
    RETURN jsonb_build_object('decisione',dec.valutazione_id,'revisione',rev,'esito',dec.esito);
  ELSIF op='audit' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC),'[]') FROM (
      SELECT * FROM janus_attivazione.audit x WHERE x.domanda=d.id AND x.revisione=rev
      AND x.id<coalesce((p->>'prima_di')::bigint,9223372036854775807) ORDER BY x.id DESC LIMIT 50) x);
  END IF;
  IF op='attiva' THEN
    k := (p->>'chiave')::uuid;
    decisione_attesa := (p->>'decisione')::bigint;
    IF k IS NULL OR decisione_attesa IS NULL THEN RAISE invalid_parameter_value; END IF;
    PERFORM pg_advisory_xact_lock(733307,hashtext(k::text));
    SELECT * INTO esito_chiave FROM janus_attivazione.esiti WHERE chiave=k;
    IF esito_chiave.chiave IS NOT NULL AND esito_chiave.iscrizione IS DISTINCT FROM ins.id THEN
      RAISE serialization_failure USING MESSAGE='chiave_incompatibile'; END IF;
    IF ins.id IS NOT NULL THEN
      IF ins.revisione<>rev OR ins.decisione<>decisione_attesa OR f.stato<>'attivata' OR f.revisione<>rev
        THEN RAISE serialization_failure; END IF;
      IF esito_chiave.chiave IS NULL THEN INSERT INTO janus_attivazione.esiti(chiave,iscrizione,attore) VALUES(k,ins.id,a); END IF;
      RETURN janus_attivazione.dto(ins);
    END IF;
  END IF;
  SELECT * INTO o FROM janus_catalogo.proposte WHERE domanda_id=d.id AND revisione=rev;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  SELECT * INTO r FROM janus_iscrizioni.revisioni WHERE domanda_id=d.id AND numero=rev;
  SELECT * INTO off FROM janus_catalogo.offerte WHERE id=o.offerta_id;
  SELECT * INTO pf FROM janus_catalogo.profili WHERE id=o.profilo_id;
  nata := janus_catalogo.nascita(r.dati);
  minore := nata+interval '18 years'>oggi;
  rapp_richiesta := minore OR o.firma='rappresentante' OR pf.rappresentanza='richiesto';

  IF op<>'attiva' THEN
    IF f.revisione IS DISTINCT FROM rev OR f.stato<>'approvata' OR dec.esito IS DISTINCT FROM 'approvata'
      THEN RAISE serialization_failure; END IF;
    IF op='revoca' THEN
      INSERT INTO janus_attivazione.revoche(domanda,revisione,decisione,motivo,attore)
        VALUES(d.id,rev,dec.valutazione_id,p->>'fonte',a);
      UPDATE janus_catalogo.flusso SET stato='integrazione' WHERE domanda_id=d.id;
    ELSIF op='revocaprova' THEN
      SELECT * INTO STRICT e FROM janus_catalogo.evidenze x WHERE x.id=(p->>'prova')::bigint AND x.domanda_id=d.id
        AND x.revisione=rev AND x.esito='confermata' AND x.tipo IN ('dichiarazione','documento','rappresentanza','identita','didattica','segreteria');
      IF EXISTS(SELECT 1 FROM janus_catalogo.evidenze x WHERE x.domanda_id=d.id AND x.revisione=rev
        AND x.tipo=e.tipo AND x.requisito IS NOT DISTINCT FROM e.requisito AND x.id>e.id) THEN RAISE serialization_failure; END IF;
      INSERT INTO janus_catalogo.evidenze(domanda_id,revisione,profilo_id,requisito,tipo,esito,fonte,responsabile,dettagli)
        VALUES(d.id,rev,o.profilo_id,e.requisito,e.tipo,'revocata',p->>'fonte',a,'{}') RETURNING id INTO prova;
    ELSIF op='riconcilia' THEN
      SELECT * INTO STRICT e FROM janus_catalogo.evidenze x WHERE x.domanda_id=d.id AND x.revisione=rev
        AND x.tipo='identita' ORDER BY x.id DESC LIMIT 1;
      tipologia := p->>'esito';
      IF janus_catalogo.esito_evidenza(o,'identita')<>'superata'
        OR NOT coalesce(e.dettagli->>'identificatore' ~ '^SINT-[A-Z0-9]{12}$',false)
      THEN RAISE invalid_parameter_value; END IF;
      IF rapp_richiesta AND tipologia IN ('nuovo','esistente') THEN
        SELECT * INTO STRICT rapp FROM janus_catalogo.evidenze x WHERE x.domanda_id=d.id AND x.revisione=rev
          AND x.tipo='rappresentanza' ORDER BY x.id DESC LIMIT 1;
        IF janus_catalogo.esito_evidenza(o,'rappresentanza')<>'superata' OR p->>'referente_codice' IS NULL
          THEN RAISE invalid_parameter_value; END IF;
      ELSIF p->>'referente_codice' IS NOT NULL THEN RAISE invalid_parameter_value;
      END IF;
      INSERT INTO janus_attivazione.riconciliazioni(domanda,revisione,prova_identita,codice,esito,atteso,
        referente_prova,referente_codice,referente_nome,referente_cognome,relazione,fonte,operatore)
      VALUES(d.id,rev,e.id,replace(e.dettagli->>'identificatore','-',''),tipologia,(p->>'atteso')::uuid,
        rapp.id,p->>'referente_codice',p->>'referente_nome',p->>'referente_cognome',p->>'relazione',p->>'fonte',a)
      RETURNING id INTO prova;
    ELSE
      PERFORM pg_advisory_xact_lock_shared(733303,2);
      SELECT * INTO STRICT cpr FROM janus_attivazione.prerequisiti x WHERE x.offerta=off.id AND x.richiesto
        AND x.id=(SELECT max(y.id) FROM janus_attivazione.prerequisiti y WHERE y.offerta=off.id);
      INSERT INTO janus_attivazione.riscontri_didattici(domanda,revisione,offerta,prerequisito,esito,valida_fino,fonte,attore)
        VALUES(d.id,rev,off.id,cpr.id,p->>'esito',(p->>'valida_fino')::timestamptz,p->>'fonte',a) RETURNING id INTO prova;
    END IF;
    INSERT INTO janus_attivazione.audit(domanda,revisione,offerta,operazione,attore,dati)
      VALUES(d.id,rev,off.id,op,a,jsonb_build_object('prova',prova,'fonte',p->>'fonte','decisione',dec.valutazione_id));
    RETURN jsonb_build_object('esito',op,'prova',prova);
  END IF;

  PERFORM pg_advisory_xact_lock_shared(733303,2);
  SELECT * INTO rc FROM janus_attivazione.riconciliazioni x WHERE x.domanda=d.id AND x.revisione=rev ORDER BY id DESC LIMIT 1;
  SELECT x.esito,x.studente,x.referente INTO identita,stu,rep FROM janus_attivazione.riscontro_identita(r,o,rc) x;
  SELECT c.* INTO cf FROM janus_economia.conferme v JOIN janus_economia.condizioni c ON c.id=v.condizione
    WHERE v.domanda=d.id AND v.revisione=rev;
  SELECT * INTO cpr FROM janus_attivazione.prerequisiti x WHERE x.offerta=off.id ORDER BY id DESC LIMIT 1;
  SELECT * INTO vpr FROM janus_attivazione.riscontri_didattici x WHERE x.domanda=d.id AND x.revisione=rev
    AND x.prerequisito=cpr.id ORDER BY id DESC LIMIT 1;
  IF f.didattica_id IS NOT NULL THEN
    PERFORM 1 FROM janus_privato.profili_aziendali pa WHERE pa.utente_id=f.didattica_id FOR SHARE;
  END IF;
  prerequisito_esito := CASE WHEN cpr.id IS NULL THEN 'non_configurata' WHEN NOT cpr.richiesto THEN 'non_applicabile'
    WHEN vpr.id IS NULL THEN 'da_completare'
    WHEN vpr.esito<>'verificato' OR vpr.valida_fino<=statement_timestamp() OR vpr.attore IS DISTINCT FROM f.didattica_id
      OR NOT EXISTS(SELECT 1 FROM janus_privato.profili_aziendali pa WHERE pa.utente_id=vpr.attore AND pa.attivo AND pa.ruolo='Didattica')
    THEN 'bloccante' ELSE 'superata' END;

  f_attuale := f;
  f_attuale.presentata_il := oggi;
  app := janus_catalogo.valuta(d,r,o,f_attuale,'APP',ruolo);
  regole := janus_economia.valuta(cf,cf.id IS NOT NULL) || jsonb_build_object(
    'ATT-01',janus_attivazione.regola(CASE WHEN f.stato='approvata' AND f.revisione=rev AND dec.esito='approvata'
      AND r.versione_bozza+1=d.versione
      AND NOT EXISTS(SELECT 1 FROM janus_attivazione.revoche x WHERE x.domanda=d.id AND x.revisione=rev)
      AND NOT EXISTS(SELECT 1 FROM jsonb_each(app) x WHERE x.key IN ('APP-02','APP-03','APP-05','APP-06')
        AND (x.value->>'bloccante')::boolean)
      AND (NOT rapp_richiesta OR rc.referente_prova IS NOT NULL)
      AND minore IS NOT DISTINCT FROM (nata+interval '18 years'>f.presentata_il)
      THEN 'superata' ELSE 'bloccante' END),
    'ATT-02',janus_attivazione.regola(identita),
    'ATT-06',janus_attivazione.regola(janus_attivazione.compatibilita(stu,o,off)),
    'ATT-07',janus_attivazione.regola(CASE WHEN dec.valutazione_id=decisione_attesa AND o.offerta_id=off.id
      AND cardinality(o.classi) BETWEEN 1 AND 3 THEN 'superata' ELSE 'bloccante' END),
    'ATT-08',janus_attivazione.regola(prerequisito_esito));
  IF EXISTS(SELECT 1 FROM jsonb_each(regole) x WHERE (x.value->>'bloccante')::boolean) THEN
    RETURN jsonb_build_object('esito','bloccata','revisione',rev,'regole',regole);
  END IF;
  IF stu IS NULL THEN
    INSERT INTO public.studenti(codice,nome,cognome)
      VALUES('SINT-'||substring(rc.codice::text,5),r.dati->>'nome',r.dati->>'cognome') RETURNING id INTO stu;
    INSERT INTO public.studenti_dati_personali(studente_id,data_nascita,codice_fiscale,comune,provincia)
      VALUES(stu,nata,rc.codice,r.dati->>'comune_residenza',r.dati->>'provincia_residenza');
  END IF;
  IF rapp_richiesta THEN
    SELECT * INTO STRICT rapp FROM janus_catalogo.evidenze WHERE id=rc.referente_prova;
    IF rep IS NULL THEN
      INSERT INTO public.referenti(codice_fiscale,nome,cognome)
        VALUES(rc.referente_codice,rc.referente_nome,rc.referente_cognome) RETURNING id INTO rep;
    END IF;
    INSERT INTO public.studenti_referenti(studente_id,referente_id,relazione,qualifiche,rappresentanza_verificata,
      rappresentanza_verificata_il,rappresentanza_verificata_da)
      VALUES(stu,rep,rc.relazione,ARRAY['rappresentante_legale'],true,rapp.riscontro_il,rapp.responsabile)
    ON CONFLICT(studente_id,referente_id) DO NOTHING;
  END IF;
  INSERT INTO janus_attivazione.iscrizioni(studente,domanda,revisione,decisione,riferimento,offerta,condizione,riconciliazione,
    referente,servizio,fotografia,attore)
    VALUES(stu,d.id,rev,dec.valutazione_id,'ATT-'||d.id::text,off.id,cf.id,rc.id,rep,off.servizio,
      janus_attivazione.fotografia(o,cf,off,vpr.id,regole),a) RETURNING id INTO iscrizione_id;
  INSERT INTO janus_attivazione.classi(iscrizione,offerta,classe)
    SELECT iscrizione_id,off.id,c FROM unnest(o.classi) c;
  UPDATE janus_catalogo.flusso SET stato='attivata' WHERE domanda_id=d.id;
  INSERT INTO janus_attivazione.audit(domanda,revisione,offerta,operazione,attore,dati)
    VALUES(d.id,rev,off.id,'attiva',a,jsonb_build_object('iscrizione',iscrizione_id,'decisione',dec.valutazione_id));
  INSERT INTO janus_attivazione.esiti(chiave,iscrizione,attore) VALUES(k,iscrizione_id,a);
  SELECT * INTO STRICT ins FROM janus_attivazione.iscrizioni WHERE id=iscrizione_id;
  RETURN janus_attivazione.dto(ins);
END
$$;

ALTER FUNCTION janus_attivazione.esegui(uuid,uuid,text,jsonb) OWNER TO janus_m4_exec;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA janus_attivazione FROM PUBLIC,anon,authenticated,service_role,janus_m1_gateway;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_attivazione TO janus_m4_exec;
GRANT EXECUTE ON FUNCTION janus_attivazione.esegui(uuid,uuid,text,jsonb) TO janus_m1_gateway;
COMMIT;
