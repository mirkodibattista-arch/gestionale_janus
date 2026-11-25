# JANUS Digital Campus — Rapporto tecnico M1

25 novembre 2026 · Persistenza locale delle domande di iscrizione

## Baseline e perimetro

Il bundle M0 ha superato SHA-256 e `git bundle verify`. Base verificata `fd8384af47aa8bfa46f97d7e2e78f41983918622`. PostgreSQL 17.11 nativo ha ricostruito lo schema M0 da zero e superato la suite di 66 controlli. M1 è su `feat/janus-m1-pratiche` con M0 come genitore. App React, form pubblico, Edge Functions esistenti e test della demo hanno lo stesso contenuto di M0.

La persistenza M1 è raggiungibile dal gateway HTTP locale. Le pratiche sono in stato `bozza`. Il congelamento archivia un’istantanea e lascia la bozza modificabile. Il collegamento opzionale a uno studente già presente è una FK, senza scritture in anagrafica. Presentazione, approvazione, offerte, documenti, pagamenti e attivazione sono fuori perimetro.

## Schema ER

```mermaid
erDiagram
    DOMANDE ||--|| BOZZE : contiene
    DOMANDE ||--o{ REVISIONI : archivia
    DOMANDE ||--o{ AUDIT : registra
    REVISIONI o|--o{ AUDIT : riguarda
    DOMANDE {
        uuid id PK
        bigint codice UK
        uuid richiesta_id FK
        uuid studente_id FK
        uuid assegnata_a FK
        integer versione
        jsonb dati_origine
    }
    BOZZE {
        uuid domanda_id PK, FK
        jsonb dati
    }
    REVISIONI {
        uuid domanda_id PK, FK
        integer numero PK
        integer versione_bozza
        jsonb dati
        uuid studente_id FK
    }
    AUDIT {
        bigint id PK
        uuid domanda_id FK
        uuid attore_id FK
        integer revisione FK
        text azione
        integer versione
    }
```

| Relazione esterna | Regola |
|---|---|
| Domanda → `public.richieste_contatto` | Origine manuale senza FK. Una richiesta può dare origine a una sola pratica, con riferimento e campi importati conservati. |
| Domanda e revisione → `public.studenti` | Una FK facoltativa. Una pratica o revisione può riferirsi a uno studente esistente. Lo schema M1 non ha privilegi di scrittura sull’anagrafica. |
| Domanda, revisione e audit → `auth.users` | Identificativi di attori e assegnazioni per la tracciabilità. Identità, ruolo e sessione vengono controllati a ogni comando. |
| Sessione/profilo → `auth.sessions`, `janus_privato.profili_aziendali` | Gateway estrae attore e sessione dal JWT firmato. Il DB verifica associazione, scadenza della sessione e ruolo aziendale corrente. |

La bozza M1 accetta stringhe di lunghezza limitata per nome, cognome, email, telefono, data di nascita, comune e provincia di residenza, indirizzo e modalità d’interesse. Il salvataggio sostituisce l’intero contenuto della bozza e richiede la versione attesa. Il formato applicativo è 1. Le regole PRE/APP/ATT saranno applicate alle fasi pertinenti. `dati_origine` è una copia di provenienza distinta, non modificabile dall’operatore.

## Autorizzazioni implementate

Ogni riga applicativa è protetta da RLS abilitata e forzata. Solo il login tecnico dedicato può invocare la funzione di comando privata, con proprietario NOLOGIN e senza BYPASSRLS. Lo schema non è aggiunto alla Data API. I ruoli browser e di servizio non hanno grants sulle tabelle o sulla funzione. Il login tecnico non ha grants diretti sulle righe o EXECUTE sugli helper.

| Capacità | Admin attivo | Segreteria attiva | Supervisore, Didattica, Amministrazione, Tutor, Audit, utenti esterni o senza profilo attivo |
|---|---|---|---|
| Elenco | Pratiche con metadati minimi | Assegnate a sé e coda non assegnata con soli metadati | Negata |
| Dettaglio e storico revisioni | Sì | Solo pratica assegnata a sé | Negata |
| Crea e converti | Capacità operativa non abilitata | Sì, assegnazione iniziale determinata dal server | Negata |
| Salva e congela | Capacità operativa non abilitata | Solo pratica assegnata a sé | Negata |
| Assegna o sposta nella coda | Sì, assegnatario di Segreteria attivo | Negata | Negata |
| Collega o scollega studente esistente | Sì, riferimento puntuale | Negata | Negata |
| Consulta audit della pratica | Sì | Negata | Negata |
| Riscrivi revisioni o audit | Negata | Negata | Negata |

Decisioni adottate per M1. L’Admin ha supervisione, assegnazione e collegamento, secondo il criterio della capacità operativa esplicita. Ogni pratica creata dalla Segreteria nasce assegnata all’autore. La coda contiene i metadati delle sole pratiche senza assegnatario. L’Admin ridistribuisce le pratiche. Una richiesta chiusa è esclusa dalle nuove conversioni. Un retry autorizzato risolve la pratica già esistente anche se la richiesta originaria cambia stato. Deleghe e proiezioni di Didattica e Amministrazione sono disabilitate in questo perimetro.

## Comandi e concorrenza

Endpoint HTTP locali `POST /v1/pratiche/<azione>` con `Authorization: Bearer` e corpo JSON. Ogni risposta riuscita espone `dato`. Errori minimizzati con `errore`, senza payload, token o dettagli SQL. La firma è verificata tramite un JWKS pubblico locale. La connessione del gateway è vincolata al loopback.

| Azione | Campi del corpo |
|---|---|
| `crea`, `converti` | `dati` facoltativo per crea. `richiesta_id` per converti. |
| `elenco` | `prima_di` facoltativo, progressivo testuale del cursore. |
| `dettaglio`, `revisioni`, `revisione` | `id`. La lista revisioni accetta `prima_di` con il numero della revisione. Il dettaglio storico richiede `numero`. |
| `salva`, `congela` | `id`, `versione`, più `dati` per salva. |
| `assegna`, `collega` | `id`, `versione` e, rispettivamente, `assegnata_a` oppure `studente_id`. Il valore esplicito `null` rimuove l’associazione. |
| `audit` | `id`, `prima_di` facoltativo, ID audit. |

Le liste hanno un massimo di 50 record per pagina. Il codice SQLSTATE della concorrenza viene tradotto in HTTP 409. L’API usa HTTP 404 uniforme per pratica assente o fuori perimetro, 401 per sessione priva di validità, 403 per capacità mancante e 422 per input o riferimenti non validi.

I comandi prendono un lock condiviso sul profilo attivo e un lock sulla pratica. Per i cambi di bozza, congelamento, assegnazione e collegamento, il controllo della versione avviene dopo il lock. Incremento di versione e registrazione dell’audit fanno parte della stessa transazione. I dati della bozza, i contatti e i token non sono memorizzati nell’audit. Lo storico e l’audit usano grants append-only e trigger che impediscono anche gli aggiornamenti e le cancellazioni accidentali.

La conversione usa un vincolo univoco sulla FK di Orientamento. Il comando copia nome, cognome, email, telefono, interesse per l’indirizzo e per la modalità. Sono tutti dichiarati non verificati. Messaggio, informative e marketing restano nel loro sistema d’origine. Un secondo attraversamento concorrente attende la decisione del primo e riesegue il controllo del perimetro. Domanda, bozza e audit sono inseriti atomicamente. Il comando non muta la richiesta né l’anagrafica.

## Esiti di collaudo

| Prova | Risultato |
|---|---:|
| M0 ricostruita su PostgreSQL 17.11 nativo | 66/66 |
| M1 con PostgreSQL 17.11 nativo, gateway HTTP e JWT sintetici | 22/22 gruppi |
| Test Orientamento e Iscrizioni del repository | 6/6 e 16/16 |
| Typecheck, build e suite `npm test` | Superati |
| Playwright Chromium con due worker | 45/45 |
| Playwright Firefox | 45/45 |
| Ripetizione mirata caso Chromium Admin desktop con due worker | 8/8 |

Le prove M1 rilevano lock PostgreSQL reali per salvataggi, revoca del profilo e conversione simultanea. Il test di guasto al momento dell’INSERT di audit verifica l’assenza di residui in domanda e bozza. La nuova connessione dopo riavvio del gateway legge la bozza persistita. Il confronto integrale delle tabelle M0 conferma che studenti, dati personali, referenti, legami e richieste originali conservano i loro contenuti. La lettura di Orientamento è stata ripetuta dopo il DDL con il repository e il ruolo tecnico originali.

Il timeout Chromium M0 è stato indagato ripetendo otto volte il caso Admin a 1440 px con due worker, mantenendo il tracciamento in caso di errore e tutte le asserzioni. Anche il giro completo Chromium con due worker è passato. Il timeout non si è ripresentato, quindi la causa non è dimostrata.

## Rollback

1. Fermare il gateway e attendere che si chiudano le transazioni locali.
2. Sul solo cluster di prova, eseguire `supabase/m1-local/disabilita.sql` con la variabile di sessione `janus.m1_local=on`. Revoca EXECUTE al gateway e ne disabilita il LOGIN. Verificato su PostgreSQL nativo.
3. Lasciare disponibili pratiche, bozze, revisioni e audit per un ripristino operativo. La riapertura richiede un’esplicita nuova concessione di EXECUTE e LOGIN sullo stesso ruolo e la ripetizione delle verifiche dei confini.
4. Per tornare alla sola M0 nel collaudo, ricreare il contenitore sintetico vuoto ed eseguire la suite M0. Una futura rimozione selettiva in un ambiente con dati richiederebbe piano di conservazione, inventario delle dipendenze, backup verificato e autorizzazione.

## Limiti e rischi residui

- Il collaudo ha usato PostgreSQL nativo con una proiezione sintetica di Auth. Restano da verificare su Supabase completo il ciclo reale GoTrue di creazione e cancellazione sessione, i grants su `auth.sessions` con i proprietari gestiti, Data API via HTTP, revoca effettiva, rotazione JWKS e comportamento dei gateway con JWT reali locali. L’ambiente disponibile non dispone di Docker o di uno stack Supabase locale avviato.
- La revoca per disattivazione del profilo è serializzata con i comandi M1. Il controllo sulla sessione Auth è al momento di ingresso nel comando. Il JWT è sempre sottoposto a verifica di firma, issuer, audience e scadenza.
- Il gateway è locale, usa JWKS statico e tratta la connessione tecnica come livello fidato. TLS, distribuzione delle credenziali tecniche, rotazione e gestione della disponibilità richiedono verifica prima di un deployment. Le istruzioni PowerShell sono riproducibili su Windows 11 e sono state preparate a partire dai comandi validati su Linux.
- Le FK dello storico impediscono l’eliminazione fisica di un attore ancora referenziato. Conservazione e gestione di questi riferimenti sono da definire prima di usare dati reali.
- Il numero di pratica usa una sequenza. I tentativi falliti o concorrenti possono lasciare intervalli tra codici. L’unicità è il requisito garantito.

## Proposta M2

Confermare profili documentali, classi per offerta, finestre, compatibilità e ruoli di verifica con gli uffici. Poi implementare in locale le versioni pubblicabili del catalogo e le evidenze di presentazione sulla revisione esatta. Collegare progressivamente i blocchi PRE e APP confermati. Il collaudo deve verificare che un cambio di revisione invalidi le evidenze dipendenti e che ruoli o configurazioni mancanti fermino la transizione. L’integrazione economica e l’attivazione effettiva richiedono le fasi previste.

Nessun intervento su staging o dev, nessun push o deployment e nessun uso di dati reali. M2 e successive restano da autorizzare.
