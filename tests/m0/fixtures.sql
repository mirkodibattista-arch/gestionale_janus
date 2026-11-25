-- Identità, contatti e codici fittizi creati esclusivamente per M0.
INSERT INTO auth.users (id) VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
INSERT INTO janus_privato.profili_aziendali (utente_id, ruolo, attivo) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Admin', true),
  ('00000000-0000-4000-8000-000000000002', 'Didattica', true);
INSERT INTO janus_privato.profili_aziendali (utente_id, ruolo)
  VALUES ('00000000-0000-4000-8000-000000000003', 'Admin');
INSERT INTO public.studenti (id, codice, nome, cognome, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000011', 'M0-1', 'Studente Uno', 'Sintetico', '2000-01-01'),
  ('00000000-0000-4000-8000-000000000012', 'M0-2', 'Studente Due', 'Sintetico', '2000-01-01');
INSERT INTO public.studenti_dati_personali (studente_id, codice_fiscale, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000011', 'AAAAAAAAAAAAAAAA', '2000-01-01');
INSERT INTO public.referenti (id, nome, cognome, codice_fiscale, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000021', 'Referente Uno', 'Sintetico', 'BBBBBBBBBBBBBBBB', '2000-01-01');
INSERT INTO public.studenti_referenti (studente_id, referente_id, relazione, qualifiche,
  rappresentanza_verificata, rappresentanza_verificata_il, rappresentanza_verificata_da, updated_at) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000021', 'tutore_legale',
    ARRAY['rappresentante_legale'], true, now(), '00000000-0000-4000-8000-000000000002', '2000-01-01'),
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000021', 'altro',
    ARRAY['contatto'], false, NULL, NULL, '2000-01-01');

SET LOCAL ROLE service_role;
INSERT INTO public.richieste_contatto (nome, cognome, email, telefono, indirizzo_interesse,
  modalita_interesse, messaggio, informativa_letta, versione_informativa, consenso_marketing)
SELECT 'Allievo ' || i, 'Sintetico', 'm0-' || i || '@example.test', '0000000000',
  'Informatica', 'gold_digital', 'Messaggio sintetico ' || i, true, 'consultazione-v1', false
FROM generate_series(1, 21) i;
RESET ROLE;
UPDATE public.richieste_contatto
  SET stato = 'contattata', ricevuta_il = '2026-11-01 00:00Z'
  WHERE nome = 'Allievo 1';
