-- Arresta i nuovi comandi M2 e conserva le revisioni e i vincoli di stato.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'janus_m0' OR current_setting('janus.m2_local', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'M2 richiede la base di collaudo locale janus_m0';
  END IF;
END
$$;
REVOKE EXECUTE ON FUNCTION janus_catalogo.esegui(uuid,uuid,text,jsonb) FROM janus_m1_gateway;
COMMIT;
