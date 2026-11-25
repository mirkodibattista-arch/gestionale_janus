-- Rollback operativo locale. Conserva le pratiche, le bozze e lo storico.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'janus_m0'
     OR current_setting('janus.m1_local', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'M1 richiede il cluster di collaudo locale janus_m0';
  END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION janus_iscrizioni.esegui(uuid, uuid, text, jsonb) FROM janus_m1_gateway;
ALTER ROLE janus_m1_gateway NOLOGIN;
COMMIT;
