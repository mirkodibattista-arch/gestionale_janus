BEGIN;
DO $$
BEGIN
  IF current_database()<>'janus_m0' OR current_setting('janus.m3_local',true) IS DISTINCT FROM 'on'
    THEN RAISE EXCEPTION 'M3 richiede la base locale janus_m0'; END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION janus_economia.esegui(uuid,uuid,text,jsonb) FROM janus_m1_gateway;
COMMIT;
