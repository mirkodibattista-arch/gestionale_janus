CREATE SCHEMA janus_sessioni;
REVOKE ALL ON SCHEMA janus_sessioni FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE janus_sessioni.sessioni (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  not_after timestamptz NOT NULL,
  livello text NOT NULL CHECK (livello IN ('aal1', 'aal2'))
);
ALTER TABLE janus_sessioni.sessioni ENABLE ROW LEVEL SECURITY;

-- The migration owner must have the hosted project's read access to these columns.
-- Application execution roles never receive privileges on managed Auth objects.
CREATE FUNCTION janus_sessioni.ruolo(a uuid, s uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.ruolo
  FROM janus_privato.profili_aziendali p
  JOIN auth.sessions x ON x.user_id = p.utente_id
  WHERE p.utente_id = a AND p.attivo AND x.id = s
    AND (x.not_after IS NULL OR x.not_after > statement_timestamp())
    AND p.ruolo IN ('Admin', 'Segreteria', 'Didattica', 'Amministrazione')
$$;

CREATE FUNCTION janus_sessioni.autorizzata(a uuid, s uuid, livello text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(
    janus_sessioni.ruolo(a, s) = ANY (
      CASE WHEN livello = 'aal2'
      THEN ARRAY['Admin', 'Segreteria', 'Didattica', 'Amministrazione']
      ELSE ARRAY['Segreteria', 'Didattica', 'Amministrazione'] END
    ), false
  )
$$;

CREATE FUNCTION janus_sessioni.registra(a uuid, s uuid, scadenza timestamptz, livello text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF scadenza <= statement_timestamp() OR scadenza > statement_timestamp() + interval '2 hours'
     OR NOT janus_sessioni.autorizzata(a, s, livello)
     OR NOT EXISTS (SELECT 1 FROM janus_campus_locale.operatori WHERE utente = a)
  THEN RAISE invalid_authorization_specification; END IF;
  INSERT INTO janus_sessioni.sessioni(id, user_id, not_after, livello)
    VALUES (s, a, scadenza, livello) ON CONFLICT (id) DO NOTHING;
END;
$$;

CREATE FUNCTION janus_sessioni.revoca(a uuid, s uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE janus_sessioni.sessioni SET not_after = '-infinity'
  WHERE id = s AND user_id = a
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA janus_sessioni FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA janus_sessioni FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION janus_sessioni.pronta() RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT to_regprocedure('janus_campus_locale.leggi(uuid,uuid,text,jsonb)') IS NOT NULL
     AND to_regprocedure('janus_attivazione.esegui(uuid,uuid,text,jsonb)') IS NOT NULL
$$;
REVOKE ALL ON FUNCTION janus_sessioni.pronta() FROM PUBLIC, anon, authenticated, service_role;
