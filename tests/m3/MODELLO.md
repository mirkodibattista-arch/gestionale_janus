# JANUS M3 · Modello economico e controlli

## Schema ER

```mermaid
erDiagram
  GOLD_M2 ||--o{ TARIFFE : definisce
  GOLD_M2 ||--o{ POLITICHE : definisce
  TARIFFE ||--o| TARIFFE_PUBBLICATE : pubblica
  TARIFFE_PUBBLICATE ||--o| TARIFFE_CESSATE : termina
  TARIFFE_PUBBLICATE ||--o{ CONDIZIONI : congela
  POLITICHE o|--o{ CONDIZIONI : vincola
  PROPOSTE_M2 ||--o{ INCARICHI : assegna
  PROPOSTE_M2 ||--o{ CONDIZIONI : collega
  CONDIZIONI ||--o| SCONTI_AUTORIZZATI : autorizza
  CONDIZIONI ||--o| CONFERME : conferma
  CONDIZIONI ||--|{ RATE : pianifica
```

```mermaid
erDiagram
  CONFERME ||--o{ MOVIMENTI : riceve
  CONFERME ||--o{ EVIDENZE : documenta
  MOVIMENTI ||--o{ ALLOCAZIONI : imputa
  MOVIMENTI o|--o{ MOVIMENTI : rettifica
  MOVIMENTI ||--o| VERIFICHE : verifica
  RATE ||--o{ ALLOCAZIONI : riceve
  RATE ||--o{ SOLLECITI : segnala
  AUTH_USERS ||--o{ AUDIT : compie
```

## Dizionario dei dati

| Tabella in `janus_economia` | Chiavi e contenuto |
|---|---|
| `tariffe` | UUID, coppia Gold/versione univoca, FK Gold M2, euro, centesimi, periodo e riferimento sintetico. |
| `tariffe_pubblicate` | Una pubblicazione per versione, attore e istante. La coppia Gold/valuta consente un solo prezzo applicabile per giorno. |
| `tariffe_cessate` | Un evento per versione pubblicata. Esclude la tariffa a partire da una data futura. |
| `politiche` | UUID, Gold/versione, finestra finita, requisito contrattuale e scelta tra soglia, assenza di anticipo e dilazione. Soglia positiva obbligatoria solo in modalità `soglia`. |
| `incarichi` | Sequenza di assegnazione/revoca per operatore e proposta M2, con attore Admin. |
| `condizioni` | UUID, pratica/revisione/versione, tariffa e politica congelate, base, sconto, netto, modalità, mezzo, riferimento versione contratto, attore e data. |
| `sconti_autorizzati` | FK alla versione della condizione, autorizzante, riferimento e data. Motivazione e proposta sono nella condizione. |
| `conferme` | Una conferma per pratica/revisione e solo sulla versione applicabile, attore e data. Obbligatoria per il registro successivo. |
| `rate` | Condizione e numero univoco, centesimi esigibili e scadenza. Il totale deve coincidere con il concordato. |
| `movimenti` | UUID, condizione confermata, segno determinato dal tipo, centesimi, mezzo, identificatore sintetico univoco, motivo di correzione, movimento origine, attore e data. |
| `allocazioni` | FK composte a movimento e rata della stessa condizione. Importo positivo per ciascuna rata. |
| `verifiche` | Un esito per movimento, verificatore distinto da chi ha registrato, riferimento della fonte e data. |
| `evidenze` | Sequenza per condizione e tipo, versione del testo, stato, fonte, riscontro firmatari, scadenza eventuale, attore e data. |
| `solleciti` | Sequenza per rata, stato amministrativo, motivo, operatore e data. |
| `audit` | Sequenza, attore, operazione, istante, oggetto e riferimenti a pratica e revisione quando pertinenti. |

Gli importi sono centesimi interi in EUR. L’aliquota è in punti base, ad esempio 2500 significa 25%. L’arrotondamento al centesimo è eseguito con `numeric` e `round` di PostgreSQL. La decisione sull’arrotondamento operativo resta aperta. L’importo a debito è la somma delle rate meno il netto verificato. Un incasso o una rettifica in attesa riserva capienza. Uno storno in attesa riserva soltanto la propria quota stornabile e riduce l’incassato dopo verifica. Un incasso respinto libera la prenotazione. Una rettifica positiva si collega a uno storno verificato e può riallocarne l’importo alle rate corrette entro la capienza del piano.

## Matrice dei permessi

| Capacità | Admin | Amministrazione | Segreteria | Altri ruoli |
|---|---|---|---|---|
| Configurare listini, decorrenza e politiche | Sì | Negata | Negata | Negata |
| Autorizzare sconto proposto | Sì, versione esatta non confermata | Negata | Negata | Negata |
| Assegnare/revocare incarico | Sì, revisione esatta | Negata | Negata | Negata |
| Consultare condizioni, movimenti, evidenze e scadenze | Supervisione | Solo con incarico sulla revisione | Solo esito ATT, stato e indicatore di ritardo sulla pratica assegnata | Negata |
| Preparare e confermare condizioni | Negata | Revisione corrente assegnata. Conferma solo dopo approvazione M2. | Negata | Negata |
| Registrare incasso o correzione | Negata | Condizione confermata della revisione assegnata | Negata | Negata |
| Verificare incasso, storno o rettifica | Negata | Secondo operatore incaricato, distinto da chi ha registrato | Negata | Negata |
| Registrare evidenza di contratto/dilazione e stato sollecito | Negata | Revisione corrente assegnata | Negata | Negata |
| Consultare audit economico | Sì | Negata | Negata | Negata |

Gli operatori revocati perdono l’accesso alla propria assegnazione, inclusa la lettura di revisioni superate. Il gateway può eseguire un solo comando M3 con JWT locale e flag abilitato. I ruoli Data API non ricevono accesso allo schema né esecuzione della funzione. Il runtime SQL è senza login, usa search path vuoto e dispone soltanto di SELECT e INSERT sulle tabelle economiche. Le policy di lock su M1 e profili consentono il lock ed escludono le modifiche. I trigger proteggono update, delete e truncate dello storico.

## Matrice ATT

| Regola | Stato M3 | Condizione |
|---|---|---|
| ATT-01 | Contratto M2 | Decisione corrente ed evidenze essenziali |
| ATT-02 | Contratto M2 | Identità forte e riconciliazione |
| ATT-03 | Implementata e collaudata con fixture | Contratto applicabile e versione esatta, firmatari verificati, evento valido. Non applicabile solo con politica esplicita. |
| ATT-04 | Implementata e collaudata con fixture | Netto di incassi e rettifiche verificati, allocati e al netto degli storni. Confronto con soglia. Non applicabile per assenza esplicita di anticipo o dilazione vigente. |
| ATT-05 | Implementata e collaudata con fixture | Accordo applicabile, firmatari, scadenza, fonte e revoca. Nessuna deroga eccezionale abilitata. |
| ATT-06 | Contratto M2 | Classi, sovrapposizioni e compatibilità tra iscrizioni |
| ATT-07 | Contratto M2 | Coerenza e idempotenza dell’attivazione |
| ATT-08 | Contratto M2 | Prerequisito didattico specifico |

Il riscontro usa `versione`, `esito` e `bloccante` per ogni regola. `non_configurata`, `da_completare` e `bloccante` fermano il requisito. `superata` e `non_applicabile` sono esiti favorevoli. Il flag dei ritardi amministrativi è separato dal calcolo ATT.
