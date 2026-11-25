BEGIN;
DO $$
BEGIN
  IF current_database()<>'janus_m0' OR current_setting('janus.m5_local',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'M5 richiede janus_m0 sintetico'; END IF;
END
$$;
CREATE ROLE janus_m5_exec NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA janus_campus_locale;
REVOKE ALL ON SCHEMA janus_campus_locale FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA janus_campus_locale TO janus_m1_gateway,janus_m5_exec;
GRANT USAGE ON SCHEMA auth,public,janus_privato,janus_iscrizioni,janus_catalogo,janus_economia,janus_attivazione TO janus_m5_exec;
CREATE TABLE janus_campus_locale.operatori (
  utente uuid PRIMARY KEY REFERENCES auth.users,
  email text UNIQUE NOT NULL CHECK(email ~ '^[a-z0-9.-]+@janus-local[.]test$')
);
ALTER TABLE janus_campus_locale.operatori ENABLE ROW LEVEL SECURITY;
ALTER TABLE janus_campus_locale.operatori FORCE ROW LEVEL SECURITY;
CREATE POLICY m5_operatori ON janus_campus_locale.operatori FOR SELECT TO janus_m5_exec USING(true);
GRANT SELECT ON janus_campus_locale.operatori TO janus_m5_exec;
GRANT SELECT(id,user_id,not_after), INSERT(id,user_id,not_after),DELETE ON auth.sessions TO janus_m5_exec;
CREATE POLICY m5_sessione_read ON auth.sessions FOR SELECT TO janus_m5_exec
  USING(id = nullif(current_setting('janus_m5.sessione',true),'')::uuid);
CREATE POLICY m5_sessione_insert ON auth.sessions FOR INSERT TO janus_m5_exec
  WITH CHECK(EXISTS(SELECT 1 FROM janus_campus_locale.operatori o WHERE o.utente=user_id));
CREATE POLICY m5_sessione_delete ON auth.sessions FOR DELETE TO janus_m5_exec
  USING(id = nullif(current_setting('janus_m5.sessione',true),'')::uuid);
GRANT SELECT(utente_id,ruolo,attivo) ON janus_privato.profili_aziendali TO janus_m5_exec;
CREATE POLICY m5_profili ON janus_privato.profili_aziendali FOR SELECT TO janus_m5_exec USING(true);
DO $$
DECLARE name text; parts text[];
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'janus_iscrizioni.domande','janus_iscrizioni.bozze','janus_iscrizioni.revisioni','janus_iscrizioni.audit',
    'janus_catalogo.proposte','janus_catalogo.flusso','janus_catalogo.offerte','janus_catalogo.pubblicazioni','janus_catalogo.ritiri',
    'janus_catalogo.annualita','janus_catalogo.indirizzi','janus_catalogo.articolazioni','janus_catalogo.gold',
    'janus_catalogo.classi_offerta','janus_catalogo.requisiti','janus_catalogo.evidenze','janus_catalogo.audit',
    'janus_catalogo.valutazioni','janus_catalogo.decisioni','janus_economia.incarichi','janus_economia.condizioni',
    'janus_economia.conferme','janus_economia.movimenti','janus_economia.verifiche','janus_attivazione.iscrizioni',
    'janus_attivazione.audit','janus_attivazione.prerequisiti'
  ] LOOP
    parts := string_to_array(name,'.');
    EXECUTE format('GRANT SELECT ON %I.%I TO janus_m5_exec',parts[1],parts[2]);
    EXECUTE format('CREATE POLICY m5_read ON %I.%I FOR SELECT TO janus_m5_exec USING(true)',parts[1],parts[2]);
  END LOOP;
END
$$;
GRANT SELECT (id,nome,cognome,stato,codice) ON public.studenti TO janus_m5_exec;
CREATE POLICY m5_studenti ON public.studenti FOR SELECT TO janus_m5_exec USING(true);
GRANT SELECT (id,nome,cognome,indirizzo_interesse,modalita_interesse,stato) ON public.richieste_contatto TO janus_m5_exec;
CREATE POLICY m5_orientamento ON public.richieste_contatto FOR SELECT TO janus_m5_exec USING(true);
GRANT EXECUTE ON FUNCTION janus_economia.valuta(janus_economia.condizioni,boolean),janus_economia.bilancio(uuid),
  janus_economia.oggi(),janus_economia.tariffa_corrente(text) TO janus_m5_exec;
GRANT SELECT ON janus_economia.politiche,janus_economia.evidenze,janus_economia.rate,janus_economia.allocazioni,
  janus_economia.solleciti,janus_economia.tariffe,janus_economia.tariffe_pubblicate,janus_economia.tariffe_cessate TO janus_m5_exec;
CREATE POLICY m5_politiche ON janus_economia.politiche FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_evidenze ON janus_economia.evidenze FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_rate ON janus_economia.rate FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_allocazioni ON janus_economia.allocazioni FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_solleciti ON janus_economia.solleciti FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_tariffe ON janus_economia.tariffe FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_tariffe_pub ON janus_economia.tariffe_pubblicate FOR SELECT TO janus_m5_exec USING(true);
CREATE POLICY m5_tariffe_stop ON janus_economia.tariffe_cessate FOR SELECT TO janus_m5_exec USING(true);

CREATE FUNCTION janus_campus_locale.sessione(email_account text,s uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid;
BEGIN
  SELECT o.utente INTO a FROM janus_campus_locale.operatori o JOIN janus_privato.profili_aziendali p ON p.utente_id=o.utente
   WHERE o.email=email_account AND p.attivo AND p.ruolo IN ('Admin','Segreteria','Didattica','Amministrazione');
  IF a IS NULL THEN RAISE invalid_authorization_specification; END IF;
  INSERT INTO auth.sessions(id,user_id,not_after) VALUES(s,a,statement_timestamp()+interval '2 hours');
  RETURN a;
END
$$;

CREATE FUNCTION janus_campus_locale.incaricato(a uuid,d uuid,r int) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
SELECT coalesce((SELECT x.assegnato FROM janus_economia.incarichi x
  WHERE x.domanda=d AND x.revisione=r AND x.utente=a ORDER BY x.id DESC LIMIT 1),false)
$$;

CREATE FUNCTION janus_campus_locale.leggi(a uuid,s uuid,op text,p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  prof record;
  pratica_corrente janus_iscrizioni.domande;
  flusso_corrente janus_catalogo.flusso;
  proposta janus_catalogo.proposte;
  c janus_economia.condizioni;
  rev janus_iscrizioni.revisioni;
  iscr janus_attivazione.iscrizioni;
  decisione bigint;
  confermata boolean;
  q text := lower(left(btrim(coalesce(p->>'q','')),120));
  pagina int := greatest(0,least(coalesce((p->>'pagina')::int,0),1000));
  filtro text := coalesce(p->>'stato','');
  ordine text := coalesce(p->>'ordine','recente');
  tid uuid := (p->>'id')::uuid;
  ultima int;
  base jsonb;
BEGIN
  PERFORM set_config('janus_m5.sessione',coalesce(s::text,''),true);
  SELECT o.utente AS id,o.email,x.ruolo, extract(epoch from se.not_after)*1000 AS scade
    INTO prof FROM janus_campus_locale.operatori o JOIN janus_privato.profili_aziendali x ON x.utente_id=o.utente
    JOIN auth.sessions se ON se.user_id=o.utente AND se.id=s
    WHERE o.utente=a AND x.attivo AND se.not_after>statement_timestamp()
      AND x.ruolo IN ('Admin','Segreteria','Didattica','Amministrazione');
  IF NOT FOUND THEN RAISE invalid_authorization_specification; END IF;
  IF op='profilo' THEN RETURN to_jsonb(prof); END IF;
  IF op='esci' THEN DELETE FROM auth.sessions WHERE id=s AND user_id=a; RETURN '{}'; END IF;
  IF op='operatori' AND prof.ruolo='Admin' THEN
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.utente,'email',o.email,'ruolo',x.ruolo)
      ORDER BY o.email),'[]') FROM janus_campus_locale.operatori o JOIN janus_privato.profili_aziendali x
      ON x.utente_id=o.utente AND x.attivo);
  END IF;
  IF op='catalogo' THEN
    IF prof.ruolo NOT IN ('Admin','Segreteria') THEN RAISE insufficient_privilege; END IF;
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.indirizzo,z.codice),'[]') FROM (
      SELECT x.id,x.codice,x.versione,i.nome AS indirizzo,g.nome AS gold,aa.codice AS annualita,ar.nome AS articolazione,
        (SELECT jsonb_agg(cs.classe ORDER BY cs.classe) FROM janus_catalogo.classi_offerta cs WHERE cs.offerta_id=x.id) AS classi,
        (SELECT coalesce(jsonb_agg(jsonb_build_object('codice',r.codice,'tipo',r.tipo,'fase',r.fase,
          'condizione',r.condizione,'versione_testo',r.versione_testo) ORDER BY r.codice),'[]')
          FROM janus_catalogo.requisiti r WHERE r.profilo_id=x.profilo_id AND r.obbligatorio) AS requisiti
      FROM janus_catalogo.offerte x JOIN janus_catalogo.pubblicazioni pp ON pp.offerta_id=x.id
      JOIN janus_catalogo.indirizzi i ON i.codice=x.indirizzo AND i.versione=x.versione_indirizzo
      JOIN janus_catalogo.gold g ON g.codice=x.gold AND g.versione=x.versione_gold
      JOIN janus_catalogo.annualita aa ON aa.id=x.annualita_id
      LEFT JOIN janus_catalogo.articolazioni ar ON ar.codice=x.articolazione AND ar.versione=x.versione_articolazione
      WHERE x.iscrizioni @> janus_economia.oggi() AND ar.tipo IS DISTINCT FROM 'candidata'
        AND NOT EXISTS(SELECT 1 FROM janus_catalogo.ritiri r WHERE r.offerta_id=x.id)
        AND NOT EXISTS(SELECT 1 FROM janus_catalogo.pubblicazioni p2 JOIN janus_catalogo.offerte x2 ON x2.id=p2.offerta_id
          WHERE x2.codice=x.codice AND x2.versione>x.versione)
    ) z);
  END IF;
  IF op='orientamento' THEN
    IF prof.ruolo NOT IN ('Admin','Segreteria') THEN RAISE insufficient_privilege; END IF;
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.cognome,z.nome),'[]') FROM (
      SELECT x.id,x.nome,x.cognome,x.indirizzo_interesse,x.modalita_interesse,x.stato,d.id AS pratica
      FROM public.richieste_contatto x LEFT JOIN janus_iscrizioni.domande d ON d.richiesta_id=x.id
      WHERE (prof.ruolo='Admin' OR ((d.id IS NULL AND x.stato IN ('nuova','contattata','in_valutazione')) OR d.assegnata_a=a))
        AND strpos(lower(x.nome||' '||x.cognome),q)>0 LIMIT 100
    ) z);
  END IF;
  IF op='studenti' THEN
    IF prof.ruolo NOT IN ('Admin','Segreteria') THEN RAISE insufficient_privilege; END IF;
    RETURN (SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.cognome,z.nome),'[]') FROM (
      SELECT st.id,st.codice,st.nome,st.cognome,st.stato,jsonb_agg(jsonb_build_object('id',i.id,'domanda',i.domanda,
        'riferimento',i.riferimento,'stato',i.stato,'data',i.data,'classi',i.fotografia->'classi',
        'gold',i.fotografia->'gold','indirizzo',i.fotografia->'indirizzo') ORDER BY i.data DESC) AS iscrizioni
      FROM janus_attivazione.iscrizioni i JOIN public.studenti st ON st.id=i.studente
      JOIN janus_iscrizioni.domande d ON d.id=i.domanda
      WHERE (prof.ruolo='Admin' OR d.assegnata_a=a) AND strpos(lower(st.nome||' '||st.cognome||' '||st.codice),q)>0
      GROUP BY st.id,st.codice,st.nome,st.cognome,st.stato ORDER BY st.cognome,st.nome,st.id LIMIT 25 OFFSET pagina*25
    ) z);
  END IF;
  IF op='elenco' THEN
    RETURN (WITH perimetro AS (
      SELECT x.id,x.codice,x.assegnata_a,x.origine,x.aggiornata_il,coalesce(f.stato,'bozza') AS stato,
        CASE WHEN prof.ruolo='Admin' OR (prof.ruolo='Segreteria' AND x.assegnata_a=a)
          THEN b.dati->>'nome' END AS nome,
        CASE WHEN prof.ruolo='Admin' OR (prof.ruolo='Segreteria' AND x.assegnata_a=a)
          THEN b.dati->>'cognome' END AS cognome,
        off.gold,aa.codice AS annualita
      FROM janus_iscrizioni.domande x LEFT JOIN janus_iscrizioni.bozze b ON b.domanda_id=x.id
      LEFT JOIN janus_catalogo.flusso f ON f.domanda_id=x.id
      LEFT JOIN LATERAL (SELECT t.offerta_id FROM janus_catalogo.proposte t WHERE t.domanda_id=x.id ORDER BY t.revisione DESC LIMIT 1) prop ON true
      LEFT JOIN janus_catalogo.offerte off ON off.id=prop.offerta_id LEFT JOIN janus_catalogo.annualita aa ON aa.id=off.annualita_id
      WHERE prof.ruolo='Admin' OR (prof.ruolo='Segreteria' AND (x.assegnata_a=a OR x.assegnata_a IS NULL))
        OR (prof.ruolo='Didattica' AND f.didattica_id=a)
        OR (prof.ruolo='Amministrazione' AND janus_campus_locale.incaricato(a,x.id,f.revisione))
    ), filtrato AS (
      SELECT * FROM perimetro z WHERE (filtro='' OR z.stato=filtro)
       AND (coalesce(p->>'origine','')='' OR z.origine=p->>'origine')
       AND (coalesce(p->>'gold','')='' OR z.gold=p->>'gold')
       AND (coalesce(p->>'annualita','')='' OR z.annualita=p->>'annualita')
       AND strpos(lower(concat_ws(' ','M1-'||z.codice,z.nome,z.cognome)),q)>0
    ), numerate AS (
      SELECT *,row_number() OVER(ORDER BY CASE WHEN ordine='nome' THEN cognome END,
         CASE WHEN ordine='meno-recente' THEN aggiornata_il END, aggiornata_il DESC,codice DESC) AS pos FROM filtrato
    )
    SELECT jsonb_build_object('righe',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY pos) FROM numerate z
      WHERE pos BETWEEN pagina*25+1 AND pagina*25+25),'[]'),'totale',(SELECT count(*) FROM filtrato),
      'contatori',coalesce((SELECT jsonb_object_agg(stato,n) FROM (SELECT stato,count(*) n FROM perimetro GROUP BY stato) z),'{}'),
      'annualita',coalesce((SELECT jsonb_agg(DISTINCT annualita) FILTER (WHERE annualita IS NOT NULL) FROM perimetro),'[]')));
  END IF;
  IF op<>'scheda' THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO pratica_corrente FROM janus_iscrizioni.domande WHERE id=tid;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  SELECT * INTO flusso_corrente FROM janus_catalogo.flusso WHERE domanda_id=pratica_corrente.id;
  IF NOT (prof.ruolo='Admin' OR (prof.ruolo='Segreteria' AND pratica_corrente.assegnata_a IS NOT DISTINCT FROM a)
    OR (prof.ruolo='Didattica' AND flusso_corrente.didattica_id IS NOT DISTINCT FROM a)
    OR (prof.ruolo='Amministrazione' AND janus_campus_locale.incaricato(a,pratica_corrente.id,flusso_corrente.revisione))) THEN RAISE no_data_found; END IF;
  SELECT * INTO rev FROM janus_iscrizioni.revisioni WHERE domanda_id=pratica_corrente.id ORDER BY numero DESC LIMIT 1;
  ultima := rev.numero;
  SELECT * INTO proposta FROM janus_catalogo.proposte WHERE domanda_id=pratica_corrente.id AND revisione=ultima;
  SELECT * INTO iscr FROM janus_attivazione.iscrizioni WHERE domanda=pratica_corrente.id;
  SELECT valutazione_id INTO decisione FROM janus_catalogo.decisioni WHERE domanda_id=pratica_corrente.id AND revisione=ultima;
  SELECT * INTO c FROM janus_economia.condizioni WHERE domanda=pratica_corrente.id AND revisione=ultima ORDER BY versione DESC LIMIT 1;
  confermata := EXISTS(SELECT 1 FROM janus_economia.conferme h WHERE h.condizione=c.id);
  base := jsonb_build_object('id',pratica_corrente.id,'codice','M1-'||pratica_corrente.codice,'origine',pratica_corrente.origine,'stato',coalesce(flusso_corrente.stato,'bozza'),
    'versione',pratica_corrente.versione,'assegnata_a',pratica_corrente.assegnata_a,'revisione',ultima,'congelata_corrente',coalesce(rev.versione_bozza+1=pratica_corrente.versione,false),
    'proposta',CASE WHEN proposta.domanda_id IS NOT NULL THEN jsonb_build_object('offerta',proposta.offerta_id,'classi',proposta.classi,
      'firma',proposta.firma,'rappresentante',proposta.rappresentante) END,
    'decisione',decisione,
    'prerequisito',(SELECT x.richiesto FROM janus_attivazione.prerequisiti x WHERE x.offerta=proposta.offerta_id ORDER BY x.id DESC LIMIT 1),
    'requisiti',coalesce((SELECT jsonb_agg(jsonb_build_object('codice',r.codice,'tipo',r.tipo,'fase',r.fase,
      'condizione',r.condizione,'versione_testo',r.versione_testo) ORDER BY r.codice)
      FROM janus_catalogo.requisiti r WHERE r.profilo_id=proposta.profilo_id AND r.obbligatorio),'[]'),
    'checklist',coalesce((SELECT jsonb_object_agg(x.fase,x.regole) FROM (
      SELECT DISTINCT ON(v.fase) v.fase,v.regole FROM janus_catalogo.valutazioni v WHERE v.domanda_id=pratica_corrente.id
       AND v.revisione=ultima ORDER BY v.fase,v.id DESC) x),'{}'),
    'attivazione',CASE WHEN iscr.id IS NOT NULL THEN jsonb_build_object('studente',iscr.studente,
       'iscrizione',iscr.id,'riferimento',iscr.riferimento,'regole',iscr.fotografia->'regole') END);
  IF prof.ruolo IN ('Admin','Segreteria') THEN
    base := base || jsonb_build_object('dati',(SELECT b.dati FROM janus_iscrizioni.bozze b WHERE b.domanda_id=pratica_corrente.id),
      'revisioni',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.numero DESC) FROM (
        SELECT rr.numero,rr.versione_bozza,rr.congelata_il FROM janus_iscrizioni.revisioni rr WHERE rr.domanda_id=pratica_corrente.id
        ORDER BY rr.numero DESC LIMIT 50) z),'[]'),
      'storico',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.data DESC) FROM (
        SELECT x.operazione,x.data,x.revisione FROM janus_catalogo.audit x WHERE x.oggetto=pratica_corrente.id
        UNION ALL SELECT x.operazione,x.data,x.revisione FROM janus_attivazione.audit x WHERE x.domanda=pratica_corrente.id
        UNION ALL SELECT x.azione,x.avvenuta_il,x.revisione FROM janus_iscrizioni.audit x WHERE x.domanda_id=pratica_corrente.id
        ORDER BY 2 DESC LIMIT 60) z),'[]'),
      'prove',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.id DESC) FROM (
        SELECT x.id,x.tipo,x.requisito,x.esito,x.valida_fino,
          CASE WHEN x.tipo='identita' THEN x.dettagli->>'identificatore' END AS identificatore
        FROM janus_catalogo.evidenze x WHERE x.domanda_id=pratica_corrente.id AND x.revisione=ultima ORDER BY x.id DESC LIMIT 80) z),'[]'));
  END IF;
  IF prof.ruolo IN ('Admin','Amministrazione','Segreteria') THEN
    base := base || jsonb_build_object('economia',jsonb_build_object(
      'stato',CASE WHEN confermata THEN 'confermata' WHEN c.id IS NULL THEN 'assente' ELSE 'preparazione' END,
      'regole',janus_economia.valuta(c,confermata)));
  END IF;
  IF prof.ruolo IN ('Admin','Amministrazione') THEN
    base := base || jsonb_build_object('condizione',CASE WHEN c.id IS NOT NULL THEN to_jsonb(c) END,
      'tariffa',(SELECT jsonb_build_object('base',t.base,'versione',t.versione) FROM janus_catalogo.offerte off
        CROSS JOIN LATERAL janus_economia.tariffa_corrente(off.gold) AS t WHERE off.id=proposta.offerta_id),
      'rate',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.numero) FROM janus_economia.bilancio(c.id) z),'[]'),
      'movimenti',coalesce((SELECT jsonb_agg(to_jsonb(z) ORDER BY z.data DESC) FROM (
        SELECT m.id,m.attore,m.riferimento,m.importo,m.data,v.esito FROM janus_economia.movimenti m
        LEFT JOIN janus_economia.verifiche v ON v.movimento=m.id WHERE m.condizione=c.id ORDER BY m.data DESC LIMIT 50) z),'[]'));
  END IF;
  RETURN base;
END
$$;
ALTER FUNCTION janus_campus_locale.sessione(text,uuid) OWNER TO janus_m5_exec;
ALTER FUNCTION janus_campus_locale.leggi(uuid,uuid,text,jsonb) OWNER TO janus_m5_exec;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA janus_campus_locale FROM PUBLIC,anon,authenticated,service_role,janus_m1_gateway;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA janus_campus_locale TO janus_m5_exec;
GRANT EXECUTE ON FUNCTION janus_campus_locale.sessione(text,uuid),janus_campus_locale.leggi(uuid,uuid,text,jsonb) TO janus_m1_gateway;

-- Anteprima ATT senza duplicare il motore M4. Si ferma prima di ogni scrittura.
DO $$
DECLARE s text := pg_get_functiondef('janus_attivazione.esegui(uuid,uuid,text,jsonb)'::regprocedure);
BEGIN
  IF strpos(s,'  IF stu IS NULL THEN')=0 OR strpos(s,'IF op<>''attiva'' THEN')=0 THEN
    RAISE EXCEPTION 'Contratto M4 inatteso'; END IF;
  s := replace(s,'WHEN ''attiva'' THEN ARRAY[''chiave'',''decisione'']',
      'WHEN ''attiva'' THEN ARRAY[''chiave'',''decisione''] WHEN ''valida'' THEN ARRAY[''decisione'']');
  s := replace(s,'op=''attiva'' AND ruolo<>''Segreteria''','op IN (''attiva'',''valida'') AND ruolo<>''Segreteria''');
  s := replace(s,'''audit'',''attiva'',''riconcilia''','''audit'',''attiva'',''valida'',''riconcilia''');
  s := replace(s,'IF op<>''attiva'' THEN','IF op NOT IN (''attiva'',''valida'') THEN');
  s := replace(s,'  IF stu IS NULL THEN','  IF op=''valida'' THEN RETURN jsonb_build_object(''esito'',''pronta'',''regole'',regole); END IF;
  IF stu IS NULL THEN');
  s := replace(s,'  rev := (p->>''revisione'')::int;',
     '  decisione_attesa := (p->>''decisione'')::bigint; rev := (p->>''revisione'')::int;');
  EXECUTE s;
END
$$;
COMMIT;
