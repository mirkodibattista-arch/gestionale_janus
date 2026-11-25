SELECT m0_checks.ok('Default profilo inattivo',
  (SELECT NOT attivo FROM janus_privato.profili_aziendali
    WHERE utente_id = '00000000-0000-4000-8000-000000000003'));
SELECT m0_checks.denied('Ruolo applicativo sconosciuto', $$UPDATE janus_privato.profili_aziendali
  SET ruolo = 'Studente' WHERE utente_id = '00000000-0000-4000-8000-000000000001'$$, '23514');
SELECT m0_checks.denied('Profilo senza utente Auth', $$INSERT INTO janus_privato.profili_aziendali
  (utente_id, ruolo) VALUES ('00000000-0000-4000-8000-000000000099', 'Admin')$$, '23503');
SELECT m0_checks.denied('Codice studente univoco', $$INSERT INTO public.studenti
  (codice, nome, cognome) VALUES ('M0-1', 'Altro', 'Sintetico')$$, '23505');
SELECT m0_checks.denied('Stato studente sconosciuto', $$UPDATE public.studenti SET stato = 'bozza'$$, '23514');
SELECT m0_checks.denied('Dati personali con studente inesistente', $$INSERT INTO public.studenti_dati_personali
  (studente_id) VALUES ('00000000-0000-4000-8000-000000000099')$$, '23503');
SELECT m0_checks.denied('Un dettaglio anagrafico per studente', $$INSERT INTO public.studenti_dati_personali
  (studente_id) VALUES ('00000000-0000-4000-8000-000000000011')$$, '23505');
SELECT m0_checks.denied('CF studente univoco', $$INSERT INTO public.studenti_dati_personali
  (studente_id, codice_fiscale) VALUES ('00000000-0000-4000-8000-000000000012', 'AAAAAAAAAAAAAAAA')$$, '23505');
SELECT m0_checks.denied('CF studente formato', $$UPDATE public.studenti_dati_personali SET codice_fiscale = 'breve'$$, '23514');
SELECT m0_checks.denied('CF referente univoco quando valorizzato', $$INSERT INTO public.referenti
  (nome, cognome, codice_fiscale) VALUES ('Altro', 'Sintetico', 'BBBBBBBBBBBBBBBB')$$, '23505');
SELECT m0_checks.denied('Coppia studente–referente univoca', $$INSERT INTO public.studenti_referenti
  (studente_id, referente_id, relazione) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000021', 'altro')$$, '23505');
SELECT m0_checks.denied('Referente inesistente', $$UPDATE public.studenti_referenti
  SET referente_id = '00000000-0000-4000-8000-000000000099'$$, '23503');
SELECT m0_checks.denied('Qualifica incoerente con rappresentanza verificata',
  $$UPDATE public.studenti_referenti SET qualifiche = ARRAY['contatto'] WHERE rappresentanza_verificata$$, '23514');
SELECT m0_checks.denied('Verifica senza data',
  $$UPDATE public.studenti_referenti SET rappresentanza_verificata_il = NULL WHERE rappresentanza_verificata$$, '23514');
SELECT m0_checks.denied('Verificatore inesistente', $$UPDATE public.studenti_referenti
  SET rappresentanza_verificata_da = '00000000-0000-4000-8000-000000000099' WHERE rappresentanza_verificata$$, '23503');
SELECT m0_checks.denied('Eliminazione referente collegato', $$DELETE FROM public.referenti$$, '23503');
SELECT m0_checks.denied('Eliminazione utente verificatore', $$DELETE FROM auth.users
  WHERE id = '00000000-0000-4000-8000-000000000002'$$, '23503');
SELECT m0_checks.denied('Eliminazione studente con dati personali', $$DELETE FROM public.studenti
  WHERE id = '00000000-0000-4000-8000-000000000011'$$, '23503');

SAVEPOINT m0_cascade;
DELETE FROM public.studenti WHERE id = '00000000-0000-4000-8000-000000000012';
DELETE FROM auth.users WHERE id = '00000000-0000-4000-8000-000000000003';
SELECT m0_checks.ok('Cascata studente–referente', (SELECT count(*) = 1 FROM public.studenti_referenti));
SELECT m0_checks.ok('Cascata utente–profilo', (SELECT count(*) = 2 FROM janus_privato.profili_aziendali));
ROLLBACK TO SAVEPOINT m0_cascade;

SELECT m0_checks.denied('Email Orientamento non valida', $$UPDATE public.richieste_contatto
  SET email = 'sintetico@exampletest'$$, '23514');
SELECT m0_checks.denied('Informativa Orientamento obbligatoria', $$UPDATE public.richieste_contatto
  SET informativa_letta = false$$, '23514');
SELECT m0_checks.denied('Modalità Orientamento sconosciuta', $$UPDATE public.richieste_contatto
  SET modalita_interesse = 'altra'$$, '23514');
SELECT m0_checks.ok('Default pubblici dopo inserimento service_role', (SELECT count(*) = 21
  FROM public.richieste_contatto WHERE id IS NOT NULL AND ricevuta_il IS NOT NULL
    AND versione_informativa = 'consultazione-v1' AND NOT consenso_marketing));

UPDATE public.studenti SET cognome = cognome;
UPDATE public.studenti_dati_personali SET comune = comune;
UPDATE public.referenti SET nome = nome;
UPDATE public.studenti_referenti SET note = note;
SELECT m0_checks.ok('Trigger updated_at su studenti', (SELECT bool_and(updated_at = transaction_timestamp()) FROM public.studenti));
SELECT m0_checks.ok('Trigger updated_at su dati personali', (SELECT bool_and(updated_at = transaction_timestamp()) FROM public.studenti_dati_personali));
SELECT m0_checks.ok('Trigger updated_at su referenti', (SELECT bool_and(updated_at = transaction_timestamp()) FROM public.referenti));
SELECT m0_checks.ok('Trigger updated_at su legami', (SELECT bool_and(updated_at = transaction_timestamp()) FROM public.studenti_referenti));

SAVEPOINT m0_event;
CREATE TABLE public.m0_probe (id integer);
CREATE TABLE private.m0_probe (id integer);
SELECT m0_checks.ok('ensure_rls abilita RLS in public',
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m0_probe'::regclass));
SELECT m0_checks.ok('ensure_rls limita il proprio ambito a public',
  (SELECT NOT relrowsecurity FROM pg_class WHERE oid = 'private.m0_probe'::regclass));
ROLLBACK TO SAVEPOINT m0_event;
