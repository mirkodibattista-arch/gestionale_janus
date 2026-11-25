BEGIN;
DO $$
BEGIN
  IF current_database()<>'janus_m0' OR current_setting('janus.m4_local',true) IS DISTINCT FROM 'on'
  THEN RAISE EXCEPTION 'M4 richiede la base sintetica locale janus_m0'; END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION janus_attivazione.esegui(uuid,uuid,text,jsonb) FROM janus_m1_gateway;
COMMIT;
