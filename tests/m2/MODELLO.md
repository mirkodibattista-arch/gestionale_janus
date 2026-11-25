# JANUS M2 · Modello, permessi e regole

## Schema ER

```mermaid
erDiagram
    INDIRIZZI ||--o{ ARTICOLAZIONI : contiene
    INDIRIZZI ||--o{ OFFERTE : definisce
    ARTICOLAZIONI o|--o{ OFFERTE : specializza
    GOLD ||--o{ OFFERTE : modalita
    ANNUALITA o|--o{ OFFERTE : calendario
    PROFILI o|--o{ OFFERTE : requisiti
    PROFILI ||--o{ REQUISITI : include
    OFFERTE ||--o{ CLASSI_OFFERTA : ammette
    CLASSI ||--o{ CLASSI_OFFERTA : definisce
    CLASSI_OFFERTA ||--o{ COPPIE_CLASSI : vincola
    CLASSI_OFFERTA ||--o{ TERNE_CLASSI : vincola
    OFFERTE ||--o{ COMPATIBILITA : collega
    OFFERTE ||--o| AUTORIZZAZIONI : autorizza
    AUTORIZZAZIONI ||--o| PUBBLICAZIONI : abilita
    PUBBLICAZIONI ||--o| RITIRI : chiude
    PUBBLICAZIONI ||--o{ COPERTURE : congela
    COMPATIBILITA ||--o{ COPERTURE : attesta
```

```mermaid
erDiagram
    DOMANDE_M1 ||--o{ REVISIONI_M1 : contiene
    REVISIONI_M1 ||--o| PROPOSTE : associa
    OFFERTE ||--o{ PROPOSTE : fissa
    PROPOSTE ||--o| FLUSSO : puntatore
    PROPOSTE ||--o{ EVIDENZE : riceve
    REQUISITI o|--o{ EVIDENZE : verifica
    PROPOSTE ||--o{ VALUTAZIONI : valuta
    VALUTAZIONI ||--o| DECISIONI : giustifica
    AUTH_USERS ||--o{ AUDIT : compie
```

Le due FK di `compatibilita` puntano a versioni di offerta distinte e ordinate. `flusso` ha una riga per domanda. `decisioni` ammette una sola decisione terminale per domanda con FK composta alla valutazione, coerente con domanda e revisione. Attori, responsabili e incaricati sono riferimenti a `auth.users`. Lo storico delle variazioni di flusso è nell'audit.

## Dizionario dei dati

| Tabella in `janus_catalogo` | Chiavi e campi | Significato e vincoli |
|---|---|---|
| `indirizzi` | `codice, versione`, `nome` | Inventario stabile dei 13 indirizzi. Codici CF del foglio Catalogo. |
| `articolazioni` | `codice, versione`, `indirizzo, versione_indirizzo`, `nome, tipo` | RIM è AFM, SIA è candidata. Una variante sintetica ha una propria versione e punta alla versione dell'indirizzo. |
| `gold` | `codice, versione, nome` | Tre modalità. I codici interni conservano quelli esistenti nel prototipo. |
| `classi` | `anno` | Vocabolario da 1 a 5. La disponibilità è congelata nelle versioni dell'offerta. |
| `annualita` | UUID, `codice, versione, servizio, iscrizioni, durante_servizio, riferimento` | Calendario versionato. Il comando riceve estremi inclusivi, PostgreSQL normalizza a intervalli semichiusi. |
| `profili` | UUID, `codice, versione, dichiarazione, didattica, documenti, rappresentanza` | Applicabilità esplicita. La configurazione assente rimane bloccante. |
| `requisiti` | `profilo_id, codice`, `tipo, fase, condizione, obbligatorio, versione_testo` | Documento o dichiarazione. Condizioni per tutti, maggiorenne, minore o firma del rappresentante. |
| `offerte` | UUID, `codice, versione`, FK a indirizzo, articolazione, Gold, annualità e profilo, finestre, `massimo` e riferimenti | Un UUID individua una versione immutabile. Massimo 1–3, set di classi esplicito. I riferimenti Didattica, Amministrazione e compatibilità sono sintetici. |
| `classi_offerta`, `coppie_classi`, `terne_classi` | `offerta_id` e classi ordinate | Disponibilità e decisioni per gruppi. Le coppie e le terne richiedono configurazione esplicita. |
| `compatibilita` | UUID, `a,b,versione,periodo,esito,riferimento,responsabile,condizioni` | Una coppia canonica tra offerte sovrapposte. L'ultima versione è quella considerata per una nuova pubblicazione. Una condizione è riscontrata come contratto futuro, non come ammissione automatica. |
| `autorizzazioni`, `pubblicazioni`, `ritiri` | `offerta_id`, attore, data e riferimento ove previsto | Sequenza di eventi indipendenti. Il ritiro conserva lo storico. |
| `coperture` | `offerta_id, compatibilita_id` | Versioni esatte di compatibilità considerate per la pubblicazione sintetica. |
| `proposte` | `domanda_id,revisione`, `offerta_id,profilo_id,classi,firma,rappresentante`, attore e data | Scelta immutabile. Il rappresentante è un identificativo sintetico relativo alla pratica. |
| `flusso` | `domanda_id`, `revisione,stato,didattica_id,presentata_il` | Puntatore al workflow M2, protetto dal lock della domanda M1. In assenza della riga, lo stato M2 è bozza. |
| `evidenze` | ID, revisione e profilo esatti, requisito, tipo, esito, fonte, responsabile, validità, dettagli | Inserimenti successivi per conferma, diniego o revoca. Vince l'ultimo evento sulla stessa chiave. La nuova revisione richiede nuove evidenze. |
| `valutazioni` | ID, revisione, `fase,regole,attore,data` | Esiti e versioni delle regole per i tentativi autorizzati, incluse le transizioni bloccate. |
| `decisioni` | `domanda_id,revisione,valutazione_id,esito,motivo,attore,data` | Decisione terminale. Motivo sintetico obbligatorio al rifiuto. |
| `audit` | ID, `attore,operazione,oggetto,revisione,chiave,data` | Metadati delle operazioni. `chiave` è un codice di catalogo, riferimento sintetico o identificativo tecnico. |

## Matrice dei permessi

| Capacità | Admin | Segreteria | Didattica | Supervisore, Amministrazione, Tutor, Studente, Audit |
|---|---|---|---|---|
| Consultare M1 e stato M2 | Dettagli e storico per Admin | Dettagli assegnati e coda M1 a soli metadati | Solo invio del riscontro sintetico sulla revisione assegnata | Accesso negato |
| Compilare o convertire | Capacità M1 disabilitata | Sì, con assegnazione e scope M1 | Disabilitata | Disabilitata |
| Modificare e congelare | Capacità M1 disabilitata | Sì, pratica assegnata in bozza o integrazione | Disabilitata | Disabilitata |
| Assegnare o collegare | Assegnazione e collegamento M1 sugli stati modificabili. Assegna Didattica a una revisione sintetica in verifica. | Disabilitata | Disabilitata | Disabilitata |
| Presentare, verificare e chiedere integrazione | Capacità operativa disabilitata | Pratica assegnata, revisione corrente e stato ammesso. Riscontro Segreteria, identità, documenti e rappresentanza. | Solo APP-03 sulla revisione assegnata, fixture sintetiche | Disabilitata |
| Approvare o rifiutare | Solo caso sintetico completo e con tutte le APP soddisfatte | Disabilitata | Disabilitata | Deleghe disabilitate |
| Configurare | Annualità, profilo, varianti, offerta, classi, compatibilità, autorizzazione, pubblicazione e ritiro sintetici | Disabilitata | Disabilitata | Disabilitata |
| Consultare audit M2 | Pagina di 50 eventi relativi alla pratica | Disabilitata | Disabilitata | Disabilitata |

Proposta da approvare per l’assetto definitivo. Admin conserva controllo amministrativo, visibilità, assegnazione, configurazione e decisione finale. Per estenderne la supplenza operativa a compilazione, modifica e verifiche di Segreteria, prevedere capacità esplicite e audit sulla singola pratica. Didattica conserva il proprio riscontro di competenza. Le deleghe a Supervisore e agli altri ruoli richiedono ambito, durata e revoca. Nessuna capacità evita le regole inderogabili.

## Matrice delle regole v1

`superata` e `non_applicabile` consentono la transizione. `da_completare`, `bloccante` e `non_configurata` la fermano. Ogni esito include `versione`, `esito` e booleano `bloccante`. Il dato aziendale mancante non viene interpretato come esito favorevole.

| Regola | Controllo server | Stato del collaudo e applicabilità |
|---|---|---|
| PRE-01 | Dati minimi e residenza, nascita valida alla data server | Implementata. Test delle presentazioni valide e dei dati minimi mancanti nella conversione. |
| PRE-02 | Recapito riferito alla revisione, il minore può usare il recapito del rappresentante | Implementata, verifica sintetica adulto e minore. |
| PRE-03 | Pubblicazione, finestra/annualità, classi, capacità massima, compatibilità e ritiro | Implementata, verificata con positivi e blocchi. Finestre e combinazioni aziendali aperte. |
| PRE-04 | Requisiti PRE applicabili, testo versione esatta, informativa e firmatario | Implementata, verificata sui due firmatari e dopo nuova revisione. Testi aziendali aperti. |
| PRE-05 | Fonte eleggibile, scope M1 e univocità. Manuale non applicabile. | Implementata, verificata sui due tipi di origine. |
| PRE-06 | Segreteria assegnata, bozza attesa e profilo pubblicato univoco | Implementata, verificata con ruolo, scope, revisione obsoleta e retry. |
| APP-01 | Admin, stato e revisione correnti, predisposizione sintetica | Implementata, verificata con concorrenza e decisione terminale. |
| APP-02 | Verifica Segreteria esatta e vigente | Implementata e verificata con fixture. |
| APP-03 | Riscontro Didattica con carriera, fonte, offerta, classi e prerequisiti | Implementata, verificata con incarico e rigetto fuori perimetro. Quadri e prerequisiti aziendali aperti. |
| APP-04 | Identità sintetica verificata, conflitti assenti | Implementata e verificata con fixture. La procedura aziendale di riconciliazione resta da confermare. |
| APP-05 | Rappresentanza per minore o firmatario rappresentante, identità, titolo, potere, validità e revoca | Implementata, verificata con adulto, minore e revoca. |
| APP-06 | Documenti essenziali finalizzati, condizionati, testo e dichiarazioni con evidenze correnti | Implementata, verificata con requisito condizionale, revoca e nuova revisione. Documenti effettivi da confermare. |
| ATT-01 | Decisione corrente ed evidenze essenziali | Solo contratto |
| ATT-02 | Riconciliazione e identità forte | Solo contratto |
| ATT-03 | Contratto e firme | Solo contratto |
| ATT-04 | Pagamento esigibile | Solo contratto |
| ATT-05 | Dilazione, scadenza e autorizzazione | Solo contratto |
| ATT-06 | Sovrapposizione tra iscrizioni e compatibilità esplicita | Solo contratto. M2 valida catalogo e classi richieste. |
| ATT-07 | Coerenza della decisione e idempotenza | Solo contratto |
| ATT-08 | Prerequisito didattico specifico | Solo contratto |
