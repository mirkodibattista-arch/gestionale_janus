BEGIN;
DO $$
BEGIN
  IF current_database()<>'janus_m0' OR current_setting('janus.m3_local',true) IS DISTINCT FROM 'on'
    THEN RAISE EXCEPTION 'M3 richiede la base locale janus_m0'; END IF;
END
$$;

CREATE ROLE janus_m3_exec NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA janus_economia;
REVOKE ALL ON SCHEMA janus_economia FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA janus_economia TO janus_m3_exec, janus_m1_gateway;
GRANT USAGE ON SCHEMA janus_catalogo, janus_iscrizioni, janus_privato, auth TO janus_m3_exec;

CREATE DOMAIN janus_economia.centesimi AS bigint CHECK (VALUE BETWEEN 0 AND 999999999999);
CREATE DOMAIN janus_economia.riferimento AS text CHECK (VALUE ~ '^SINT-[A-Z0-9-]{1,80}$');
CREATE TABLE janus_economia.tariffe (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), gold text NOT NULL,
  gold_versione int NOT NULL DEFAULT 1 CHECK (gold_versione=1),
  versione int NOT NULL CHECK (versione>0), validita daterange NOT NULL,
  valuta text NOT NULL DEFAULT 'EUR' CHECK (valuta='EUR'), base janus_economia.centesimi NOT NULL,
  riferimento janus_economia.riferimento NOT NULL, UNIQUE(gold,versione),
  FOREIGN KEY(gold,gold_versione) REFERENCES janus_catalogo.gold,
  CHECK(NOT isempty(validita) AND NOT lower_inf(validita))
);
CREATE TABLE janus_economia.tariffe_pubblicate (
  tariffa_id uuid PRIMARY KEY REFERENCES janus_economia.tariffe,
  attore uuid NOT NULL REFERENCES auth.users, pubblicata_il timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE janus_economia.tariffe_cessate (
  tariffa_id uuid PRIMARY KEY REFERENCES janus_economia.tariffe_pubblicate,
  dal date NOT NULL, riferimento janus_economia.riferimento NOT NULL, attore uuid NOT NULL REFERENCES auth.users
);
CREATE TABLE janus_economia.politiche (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), gold text NOT NULL,
  gold_versione int NOT NULL DEFAULT 1 CHECK(gold_versione=1),
  versione int NOT NULL CHECK(versione>0), UNIQUE(gold,versione),
  FOREIGN KEY(gold,gold_versione) REFERENCES janus_catalogo.gold,
  validita daterange NOT NULL CHECK(NOT isempty(validita) AND NOT lower_inf(validita) AND NOT upper_inf(validita)),
  contratto text NOT NULL CHECK(contratto IN ('richiesto','non_richiesto')),
  anticipo text NOT NULL CHECK(anticipo IN ('soglia','non_richiesto','dilazione')),
  minimo janus_economia.centesimi, riferimento janus_economia.riferimento NOT NULL,
  CHECK((minimo IS NOT NULL)=(anticipo='soglia')), CHECK(minimo>0)
);
CREATE TABLE janus_economia.incarichi (
  domanda uuid NOT NULL, revisione int NOT NULL, utente uuid NOT NULL REFERENCES auth.users,
  assegnato boolean NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  FOREIGN KEY(domanda,revisione) REFERENCES janus_catalogo.proposte
);
CREATE INDEX m3_incarichi ON janus_economia.incarichi(domanda,revisione,utente,id DESC);
CREATE TABLE janus_economia.condizioni (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), domanda uuid NOT NULL, revisione int NOT NULL,
  versione int NOT NULL CHECK(versione>0), tariffa_id uuid NOT NULL REFERENCES janus_economia.tariffe_pubblicate,
  politica_id uuid REFERENCES janus_economia.politiche, base janus_economia.centesimi NOT NULL,
  sconto_tipo text NOT NULL CHECK(sconto_tipo IN ('nessuno','fisso','percentuale')),
  sconto_valore bigint NOT NULL CHECK(sconto_valore>=0), sconto janus_economia.centesimi NOT NULL,
  motivo_sconto janus_economia.riferimento, totale janus_economia.centesimi NOT NULL,
  piano text NOT NULL CHECK(piano IN ('unica','rateale')),
  mezzo text NOT NULL CHECK(mezzo IN ('bonifico','carta','contanti','altro')),
  contratto janus_economia.riferimento, attore uuid NOT NULL REFERENCES auth.users,
  creata_il timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE(domanda,revisione,versione), UNIQUE(id,domanda,revisione),
  FOREIGN KEY(domanda,revisione) REFERENCES janus_catalogo.proposte,
  CHECK(sconto<=base AND totale=base-sconto),
  CHECK((sconto_tipo='nessuno' AND sconto_valore=0 AND sconto=0 AND motivo_sconto IS NULL)
    OR (sconto_tipo='fisso' AND sconto_valore=sconto AND sconto>0 AND motivo_sconto IS NOT NULL)
    OR (sconto_tipo='percentuale' AND sconto_valore BETWEEN 1 AND 10000 AND motivo_sconto IS NOT NULL
      AND sconto=round(base::numeric*sconto_valore/10000)::bigint))
);
CREATE TABLE janus_economia.sconti_autorizzati (
  condizione uuid PRIMARY KEY REFERENCES janus_economia.condizioni,
  attore uuid NOT NULL REFERENCES auth.users, riferimento janus_economia.riferimento NOT NULL,
  data timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE janus_economia.conferme (
  condizione uuid PRIMARY KEY, domanda uuid NOT NULL, revisione int NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp(), UNIQUE(domanda,revisione),
  FOREIGN KEY(condizione,domanda,revisione) REFERENCES janus_economia.condizioni(id,domanda,revisione)
);
CREATE TABLE janus_economia.rate (
  condizione uuid NOT NULL REFERENCES janus_economia.condizioni, numero int NOT NULL CHECK(numero>0),
  importo janus_economia.centesimi NOT NULL, scadenza date NOT NULL,
  PRIMARY KEY(condizione,numero)
);
CREATE TABLE janus_economia.movimenti (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), condizione uuid NOT NULL REFERENCES janus_economia.conferme,
  tipo text NOT NULL CHECK(tipo IN ('incasso','storno','rettifica')),
  originale uuid, importo janus_economia.centesimi NOT NULL CHECK(importo>0),
  riferimento janus_economia.riferimento NOT NULL UNIQUE, motivo janus_economia.riferimento,
  mezzo text NOT NULL CHECK(mezzo IN ('bonifico','carta','contanti','altro')),
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE(id,condizione), FOREIGN KEY(originale,condizione) REFERENCES janus_economia.movimenti(id,condizione),
  CHECK((tipo='incasso' AND originale IS NULL AND motivo IS NULL) OR
        (tipo IN ('storno','rettifica') AND originale IS NOT NULL AND motivo IS NOT NULL))
);
CREATE INDEX m3_movimenti_condizione ON janus_economia.movimenti(condizione,tipo);
CREATE INDEX m3_movimenti_originale ON janus_economia.movimenti(originale);
CREATE TABLE janus_economia.allocazioni (
  movimento uuid NOT NULL, condizione uuid NOT NULL, rata int NOT NULL,
  importo janus_economia.centesimi NOT NULL CHECK(importo>0), PRIMARY KEY(movimento,rata),
  FOREIGN KEY(movimento,condizione) REFERENCES janus_economia.movimenti(id,condizione),
  FOREIGN KEY(condizione,rata) REFERENCES janus_economia.rate(condizione,numero)
);
CREATE INDEX m3_allocazioni_rata ON janus_economia.allocazioni(condizione,rata);
CREATE TABLE janus_economia.verifiche (
  movimento uuid PRIMARY KEY REFERENCES janus_economia.movimenti,
  esito text NOT NULL CHECK(esito IN ('verificato','respinto')),
  fonte janus_economia.riferimento NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE janus_economia.evidenze (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  condizione uuid NOT NULL REFERENCES janus_economia.conferme,
  tipo text NOT NULL CHECK(tipo IN ('contratto','dilazione')),
  esito text NOT NULL CHECK(esito IN ('verificata','invalida','revocata')),
  versione_testo janus_economia.riferimento NOT NULL, fonte janus_economia.riferimento NOT NULL,
  firmatari_verificati boolean NOT NULL, valida_fino date,
  attore uuid NOT NULL REFERENCES auth.users, data timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK(esito<>'verificata' OR firmatari_verificati),
  CHECK(tipo<>'dilazione' OR esito<>'verificata' OR valida_fino IS NOT NULL)
);
CREATE INDEX m3_evidenze ON janus_economia.evidenze(condizione,tipo,id DESC);
CREATE TABLE janus_economia.solleciti (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  condizione uuid NOT NULL, rata int NOT NULL, stato text NOT NULL CHECK(stato IN ('da_valutare','in_gestione','chiuso')),
  riferimento janus_economia.riferimento NOT NULL, attore uuid NOT NULL REFERENCES auth.users,
  data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY(condizione,rata) REFERENCES janus_economia.rate(condizione,numero)
);
CREATE TABLE janus_economia.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, attore uuid NOT NULL REFERENCES auth.users,
  operazione text NOT NULL, domanda uuid, revisione int, oggetto uuid,
  data timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY(domanda,revisione) REFERENCES janus_catalogo.proposte
);
CREATE INDEX m3_audit_domanda ON janus_economia.audit(domanda,id DESC);

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='janus_economia' LOOP
    EXECUTE format('ALTER TABLE janus_economia.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE janus_economia.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY m3_runtime ON janus_economia.%I TO janus_m3_exec USING (true) WITH CHECK (true)',t);
    EXECUTE format('CREATE TRIGGER m3_immutabile BEFORE UPDATE OR DELETE OR TRUNCATE ON janus_economia.%I
      FOR EACH STATEMENT EXECUTE FUNCTION janus_iscrizioni.blocca_storico()',t);
  END LOOP;
END
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA janus_economia FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA janus_economia TO janus_m3_exec;
GRANT SELECT ON janus_catalogo.proposte, janus_catalogo.flusso, janus_catalogo.offerte TO janus_m3_exec;
CREATE POLICY m3_proposte ON janus_catalogo.proposte FOR SELECT TO janus_m3_exec USING(true);
CREATE POLICY m3_flusso ON janus_catalogo.flusso FOR SELECT TO janus_m3_exec USING(true);
CREATE POLICY m3_offerte ON janus_catalogo.offerte FOR SELECT TO janus_m3_exec USING(true);
GRANT SELECT (id,user_id,not_after) ON auth.sessions TO janus_m3_exec;
CREATE POLICY m3_sessioni ON auth.sessions FOR SELECT TO janus_m3_exec USING(
  id=nullif(current_setting('janus_m3.sessione',true),'')::uuid
  AND user_id=nullif(current_setting('janus_m3.attore',true),'')::uuid
);
GRANT SELECT (utente_id,ruolo,attivo), UPDATE (attivo) ON janus_privato.profili_aziendali TO janus_m3_exec;
CREATE POLICY m3_profili ON janus_privato.profili_aziendali FOR SELECT TO janus_m3_exec USING(true);
CREATE POLICY m3_lock_profili ON janus_privato.profili_aziendali FOR UPDATE TO janus_m3_exec USING(true) WITH CHECK(false);
GRANT SELECT (id,assegnata_a,versione), UPDATE (versione) ON janus_iscrizioni.domande TO janus_m3_exec;
CREATE POLICY m3_domande ON janus_iscrizioni.domande FOR SELECT TO janus_m3_exec USING(true);
CREATE POLICY m3_lock_domande ON janus_iscrizioni.domande FOR UPDATE TO janus_m3_exec USING(true) WITH CHECK(false);

CREATE FUNCTION janus_economia.oggi() RETURNS date LANGUAGE sql STABLE SET search_path=''
RETURN (statement_timestamp() AT TIME ZONE 'Europe/Rome')::date;

CREATE FUNCTION janus_economia.intervallo(p jsonb) RETURNS daterange LANGUAGE sql IMMUTABLE SET search_path=''
RETURN daterange((p->>'dal')::date,(p->>'al')::date,'[]');

CREATE FUNCTION janus_economia.tariffa_corrente(modalita text)
RETURNS janus_economia.tariffe LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT t.* FROM janus_economia.tariffe t
  JOIN janus_economia.tariffe_pubblicate x ON x.tariffa_id=t.id
  LEFT JOIN janus_economia.tariffe_cessate c ON c.tariffa_id=t.id
  WHERE t.gold=$1 AND t.validita @> janus_economia.oggi() AND (c.dal IS NULL OR c.dal>janus_economia.oggi())
$$;

CREATE FUNCTION janus_economia.configura(a uuid, op text, p jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  i uuid := (p->>'id')::uuid;
  t janus_economia.tariffe;
  cessazione date;
BEGIN
  PERFORM pg_advisory_xact_lock(733303,3);
  CASE op
    WHEN 'tariffa' THEN
      INSERT INTO janus_economia.tariffe(gold,versione,validita,base,riferimento)
      SELECT p->>'gold',coalesce(max(x.versione),0)+1,janus_economia.intervallo(p),
        (p->>'base')::bigint,p->>'riferimento'
      FROM janus_economia.tariffe x WHERE x.gold=p->>'gold' RETURNING id INTO i;
    WHEN 'pubblicatariffa' THEN
      SELECT * INTO STRICT t FROM janus_economia.tariffe WHERE id=i;
      IF EXISTS (
        SELECT 1 FROM janus_economia.tariffe x JOIN janus_economia.tariffe_pubblicate pub ON pub.tariffa_id=x.id
        LEFT JOIN janus_economia.tariffe_cessate c ON c.tariffa_id=x.id
        WHERE x.gold=t.gold AND (x.validita * daterange(NULL,c.dal,'()')) && t.validita
      ) THEN RAISE serialization_failure USING MESSAGE='intervalli_tariffari_sovrapposti'; END IF;
      INSERT INTO janus_economia.tariffe_pubblicate(tariffa_id,attore) VALUES(i,a);
    WHEN 'cessatariffa' THEN
      SELECT * INTO STRICT t FROM janus_economia.tariffe WHERE id=i;
      cessazione := (p->>'dal')::date;
      IF cessazione<=janus_economia.oggi() OR NOT (t.validita @> cessazione)
        THEN RAISE invalid_parameter_value; END IF;
      INSERT INTO janus_economia.tariffe_cessate VALUES(i,cessazione,p->>'riferimento',a);
    WHEN 'politica' THEN
      IF EXISTS(SELECT 1 FROM janus_economia.politiche x WHERE x.gold=p->>'gold' AND x.validita && janus_economia.intervallo(p))
        THEN RAISE serialization_failure USING MESSAGE='politiche_sovrapposte'; END IF;
      INSERT INTO janus_economia.politiche(gold,versione,validita,contratto,anticipo,minimo,riferimento)
      SELECT p->>'gold',coalesce(max(x.versione),0)+1,janus_economia.intervallo(p),p->>'contratto',
        p->>'anticipo',(p->>'minimo')::bigint,p->>'riferimento'
      FROM janus_economia.politiche x WHERE x.gold=p->>'gold' RETURNING id INTO i;
    ELSE RAISE invalid_parameter_value;
  END CASE;
  RETURN i;
END
$$;

CREATE FUNCTION janus_economia.prepara(a uuid, d uuid, rev int, modalita text, p jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  t janus_economia.tariffe;
  politica janus_economia.politiche;
  tipo text := coalesce(p->>'sconto_tipo','nessuno');
  valore bigint := coalesce((p->>'sconto_valore')::bigint,0);
  riduzione bigint;
  netto_concordato bigint;
  i uuid;
  rate jsonb := p->'rate';
BEGIN
  PERFORM pg_advisory_xact_lock(733303,3);
  t := janus_economia.tariffa_corrente(modalita);
  IF t.id IS NULL THEN RAISE no_data_found USING MESSAGE='tariffa_non_configurata'; END IF;
  SELECT * INTO politica FROM janus_economia.politiche x WHERE x.gold=modalita AND x.validita @> janus_economia.oggi();
  IF tipo NOT IN ('nessuno','fisso','percentuale') OR valore<0
    OR (tipo='percentuale' AND valore>10000)
    OR (tipo='fisso' AND valore>t.base) THEN RAISE invalid_parameter_value; END IF;
  riduzione := CASE tipo WHEN 'nessuno' THEN 0 WHEN 'fisso' THEN valore
    ELSE round(t.base::numeric*valore/10000)::bigint END;
  netto_concordato := t.base-riduzione;
  IF netto_concordato=0 AND politica.anticipo IS DISTINCT FROM 'non_richiesto' THEN
    RAISE invalid_parameter_value USING MESSAGE='azzeramento_non_configurato';
  END IF;
  IF rate IS NULL OR jsonb_typeof(rate)<>'array' THEN RAISE invalid_parameter_value; END IF;
  IF NOT ((p->>'piano'='unica' AND jsonb_array_length(rate)=1)
    OR (p->>'piano'='rateale' AND jsonb_array_length(rate)>1)) THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO janus_economia.condizioni(domanda,revisione,versione,tariffa_id,politica_id,base,sconto_tipo,
    sconto_valore,sconto,motivo_sconto,totale,piano,mezzo,contratto,attore)
  SELECT d,rev,coalesce(max(c.versione),0)+1,t.id,politica.id,t.base,tipo,valore,riduzione,
    p->>'motivo_sconto',netto_concordato,p->>'piano',p->>'mezzo',p->>'contratto',a
  FROM janus_economia.condizioni c WHERE c.domanda=d AND c.revisione=rev RETURNING id INTO i;
  INSERT INTO janus_economia.rate(condizione,numero,importo,scadenza)
  SELECT i,r.numero,r.importo,r.scadenza
  FROM jsonb_to_recordset(rate) AS r(numero int,importo bigint,scadenza date);
  IF (SELECT sum(r.importo) FROM janus_economia.rate r WHERE r.condizione=i) IS DISTINCT FROM netto_concordato::numeric
    OR EXISTS (
      SELECT 1 FROM janus_economia.rate r WHERE r.condizione=i AND
        ((r.importo=0 AND netto_concordato>0) OR r.numero>jsonb_array_length(rate) OR EXISTS (
          SELECT 1 FROM janus_economia.rate k WHERE k.condizione=i AND k.numero<r.numero AND k.scadenza>r.scadenza))
    ) THEN RAISE invalid_parameter_value USING MESSAGE='piano_incoerente'; END IF;
  RETURN i;
END
$$;

CREATE FUNCTION janus_economia.bilancio(i uuid)
RETURNS TABLE(numero int, scadenza date, importo bigint, verificato bigint, riservato bigint, residuo bigint,
  stato text, sollecito text)
LANGUAGE sql STABLE SET search_path='' AS $$
  WITH ricavi AS (
    SELECT r.numero,r.scadenza,r.importo,
      coalesce(sum(CASE WHEN v.esito='verificato' THEN
        CASE WHEN m.tipo='storno' THEN -al.importo ELSE al.importo END END),0)::bigint AS verificato,
      coalesce(sum(CASE WHEN v.movimento IS NULL AND m.tipo<>'storno' THEN al.importo END),0)::bigint AS riservato
    FROM janus_economia.rate r LEFT JOIN janus_economia.allocazioni al
      ON al.condizione=r.condizione AND al.rata=r.numero
    LEFT JOIN janus_economia.movimenti m ON m.id=al.movimento
    LEFT JOIN janus_economia.verifiche v ON v.movimento=m.id
    WHERE r.condizione=i GROUP BY r.numero,r.scadenza,r.importo
  )
  SELECT x.numero,x.scadenza,x.importo::bigint,x.verificato,x.riservato,x.importo-x.verificato,
    CASE WHEN x.importo=x.verificato THEN 'saldata'
      WHEN x.scadenza<janus_economia.oggi() THEN 'scaduta'
      WHEN x.verificato>0 THEN 'parziale' ELSE 'aperta' END,
    CASE WHEN x.importo>x.verificato AND x.scadenza<janus_economia.oggi() THEN coalesce((
      SELECT s.stato FROM janus_economia.solleciti s
      WHERE s.condizione=i AND s.rata=x.numero ORDER BY s.id DESC LIMIT 1),'da_valutare') END
  FROM ricavi x ORDER BY x.numero
$$;

CREATE FUNCTION janus_economia.movimento(a uuid, c janus_economia.condizioni, tipo_movimento text, p jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  i uuid;
  sorgente uuid := (p->>'originale')::uuid;
  originale janus_economia.movimenti;
  valore bigint := (p->>'importo')::bigint;
BEGIN
  IF jsonb_typeof(p->'allocazioni') IS DISTINCT FROM 'array' THEN RAISE invalid_parameter_value; END IF;
  IF tipo_movimento<>'incasso' THEN
    SELECT m.* INTO STRICT originale FROM janus_economia.movimenti m JOIN janus_economia.verifiche v ON v.movimento=m.id
    WHERE m.id=sorgente AND m.condizione=c.id AND v.esito='verificato'
      AND ((tipo_movimento='storno' AND m.tipo IN ('incasso','rettifica')) OR (tipo_movimento='rettifica' AND m.tipo='storno'));
  END IF;
  IF tipo_movimento='storno' AND originale.mezzo IS DISTINCT FROM p->>'mezzo' THEN RAISE invalid_parameter_value; END IF;
  INSERT INTO janus_economia.movimenti(condizione,tipo,originale,importo,riferimento,motivo,mezzo,attore)
  VALUES(c.id,tipo_movimento,sorgente,valore,p->>'riferimento',p->>'motivo',p->>'mezzo',a) RETURNING id INTO i;
  INSERT INTO janus_economia.allocazioni(movimento,condizione,rata,importo)
  SELECT i,c.id,x.rata,x.importo FROM jsonb_to_recordset(p->'allocazioni') AS x(rata int,importo bigint);
  IF (SELECT sum(x.importo) FROM janus_economia.allocazioni x WHERE x.movimento=i) IS DISTINCT FROM valore::numeric
    THEN RAISE invalid_parameter_value USING MESSAGE='incasso_non_imputato_interamente'; END IF;
  IF tipo_movimento<>'storno' AND EXISTS (
    SELECT 1 FROM janus_economia.bilancio(c.id) b WHERE b.verificato+b.riservato>b.importo
  ) THEN RAISE serialization_failure USING MESSAGE='rata_eccedente'; END IF;
  IF tipo_movimento='storno' AND EXISTS (
    SELECT 1 FROM janus_economia.allocazioni x LEFT JOIN janus_economia.allocazioni y
      ON y.movimento=sorgente AND y.rata=x.rata
    WHERE x.movimento=i AND (
      y.movimento IS NULL OR
      (SELECT sum(z.importo) FROM janus_economia.allocazioni z JOIN janus_economia.movimenti m ON m.id=z.movimento
        LEFT JOIN janus_economia.verifiche v ON v.movimento=m.id
        WHERE m.originale=sorgente AND m.tipo='storno' AND z.rata=x.rata
          AND v.esito IS DISTINCT FROM 'respinto')>y.importo
    )
  ) THEN RAISE serialization_failure USING MESSAGE='storno_eccedente'; END IF;
  IF tipo_movimento='rettifica' AND (
    SELECT sum(m.importo) FROM janus_economia.movimenti m LEFT JOIN janus_economia.verifiche v ON v.movimento=m.id
    WHERE m.originale=sorgente AND m.tipo='rettifica' AND v.esito IS DISTINCT FROM 'respinto'
  )>originale.importo THEN RAISE serialization_failure USING MESSAGE='rettifica_eccedente'; END IF;
  RETURN i;
END
$$;

CREATE FUNCTION janus_economia.valuta(c janus_economia.condizioni, confermata boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  p janus_economia.politiche;
  contratto janus_economia.evidenze;
  dilazione janus_economia.evidenze;
  e03 text;
  e04 text;
  e05 text;
  netto bigint;
BEGIN
  SELECT * INTO p FROM janus_economia.politiche WHERE id=c.politica_id;
  SELECT * INTO contratto FROM janus_economia.evidenze WHERE condizione=c.id AND tipo='contratto' ORDER BY id DESC LIMIT 1;
  SELECT * INTO dilazione FROM janus_economia.evidenze WHERE condizione=c.id AND tipo='dilazione' ORDER BY id DESC LIMIT 1;
  SELECT coalesce(sum(b.verificato),0) INTO netto FROM janus_economia.bilancio(c.id) b;
  IF NOT confermata OR p.id IS NULL THEN
    e03 := 'non_configurata'; e04 := 'non_configurata'; e05 := 'non_configurata';
  ELSE
    e03 := CASE WHEN p.contratto='non_richiesto' THEN 'non_applicabile'
      WHEN contratto.id IS NULL THEN 'da_completare'
      WHEN contratto.esito<>'verificata' OR contratto.valida_fino<janus_economia.oggi() THEN 'bloccante'
      ELSE 'superata' END;
    e05 := CASE WHEN p.anticipo<>'dilazione' THEN 'non_applicabile'
      WHEN dilazione.id IS NULL THEN 'da_completare'
      WHEN dilazione.esito<>'verificata' OR dilazione.valida_fino<janus_economia.oggi() THEN 'bloccante'
      ELSE 'superata' END;
    e04 := CASE WHEN p.anticipo='non_richiesto' OR e05='superata' THEN 'non_applicabile'
      WHEN p.anticipo='dilazione' THEN 'bloccante'
      WHEN netto>=p.minimo THEN 'superata' ELSE 'da_completare' END;
  END IF;
  RETURN (SELECT jsonb_object_agg(x.regola,jsonb_build_object('versione',1,'esito',x.esito,'bloccante',
    x.esito NOT IN ('superata','non_applicabile'))) FROM (VALUES ('ATT-03',e03),('ATT-04',e04),('ATT-05',e05)) x(regola,esito));
END
$$;

CREATE FUNCTION janus_economia.esegui(a uuid, s uuid, op text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  ruolo text;
  pratica uuid := (p->>'domanda')::uuid;
  rev int := (p->>'revisione')::int;
  selezionata int;
  stato text;
  assegnataria uuid;
  responsabile uuid;
  modalita text;
  i uuid;
  c janus_economia.condizioni;
  pp janus_economia.politiche;
  confermata boolean;
  riscontri jsonb;
  chiavi text[];
  richiesta_attore uuid;
BEGIN
  PERFORM set_config('janus_m3.attore',coalesce(a::text,''),true);
  PERFORM set_config('janus_m3.sessione',coalesce(s::text,''),true);
  IF NOT EXISTS(SELECT 1 FROM auth.sessions x WHERE x.id=s AND x.user_id=a
    AND (x.not_after IS NULL OR x.not_after>statement_timestamp())) THEN RAISE invalid_authorization_specification; END IF;
  SELECT pa.ruolo INTO ruolo FROM janus_privato.profili_aziendali pa WHERE pa.utente_id=a AND pa.attivo FOR SHARE;
  IF NOT FOUND OR ruolo NOT IN ('Admin','Amministrazione','Segreteria') THEN RAISE insufficient_privilege; END IF;
  IF p IS NULL OR jsonb_typeof(p)<>'object' OR octet_length(p::text)>8192 THEN RAISE invalid_parameter_value; END IF;
  chiavi := CASE op
    WHEN 'tariffa' THEN ARRAY['gold','dal','al','base','riferimento']
    WHEN 'pubblicatariffa' THEN ARRAY['id']
    WHEN 'cessatariffa' THEN ARRAY['id','dal','riferimento']
    WHEN 'politica' THEN ARRAY['gold','dal','al','contratto','anticipo','minimo','riferimento']
    WHEN 'storico' THEN ARRAY['domanda','revisione','prima_di']
    WHEN 'storicoeffettivo' THEN ARRAY['domanda','revisione','prima_di']
    WHEN 'tariffario' THEN ARRAY['gold','prima_di']
    WHEN 'audit' THEN ARRAY['domanda','revisione','prima_di']
    WHEN 'auditconfig' THEN ARRAY['prima_di']
    ELSE ARRAY['domanda','revisione'] || CASE op
      WHEN 'incarica' THEN ARRAY['utente','assegnato']
      WHEN 'prepara' THEN ARRAY['sconto_tipo','sconto_valore','motivo_sconto','piano','mezzo','contratto','rate']
      WHEN 'autorizzasconto' THEN ARRAY['condizione','riferimento']
      WHEN 'conferma' THEN ARRAY['condizione']
      WHEN 'incasso' THEN ARRAY['condizione','importo','riferimento','mezzo','allocazioni']
      WHEN 'storno' THEN ARRAY['condizione','originale','importo','riferimento','motivo','mezzo','allocazioni']
      WHEN 'rettifica' THEN ARRAY['condizione','originale','importo','riferimento','motivo','mezzo','allocazioni']
      WHEN 'verifica' THEN ARRAY['condizione','movimento','esito','fonte']
      WHEN 'evidenza' THEN ARRAY['condizione','tipo','esito','versione_testo','fonte','firmatari_verificati','valida_fino']
      WHEN 'sollecito' THEN ARRAY['condizione','rata','stato','riferimento']
      ELSE '{}'::text[] END END;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p) k WHERE k<>ALL(chiavi)) THEN RAISE invalid_parameter_value; END IF;
  IF op IN ('tariffa','pubblicatariffa','cessatariffa','politica','tariffario','incarica','autorizzasconto','audit','auditconfig')
    AND ruolo<>'Admin' THEN RAISE insufficient_privilege; END IF;
  IF op IN ('prepara','conferma','incasso','storno','rettifica','verifica','evidenza','sollecito')
    AND ruolo<>'Amministrazione' THEN RAISE insufficient_privilege; END IF;
  IF ruolo='Segreteria' AND op<>'riscontro' THEN RAISE insufficient_privilege; END IF;
  IF op='auditconfig' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC),'[]') FROM (
      SELECT * FROM janus_economia.audit x WHERE x.domanda IS NULL
      AND x.id<coalesce((p->>'prima_di')::bigint,9223372036854775807) ORDER BY x.id DESC LIMIT 50) x);
  END IF;
  IF op='tariffario' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.versione DESC),'[]') FROM (
      SELECT t.*,pub.pubblicata_il,ct.dal AS cessa_dal FROM janus_economia.tariffe t
        LEFT JOIN janus_economia.tariffe_pubblicate pub ON pub.tariffa_id=t.id
        LEFT JOIN janus_economia.tariffe_cessate ct ON ct.tariffa_id=t.id
      WHERE t.gold=p->>'gold' AND t.versione<coalesce((p->>'prima_di')::int,2147483647)
      ORDER BY t.versione DESC LIMIT 50) x);
  END IF;
  IF op IN ('tariffa','pubblicatariffa','cessatariffa','politica') THEN
    i := janus_economia.configura(a,op,p);
    INSERT INTO janus_economia.audit(attore,operazione,oggetto) VALUES(a,op,i);
    RETURN jsonb_build_object('id',i);
  END IF;
  IF op NOT IN ('incarica','prepara','autorizzasconto','conferma','incasso','storno','rettifica','verifica',
    'evidenza','sollecito','riscontro','storico','storicoeffettivo','audit') THEN RAISE invalid_parameter_value; END IF;
  SELECT d.assegnata_a INTO assegnataria FROM janus_iscrizioni.domande d WHERE d.id=pratica FOR UPDATE;
  IF NOT FOUND OR (ruolo='Segreteria' AND assegnataria IS DISTINCT FROM a) THEN RAISE no_data_found; END IF;
  SELECT f.revisione,f.stato INTO selezionata,stato FROM janus_catalogo.flusso f WHERE f.domanda_id=pratica;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  SELECT o.gold INTO STRICT modalita FROM janus_catalogo.proposte pr JOIN janus_catalogo.offerte o ON o.id=pr.offerta_id
    WHERE pr.domanda_id=pratica AND pr.revisione=rev;
  IF ruolo='Amministrazione' AND NOT coalesce((
    SELECT x.assegnato FROM janus_economia.incarichi x
    WHERE x.domanda=pratica AND x.revisione=rev AND x.utente=a ORDER BY x.id DESC LIMIT 1),false)
    THEN RAISE no_data_found; END IF;
  IF op='audit' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id DESC),'[]') FROM (
      SELECT * FROM janus_economia.audit x WHERE x.domanda=pratica AND x.revisione=rev
        AND x.id<coalesce((p->>'prima_di')::bigint,9223372036854775807) ORDER BY x.id DESC LIMIT 50) x);
  END IF;
  IF op='storico' THEN
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.versione DESC),'[]') FROM (
      SELECT k.*, x.data AS confermata_il, sa.attore AS sconto_autorizzato_da
      FROM janus_economia.condizioni k LEFT JOIN janus_economia.conferme x ON x.condizione=k.id
        LEFT JOIN janus_economia.sconti_autorizzati sa ON sa.condizione=k.id
      WHERE k.domanda=pratica AND k.revisione=rev AND k.versione<coalesce((p->>'prima_di')::int,2147483647)
      ORDER BY k.versione DESC LIMIT 50) x);
  END IF;
  IF (rev IS DISTINCT FROM selezionata OR stato NOT IN ('presentata','verifica','approvata'))
    AND NOT coalesce(op='incarica' AND (p->>'assegnato')::boolean IS FALSE,false)
    THEN RAISE serialization_failure; END IF;
  SELECT * INTO c FROM janus_economia.condizioni x WHERE x.domanda=pratica AND x.revisione=rev ORDER BY x.versione DESC LIMIT 1;
  confermata := EXISTS(SELECT 1 FROM janus_economia.conferme x WHERE x.domanda=pratica AND x.revisione=rev);
  IF op='riscontro' THEN
    riscontri := janus_economia.valuta(c,confermata);
    RETURN jsonb_build_object('stato',CASE WHEN confermata THEN 'confermata' WHEN c.id IS NULL THEN 'assente' ELSE 'preparazione' END,
      'revisione',rev,'regole',riscontri,'ritardo',confermata AND EXISTS(
      SELECT 1 FROM janus_economia.bilancio(c.id) b WHERE b.stato='scaduta'));
  END IF;
  IF op='storicoeffettivo' THEN
    RETURN jsonb_build_object('condizione',c.id,'rate',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.numero),'[]')
      FROM janus_economia.bilancio(c.id) b),'evidenze',(SELECT coalesce(jsonb_agg(to_jsonb(ev) ORDER BY ev.id DESC),'[]')
      FROM (SELECT * FROM janus_economia.evidenze v WHERE v.condizione=c.id ORDER BY v.id DESC LIMIT 50) ev),
      'movimenti',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.data DESC),'[]')
      FROM (SELECT m.*, v.esito, v.attore AS verificatore, v.fonte, v.data AS verificata_il, (SELECT jsonb_agg(
        jsonb_build_object('rata',l.rata,'importo',l.importo) ORDER BY l.rata)
        FROM janus_economia.allocazioni l WHERE l.movimento=m.id) AS allocazioni
      FROM janus_economia.movimenti m LEFT JOIN janus_economia.verifiche v ON v.movimento=m.id
      WHERE m.condizione=c.id AND m.data<coalesce((p->>'prima_di')::timestamptz,'infinity')
      ORDER BY m.data DESC,m.id LIMIT 100) x));
  END IF;
  CASE op
    WHEN 'incarica' THEN
      responsabile := (p->>'utente')::uuid;
      PERFORM 1 FROM janus_privato.profili_aziendali pa WHERE pa.utente_id=responsabile
        AND pa.ruolo='Amministrazione' AND (pa.attivo OR p->>'assegnato'='false') FOR SHARE;
      IF NOT FOUND THEN RAISE invalid_parameter_value; END IF;
      INSERT INTO janus_economia.incarichi(domanda,revisione,utente,assegnato,attore)
      VALUES(pratica,rev,responsabile,(p->>'assegnato')::boolean,a);
      i := responsabile;
    WHEN 'prepara' THEN
      IF confermata THEN RAISE serialization_failure; END IF;
      i := janus_economia.prepara(a,pratica,rev,modalita,p);
    ELSE
      IF c.id IS NULL OR c.id IS DISTINCT FROM (p->>'condizione')::uuid THEN RAISE serialization_failure; END IF;
      i := c.id;
      CASE op
        WHEN 'autorizzasconto' THEN
          IF confermata OR c.sconto_tipo='nessuno' THEN RAISE serialization_failure; END IF;
          INSERT INTO janus_economia.sconti_autorizzati(condizione,attore,riferimento) VALUES(c.id,a,p->>'riferimento');
        WHEN 'conferma' THEN
          IF confermata OR stato<>'approvata' THEN RAISE serialization_failure; END IF;
          PERFORM pg_advisory_xact_lock(733303,3);
          SELECT * INTO pp FROM janus_economia.politiche x WHERE x.gold=modalita AND x.validita @> janus_economia.oggi();
          IF (janus_economia.tariffa_corrente(modalita)).id IS DISTINCT FROM c.tariffa_id
            OR pp.id IS DISTINCT FROM c.politica_id THEN RAISE serialization_failure USING MESSAGE='listino_o_politica_superati'; END IF;
          IF (pp.contratto='richiesto' AND c.contratto IS NULL) OR pp.minimo>c.totale OR
            (c.sconto_tipo<>'nessuno' AND NOT EXISTS(SELECT 1 FROM janus_economia.sconti_autorizzati t WHERE t.condizione=c.id))
            THEN RAISE invalid_parameter_value; END IF;
          INSERT INTO janus_economia.conferme(condizione,domanda,revisione,attore) VALUES(c.id,pratica,rev,a);
        ELSE
          IF NOT confermata OR stato<>'approvata' THEN RAISE serialization_failure; END IF;
          CASE op
            WHEN 'incasso','storno','rettifica' THEN i := janus_economia.movimento(a,c,op,p);
            WHEN 'verifica' THEN
              i := (p->>'movimento')::uuid;
              SELECT m.attore INTO STRICT richiesta_attore FROM janus_economia.movimenti m WHERE m.id=i AND m.condizione=c.id;
              IF richiesta_attore=a THEN RAISE insufficient_privilege; END IF;
              INSERT INTO janus_economia.verifiche(movimento,esito,fonte,attore) VALUES(i,p->>'esito',p->>'fonte',a);
            WHEN 'evidenza' THEN
              SELECT * INTO pp FROM janus_economia.politiche WHERE id=c.politica_id;
              IF (p->>'tipo'='contratto' AND (pp.contratto IS DISTINCT FROM 'richiesto' OR
                  c.contratto IS DISTINCT FROM p->>'versione_testo'))
                OR (p->>'tipo'='dilazione' AND pp.anticipo IS DISTINCT FROM 'dilazione')
                THEN RAISE invalid_parameter_value; END IF;
              INSERT INTO janus_economia.evidenze(condizione,tipo,esito,versione_testo,fonte,firmatari_verificati,valida_fino,attore)
              VALUES(c.id,p->>'tipo',p->>'esito',p->>'versione_testo',p->>'fonte',
                (p->>'firmatari_verificati')::boolean,(p->>'valida_fino')::date,a);
            WHEN 'sollecito' THEN
              IF NOT EXISTS(SELECT 1 FROM janus_economia.bilancio(c.id) b WHERE b.numero=(p->>'rata')::int
                AND (b.stato='scaduta' OR (b.stato='saldata' AND p->>'stato'='chiuso')))
                THEN RAISE invalid_parameter_value; END IF;
              INSERT INTO janus_economia.solleciti(condizione,rata,stato,riferimento,attore)
              VALUES(c.id,(p->>'rata')::int,p->>'stato',p->>'riferimento',a);
            ELSE RAISE invalid_parameter_value;
          END CASE;
      END CASE;
  END CASE;
  INSERT INTO janus_economia.audit(attore,operazione,domanda,revisione,oggetto) VALUES(a,op,pratica,rev,i);
  RETURN jsonb_build_object('id',i,'revisione',rev);
END
$$;

ALTER FUNCTION janus_economia.esegui(uuid,uuid,text,jsonb) OWNER TO janus_m3_exec;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA janus_economia FROM PUBLIC, anon, authenticated, service_role, janus_m1_gateway;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_economia TO janus_m3_exec;
GRANT EXECUTE ON FUNCTION janus_economia.esegui(uuid,uuid,text,jsonb) TO janus_m1_gateway;
COMMIT;
