-- Eseguire esclusivamente sul progetto Campus appena configurato.
INSERT INTO public.richieste_contatto
  (id,nome,cognome,email,telefono,indirizzo_interesse,modalita_interesse,informativa_letta,versione_informativa)
VALUES
  ('10000000-0000-4000-8000-000000000601','SINT-ADA','SINT-ORIENTAMENTO',
   'sint-ada@example.test','0000000000','Liceo Scientifico','gold_digital',true,'SINT-M6'),
  ('10000000-0000-4000-8000-000000000602','SINT-LUCA','SINT-ORIENTAMENTO',
   'sint-luca@example.test','0000000000','Liceo Scientifico','gold_digital',true,'SINT-M6')
ON CONFLICT (id) DO NOTHING;
