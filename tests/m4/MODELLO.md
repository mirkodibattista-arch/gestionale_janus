# JANUS M4 · Transazione, dati e controlli

## Schema ER

```mermaid
erDiagram
  REVISIONI_M1 ||--|| PROPOSTE_M2 : fissa
  PROPOSTE_M2 ||--o| DECISIONI_M2 : valuta
  PROPOSTE_M2 ||--o{ RICONCILIAZIONI : verifica
  PROPOSTE_M2 ||--o{ RISCONTRI_DIDATTICI : riceve
  OFFERTE_M2 ||--o{ PREREQUISITI : configura
  PREREQUISITI ||--o{ RISCONTRI_DIDATTICI : applica
  DECISIONI_M2 ||--o| REVOCHE : revoca
  DECISIONI_M2 ||--o| ISCRIZIONI : autorizza
  RICONCILIAZIONI ||--o| ISCRIZIONI : attesta
  CONFERME_M3 ||--o| ISCRIZIONI : determina
```

```mermaid
erDiagram
  STUDENTI_M0 ||--o| DATI_PERSONALI_M0 : ha
  STUDENTI_M0 ||--o{ STUDENTI_REFERENTI_M0 : collega
  REFERENTI_M0 ||--o{ STUDENTI_REFERENTI_M0 : collega
  STUDENTI_M0 ||--o{ ISCRIZIONI : frequenta
  OFFERTE_M2 ||--o{ ISCRIZIONI : versiona
  ISCRIZIONI ||--|{ CLASSI : individua
  ISCRIZIONI ||--|{ ESITI : associa
  PROPOSTE_M2 ||--o{ AUDIT : registra
```

## Dizionario dei dati

| Tabella in `janus_attivazione` | Contenuto e chiavi |
|---|---|
| `riconciliazioni` | Evento append-only per domanda/revisione. ID della prova identità M2, identificativo sintetico riconducibile al canone M0, esito, studente atteso per collegamento, prova e dati sintetici del referente se richiesti, fonte, operatore, timestamp. Vale l’ultimo riscontro corrente. |
| `revoche` | Un evento per decisione domanda/revisione. FK composta con l’ID della valutazione, motivo, Admin e data. Riapre la pratica in integrazione prima dell’attivazione. |
| `prerequisiti` | Sequenza per versione di offerta. Scelta esplicita tra richiesto e non richiesto, fonte e Admin. Una nuova configurazione rende inapplicabili le prove sulla precedente. |
| `riscontri_didattici` | Versione esatta di proposta, offerta e configurazione. Esito, responsabile Didattica, fonte, istante e scadenza. Le classi sono quelle della proposta immutabile. |
| `iscrizioni` | UUID, riferimento deterministico `ATT-<domanda>`, domanda univoca, studente M0, decisione e revisione esatte, versione offerta e condizione economica, riconciliazione, eventuale referente M0, periodo di servizio, stato `attiva`, istante, responsabile e fotografia. Le FK composte vincolano le fonti alla stessa revisione. |
| `classi` | Iscrizione e classe univoche, FK composta alla classe effettivamente disponibile nell’offerta. |
| `esiti` | Chiave idempotente UUID, iscrizione, operatore e data. Può associare più chiavi alla stessa iscrizione per due comandi equivalenti. |
| `audit` | ID crescente, operazione, attore, istante, offerta, domanda e revisione se pertinenti. Dati limitati a identificativi o riferimenti sintetici. |

La fotografia registra versioni di indirizzo e articolazione, modalità Gold, annualità e profilo, classi, tutti gli esiti ATT, gli ID delle prove M2 correnti al momento del commit, l’eventuale riscontro Didattica, la politica e la tariffa M3, il netto verificato e gli ID delle evidenze e dei movimenti verificati. Il ledger M3 può ricevere pagamenti e correzioni successivi con i controlli ordinari. La fotografia dell’attivazione resta invariata.

L’anagrafica usa `public.studenti`, `public.studenti_dati_personali`, `public.referenti` e `public.studenti_referenti`. La chiave forte e le chiavi univoche M0 proteggono l’identità. Nel collaudo la chiave sintetica ha forma `SINT-<12 alfanumerici>`, memorizzata nel campo del codice fiscale M0 senza trattino. Il nome, il cognome e la data servono a rilevare incompatibilità o candidati ambigui, anche senza identificativo. Per un nuovo studente vengono registrati nome, cognome, data di nascita, comune e provincia autorizzati. Il collegamento di un esistente richiede codice forte identico e UUID atteso, con dati anagrafici essenziali coerenti. M4 aggiunge il legame di rappresentanza dove serve e conserva le righe già verificate. Lo stato dell’iscrizione è distinto dallo stato dello studente.

## Transazione e concorrenza

1. Il gateway verifica il JWT locale e invoca una sola funzione SQL. PostgreSQL ricontrolla e blocca in condivisione sessione e profilo e blocca la domanda M1. Il comando di attivazione è riservato alla Segreteria assegnata.
2. La chiave idempotente è bloccata con un advisory lock transazionale. In un replay già confermato, la funzione controlla attore, perimetro della pratica, revisione, decisione e stato, poi restituisce la risposta storica. Una chiave confermata usata con altri parametri produce conflitto. Un blocco di regola non riserva la chiave e permette di riprovare dopo la correzione.
3. Per una nuova attivazione il lock condiviso sul catalogo coordina le letture con pubblicazioni, ritiri, compatibilità e prerequisiti. La ricerca anagrafica è serializzata prima sulla combinazione debole, poi sull’identificativo forte e, se necessario, sul nome e sul codice forte del referente. Gli hash dei lock possono causare contesa prudenziale. I vincoli univoci agiscono da ultima barriera.
4. La decisione e la revisione corrente, le prove documentali, i requisiti attuali e il ledger M3 vengono riletti sotto lock. Le scritture M1–M3 sulla pratica usano lo stesso lock della domanda. Incasso e storno contano in base all’ordine effettivo del commit. I conflitti di revisione e le revoche non autorizzano scritture.
5. Solo dopo le verifiche vengono inseriti anagrafica e legami necessari, iscrizione e classi. Lo stato del flusso M2 passa ad `attivata`, poi vengono inseriti audit ed esito idempotente. Un errore annulla tutto. La risposta HTTP viene prodotta dopo il completamento del comando PostgreSQL in autocommit.

Una revoca Admin prima dell’attivazione conserva la decisione originaria, porta il flusso in integrazione e consente una nuova revisione. Il vincolo delle decisioni M2 è esteso a domanda/revisione. Le operazioni contabili M3 sulla revisione attivata restano disponibili e la conferma della condizione mantiene il suo requisito di approvazione.

## Matrice dei ruoli

| Capacità | Segreteria | Admin | Didattica | Amministrazione | Altri |
|---|---|---|---|---|---|
| Stato/decisione M4 | Pratica assegnata | Supervisione | Negata | Negata | Negata |
| Attivazione M4 | Solo pratica assegnata e tutte le ATT soddisfatte | Negata | Negata | Negata | Negata |
| Riconciliazione esplicita, revoca approvazione o prova prima dell’attivazione | Negata | Sì, con fonte e revisione esatte | Negata | Negata | Negata |
| Configurare il prerequisito sintetico dell’offerta | Negata | Sì | Negata | Negata | Negata |
| Registrare riscontro didattico ATT-08 | Negata | Negata | Solo assegnato M2, sulla revisione approvata esatta | Negata | Negata |
| Consultare audit M4 | Negata | Sì | Negata | Negata | Negata |
| Operare sul ledger M3 | Riscontro minimo preesistente | Supervisione M3 | Negata | Capacità preesistenti M3 su incarico | Negata |

Lo schema dedicato ha RLS forzata e storico append-only. L’unico grant del gateway è il comando di ingresso. Il ruolo SQL è senza login, senza bypass RLS e con search path vuoto. Su M0 riceve scrittura per le sole colonne necessarie alla creazione e al legame, senza modifica o cancellazione. I ruoli della Data API non ricevono accesso M4.

## Matrice PRE, APP e ATT

| Regola | Controllo server |
|---|---|
| PRE-01 | Dati minimi, residenza e nascita coerente alla presentazione. |
| PRE-02 | Recapito verificato dello studente o, ove ammesso, del rappresentante. |
| PRE-03 | Offerta selezionabile, annualità, finestra, classi e compatibilità. |
| PRE-04 | Informativa, testo, firmatario e prove configurate. |
| PRE-05 | Fonte Orientamento eleggibile e univoca, oppure origine manuale. |
| PRE-06 | Segreteria assegnata, bozza attesa e profilo pubblicato. |
| APP-01 | Decisione nel perimetro, in verifica e sulla revisione attesa. ATT-01 rilegge decisione, stato e revoca. |
| APP-02 | Riscontro Segreteria esatto e valido, riletto da ATT-01. |
| APP-03 | Riscontro Didattica quando richiesto per l’approvazione, riletto da ATT-01. ATT-08 usa anche la prova specifica per l’attivazione. |
| APP-04 | Identità risolta e senza conflitti per l’approvazione. ATT-02 rilegge la prova e riconcilia con M0. |
| APP-05 | Rappresentanza, titolo, potere, validità e revoca, rivalutati in ATT-01. |
| APP-06 | Documenti, dichiarazioni e prove in versione, rivalutati in ATT-01. |
| ATT-01 | Approvazione corrente, valida, sulla revisione attesa. Prove APP ancora applicabili e fascia d’età ricalcolata. Il passaggio alla maggiore età richiede una nuova verifica autorizzata prima di attivare. |
| ATT-02 | Identificativo forte sintetico verificato, riconciliazione esplicita e controllo degli eventuali conflitti. |
| ATT-03 | Contratto M3 e firmatari coerenti con la condizione confermata. |
| ATT-04 | Netto M3 verificato, allocato e al netto di storni, confrontato con la politica. |
| ATT-05 | Accordo M3 esplicito, applicabile, vigente e non revocato. |
| ATT-06 | Configurazione disponibile, matrice esplicita sull’intera sovrapposizione, assenza di classi duplicate e massimo di tre classi concomitanti. |
| ATT-07 | Coerenza della pratica con revisione, decisione e offerta, chiave idempotente protetta e una sola iscrizione per domanda. |
| ATT-08 | Configurazione esplicita e, se richiesta, prova Didattica corrente e legata a offerta, classi e revisione. |

PRE e APP conservano scopi e versioni M2. Tutte le ATT sono implementate lato server e coperte da casi positivi e di blocco. Gli esiti `non_configurata`, `da_completare` e `bloccante` fermano l’attivazione. Sono favorevoli `superata` e `non_applicabile`. La mancanza di una politica economica, di prerequisiti o di una compatibilità applicabile non va interpretata come permesso.
