-- Proiezione locale minima di una tabella gestita da Supabase, assente in M0.
CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  not_after timestamptz
);
ALTER TABLE auth.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth.sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON auth.sessions FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO auth.users (id)
SELECT ('00000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid
FROM generate_series(1, 11) AS i;

INSERT INTO janus_privato.profili_aziendali (utente_id, ruolo, attivo)
SELECT ('00000000-0000-4000-8000-0000000001' || n)::uuid, ruolo, attivo
FROM (VALUES ('01','Admin',true), ('02','Segreteria',true), ('03','Segreteria',true),
  ('04','Segreteria',false), ('05','Supervisore',true), ('06','Didattica',true),
  ('07','Amministrazione',true), ('08','Tutor',true), ('09','Audit',true),
  ('11','Segreteria',true)) f(n,ruolo,attivo);

INSERT INTO auth.sessions (id, user_id, not_after)
SELECT ('00000000-0000-4000-8000-0000000002' || lpad(i::text, 2, '0'))::uuid,
  ('00000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid,
  CASE WHEN i = 11 THEN now() - interval '1 hour' END
FROM generate_series(1, 11) AS i;

INSERT INTO public.richieste_contatto (id, nome, cognome, email, telefono, indirizzo_interesse,
  modalita_interesse, messaggio, informativa_letta, consenso_marketing, stato)
SELECT ('00000000-0000-4000-8000-0000000003' || lpad(i::text, 2, '0'))::uuid,
  'M1-' || i, 'Sintetico', 'm1-' || i || '@example.test', '0000000000', 'Informatica',
  'gold_digital', 'Messaggio sintetico riservato', true, true,
  CASE WHEN i = 4 THEN 'chiusa' ELSE 'nuova' END
FROM generate_series(1, 5) AS i;
