# JANUS M5 · Architettura, contratti e autorizzazioni

## Due percorsi UI

| Modalità | Autenticazione | Dati | Entrata |
|---|---|---|---|
| Demo | Servizio demo preesistente | `enrollmentDemoStore`, fixture e archiviazione del browser | `VITE_AUTH_MODE=demo`, dashboard e dieci sezioni 3B.1 |
| Backend locale | Gateway Node con account sintetici, JWT ES256 e sessioni PostgreSQL | Adapter TypeScript, server M1–M5, una sola anagrafica M0 | `VITE_AUTH_MODE=local`, frontend su 127.0.0.1:5174 |

```mermaid
flowchart TD
  mode["Modalità esplicita"]
  mode --> demo["Adapter demo"]
  mode --> local["Adapter TypeScript persistente"]
  demo --> fixture["Fixture e archivio demo"]
  local --> proxy["Proxy Vite su loopback"]
  proxy --> gateway["Gateway JWT con sessione SQL"]
  gateway --> commands["Comandi M1–M4"]
  gateway --> views["Proiezioni M5 per ruolo e pratica"]
  commands --> db["PostgreSQL M0–M5"]
  views --> db
```

Il browser invia richieste JSON same-origin e riceve un cookie HttpOnly, SameSite Strict con durata di due ore. Il gateway verifica origine e host per le operazioni browser. Le password sintetiche sono casuali, con hash scrypt e limite di tentativi per account. I file di runtime restano fuori dal frontend e Vite esclude i nomi riservati. Il gateway rilegge ruolo attivo e sessione da PostgreSQL. Le operazioni M1–M4 conservano tutti i controlli di scope, revoca, revisione e integrità. Il logout cancella la sessione SQL. Il cookie locale è usato su HTTP esclusivamente su loopback.

Il modulo persistente è caricato solo nella modalità locale. La selezione esplicita del modo separa i provider e non monta l’archivio del campus demo. I dati di pratica e le revisioni persistenti sono tenuti in memoria React durante la consultazione. La preferenza grafica può continuare a usare il browser. Non è prevista persistenza dei dati di pratica nel browser.

La Home e il contratto pubblico precedente restano disponibili nella modalità demo. In M5 la navigazione e il form restano visibili, mentre l’invio pubblico è sospeso con un messaggio esplicito per mantenere il collaudo isolato. La coda interna legge solo richieste sintetiche nel perimetro e usa la conversione M1, idempotente per richiesta. Le Edge Functions e le migrazioni hosted restano invariate.

## Contratti HTTP

Tutti i comandi usano POST JSON. La risposta valida contiene `dato`. Gli errori hanno `errore` e status HTTP. I tipi per input e output sono in `src/modules/campus-local/api.ts`. Le operazioni di presentazione, decisione e attivazione possono rispondere `esito: bloccata` con le regole prodotte dal motore SQL.

| Namespace | Operazioni | Invarianti |
|---|---|---|
| `campus-locale` | `accedi`, `profilo`, `esci` | Credenziali locali generate, sessione server, ruolo attivo |
| `campus-locale` | `elenco`, `scheda`, `orientamento`, `catalogo`, `operatori`, `studenti` | Proiezioni autorizzate. Elenco 25 righe per pagina con ricerca, filtri e contatori. Nessun accesso diretto alle tabelle dal gateway. |
| `pratiche` | `crea`, `converti`, `salva`, `assegna`, `congela`, `revisione` | Versione attesa, revisione immutabile, scope M1 |
| `iscrizioni-m2` | `proponi`, `evidenza`, `presenta`, `avviaverifica`, `integra`, `assegnadidattica`, `approva`, `respingi` | Controlli PRE/APP M2, selezione su offerta pubblicata e attiva, rifiuto motivato secondo M2 |
| `iscrizioni-m3` | `incarica`, `prepara`, `autorizzasconto`, `conferma`, `incasso`, `verifica`, `evidenza` | Incarico esatto, tariffa Gold, autorizzazione Admin dello sconto, seconda identità per incasso |
| `iscrizioni-m4` | `riconcilia`, `revoca`, `riscontrodidattico`, `valida`, `attiva` | L’anteprima usa lo stesso percorso ATT e si ferma prima delle scritture. L’attivazione rilegge i dati correnti e restituisce l’esito dopo il commit. |

La checklist PRE e APP è quella dell’ultima valutazione persistita per fase e revisione. La checklist ATT è quella dell’anteprima o dell’attivazione confermata. L’anteprima non garantisce una futura attivazione. Ogni concorrenza viene decisa al commit SQL. La chiave di attivazione è derivata deterministicamente da pratica, revisione e decisione, così il browser la ricostruisce dopo timeout o reload. Il client non dichiara attivata la pratica quando non riceve conferma. Il comando Rileggi dal server recupera lo stato persistito.

La nuova API Studenti restituisce l’anagrafica centrale M0 per gli studenti con iscrizioni M4 nello scope. Restituisce nome, cognome sintetici, codice e iscrizioni per Admin o Segreteria assegnata. Il filtro di ricerca viene eseguito nel server. Le colonne anagrafiche personali ulteriori e gli account studente restano esclusi.

## Matrice dei ruoli locali

| Operazione | Segreteria | Admin | Didattica | Amministrazione | Secondo operatore economico |
|---|---|---|---|---|---|
| Consultare pratiche | Proprie; coda senza dati identificativi se da assegnare | Sì | Solo incarico corrente | Solo incarico corrente | Solo incarico corrente |
| Coda Orientamento e conversione | Minimo necessario, può convertire | Consultazione | — | — | — |
| Bozza, revisione, presentazione e prove | Pratica assegnata | Consultazione | Prove Didattica con incarico | — | — |
| Assegnazioni, approvazione, rifiuto, riconciliazione | — | Sì | — | — | — |
| Condizioni economiche e contratto | Solo esiti | Supervisione; autorizza sconto | — | Con incarico | Con incarico |
| Incasso | — | — | — | Registra | Verifica solo un movimento altrui |
| Anteprima ATT, attivazione e replay | Pratica assegnata | Consulta esito e storico | — | — | — |
| Anagrafica persistente M4 | Studente delle pratiche assegnate | Sì | — | — | — |

## Adattamenti rispetto a 3B.1

La modalità persistente mantiene layout JANUS, navigazione desktop e mobile, dashboard aziendale, sezioni, contatori, filtri, ordinamento e storico. Sostituisce i campi per i quali esiste un contratto persistente e presenta gli altri come informazioni di percorso o registrazione di evidenze. Il catalogo mostra soltanto offerte sintetiche selezionabili, senza SIA. Non sono sviluppati upload, allegati, firme elettroniche, esami, pagamenti reali o altri moduli. La rateizzazione UI di collaudo copre uno o due importi e l’incasso viene imputato a una rata alla volta. Il motore M3 mantiene il supporto più ampio. La riconciliazione M4 si registra dopo l’approvazione M2 perché l’API autorizza la riconciliazione sulla revisione approvata; la verifica dell’identità M2 avviene prima dell’approvazione. Le verifiche Didattica e Amministrazione usano identità distinte dalle dashboard di Segreteria e Admin.

## Rollback e futuro collaudo staging

Per tornare alla demo, arresta il frontend locale e avvia il worktree 3B.1 con modalità demo esplicita. Per arrestare l’accesso M5, ferma il gateway o rimuovi la configurazione di autenticazione locale e riavvia. Il database sintetico rimane integro. Le migrazioni M0–M4 non vengono riscritte. Per ripristinare da zero ripeti il bootstrap su un nuovo database dedicato.

Un futuro collaudo staging richiede nuova autorizzazione dopo la prova personale su Windows. Prima occorrono confronto con schema e ruoli reali, piano esplicito delle migrazioni, uso di Supabase Auth reale con HTTPS e criteri di sessione concordati, verifica degli accessi negativi PostgREST e Storage, prova di rollback e isolamento dai dati reali. Il gateway sintetico M5 non costituisce una prova di quei servizi. [Supabase · Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
