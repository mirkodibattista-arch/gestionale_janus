SET LOCAL ROLE anon;
SELECT m0_checks.denied('Anon: lettura Orientamento', 'SELECT id FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Anon: lettura studenti', 'SELECT id FROM public.studenti', '42501');
SELECT m0_checks.denied('Anon: invio diretto', $$INSERT INTO public.richieste_contatto
  (nome,cognome,email,telefono,informativa_letta) VALUES ('Demo','Demo','m0@example.test','00000000',true)$$, '42501');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT m0_checks.denied('Authenticated: lettura Orientamento', 'SELECT id FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Authenticated: mutazione stato', $$UPDATE public.richieste_contatto SET stato = 'chiusa'$$, '42501');
SELECT m0_checks.denied('Authenticated: lettura profili', 'SELECT utente_id FROM janus_privato.profili_aziendali', '42501');
SELECT m0_checks.denied('Authenticated: lettura dettagli studente', 'SELECT id FROM public.studenti_dati_personali', '42501');
SELECT m0_checks.denied('Authenticated: lettura referenti', 'SELECT id FROM public.referenti', '42501');
SELECT m0_checks.denied('Authenticated: lettura legami', 'SELECT id FROM public.studenti_referenti', '42501');
SELECT m0_checks.denied('Authenticated: inserimento studente', $$INSERT INTO public.studenti
  (codice,nome,cognome) VALUES ('M0-ALTRO','Demo','Demo')$$, '42501');
RESET ROLE;

SAVEPOINT m0_rls;
GRANT SELECT (id) ON public.richieste_contatto TO authenticated;
SET LOCAL ROLE authenticated;
SELECT m0_checks.ok('RLS: anche con grant di test le richieste sono invisibili',
  (SELECT count(id) = 0 FROM public.richieste_contatto));
RESET ROLE;
ROLLBACK TO SAVEPOINT m0_rls;

SET LOCAL ROLE service_role;
SELECT m0_checks.denied('Service role: INSERT sulla colonna id negato', $$INSERT INTO public.richieste_contatto
  (id,nome,cognome,email,telefono,informativa_letta)
  VALUES (gen_random_uuid(),'Demo','Demo','m0@example.test','00000000',true)$$, '42501');
SELECT m0_checks.denied('Service role: SELECT Orientamento negato', 'SELECT id FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Service role: INSERT RETURNING id negato', $$INSERT INTO public.richieste_contatto
  (nome,cognome,email,telefono,informativa_letta) VALUES ('Demo','Demo','m0@example.test','00000000',true) RETURNING id$$, '42501');
SELECT m0_checks.denied('Service role: lettura anagrafica', 'SELECT id FROM public.studenti', '42501');
RESET ROLE;

SET LOCAL ROLE janus_orientation_reader;
SELECT m0_checks.ok('Reader: lettura proiezione richiesta', (SELECT count(id) = 21 FROM public.richieste_contatto));
SELECT m0_checks.ok('Reader: lettura proiezione profilo', (SELECT count(ruolo) = 3 FROM janus_privato.profili_aziendali));
SELECT m0_checks.denied('Reader: consenso marketing escluso', 'SELECT consenso_marketing FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Reader: SELECT * escluso', 'SELECT * FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Reader: colonna profilo non concessa', 'SELECT creato_il FROM janus_privato.profili_aziendali', '42501');
SELECT m0_checks.denied('Reader: UPDATE status negato', $$UPDATE public.richieste_contatto SET stato = 'chiusa'$$, '42501');
SELECT m0_checks.denied('Reader: DELETE richiesta negato', 'DELETE FROM public.richieste_contatto', '42501');
SELECT m0_checks.denied('Reader: DML profili negato', 'UPDATE janus_privato.profili_aziendali SET attivo = true', '42501');
SELECT m0_checks.denied('Reader: SELECT auth.users negato', 'SELECT id FROM auth.users', '42501');
RESET ROLE;

SELECT m0_checks.ok('Edge: membership reader con SET e senza ereditarietà',
  pg_has_role('janus_orientation_edge', 'janus_orientation_reader', 'SET') AND
  NOT pg_has_role('janus_orientation_edge', 'janus_orientation_reader', 'USAGE'));
SELECT m0_checks.ok('Frontend: EXECUTE funzione automatica revocato',
  NOT has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE') AND
  NOT has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE'));
SELECT m0_checks.ok('Frontend: EXECUTE helper updated_at revocato',
  NOT has_function_privilege('anon', 'private.janus_set_updated_at()', 'EXECUTE') AND
  NOT has_function_privilege('authenticated', 'private.janus_set_updated_at()', 'EXECUTE'));
