CREATE SCHEMA m0_checks;
GRANT USAGE ON SCHEMA m0_checks TO PUBLIC;

CREATE FUNCTION m0_checks.ok(label text, condition boolean) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $body$
BEGIN
  IF condition IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Controllo M0 fallito: %', label;
  END IF;
  RETURN label;
END;
$body$;

CREATE FUNCTION m0_checks.denied(label text, statement text, expected text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER AS $body$
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = expected THEN RETURN label; END IF;
    RAISE EXCEPTION 'Controllo M0 fallito: % (atteso %, ricevuto %)', label, expected, SQLSTATE;
  END;
  RAISE EXCEPTION 'Controllo M0 fallito: % (operazione riuscita)', label;
END;
$body$;
