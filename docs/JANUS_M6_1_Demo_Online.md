# JANUS Digital Campus · M6.1 Demo online

Baseline `d31a7c595aaccdb9373098758a6db70080168808`. Branch `feat/janus-m6-demo-online`. La build dimostrativa si chiama `demo-online` e genera `dist-demo-online/`.

## Cosa si può provare

- Entrare da `/login` come Admin, Supervisore, Segreteria, Didattica, Amministrazione, Tutor o Studente. Il comando **Cambia ruolo** torna alla scelta dei profili senza cancellare le modifiche.
- Creare studenti sintetici come Admin o Segreteria. L’anagrafica propone un nome ed email fittizi e accetta recapiti di prova. Il salvataggio aggiorna l’archivio condiviso dai ruoli demo sullo stesso browser.
- In **Segreteria → Iscrizioni**, creare, salvare, convertire una richiesta sintetica o presentare una pratica. Le dieci sezioni, le checklist e lo storico derivano dal prototipo 3B.1. La scheda iniziale `demo-002` è pronta per provare la presentazione.
- Passare la scheda alla **Didattica** per la valutazione, all’**Admin** per la decisione, all’**Amministrazione** per la condizione economica e alla **Segreteria** per l’attivazione simulata. Il Supervisore consulta le pratiche. Le altre viste e i permessi dimostrativi seguono i moduli Campus esistenti.
- Tornare alla scelta dei ruoli e usare **Azzera i dati demo** per ripristinare i dati iniziali. Il reset cancella le chiavi di questa demo, comprese pratiche, anagrafica e preferenza tema. La selezione del ruolo è legata alla scheda. Gli archivi della demo precedente restano separati.

## Confronto funzionale

| Area | Demo precedente | M6.1 demo online e differenze dalla baseline M5/M6 reale |
|---|---|---|
| Accesso | Account sintetici con password dimostrativa | Sette profili selezionabili con identità locali. Audit resta nella demo precedente. Il login M6 con password e MFA resta nella build autenticata. |
| Anagrafica | Studenti, tutor, attività e operatori demo in memoria | Le modifiche registrate nel Campus persistono nel browser. I referenti nella scheda anagrafica di prova e la bozza dell’anteprima anagrafica restano temporanei come nella demo precedente. |
| Iscrizioni e orientamento | Dieci sezioni, archivio locale, conversione da coda sintetica | Riusa la compilazione, le decisioni, le regole e la conversione sintetica. La coda usa fixture. Il form pubblico resta visibile e blocca l’invio. La coda PostgreSQL e il catalogo configurabile M5 restano nella build autenticata. |
| Gestione economica | Checklist e semplici operazioni contabili sui dati demo | L’Amministrazione registra riscontri sintetici nella pratica. Il libro mastro M3, gli incassi a doppia verifica, le rate e gli sconti del motore M5 restano nella build autenticata. |
| Attivazione | Esito, checklist e riferimento di attivazione simulati | Stesso esito persistente nel browser con passaggi di ruolo separati. L’esito non scrive automaticamente nell’anagrafica. L’inserimento atomico di iscrizione e studente M4/M5 resta nella build autenticata. |
| Portali e sicurezza | Profili e filtri dimostrativi | I ruoli servono a mostrare le viste e il flusso operativo. I dati browser sono ispezionabili dall’utente. Le garanzie di sessione, revoca, concorrenza e RLS M6 rimangono nell’ambiente autenticato. |

## Isolamento

La build statica usa un provider di accesso locale con token nullo. La build Vite sostituisce il trasporto del form pubblico con una risposta locale e l’adapter M5 rifiuta le operazioni API in questa modalità. La politica Cloudflare imposta `connect-src 'none'` e `form-action 'none'`. Il progetto demo va pubblicato su un proprio host Pages e caricato con `_headers`. Le rotte interne si appoggiano al fallback SPA di Pages, attivo in assenza di un file `404.html` alla radice. Il branch demo è separato dal branch autenticato `feat/janus-m6-cloud-staging`.

## Collaudo locale

Su Windows eseguire da **Git Bash** nella cartella del repository. Node 24 è la versione usata nel collaudo.

```bash
git fetch origin
git switch --track origin/feat/janus-m6-demo-online
npm ci
bash deploy/campus-demo/build.sh
npm run preview -- --host 127.0.0.1 --port 4273 --strictPort --outDir dist-demo-online
```

Aprire [la selezione dei ruoli in locale](http://127.0.0.1:4273/login). Per i test automatici arrestare prima il server di anteprima e poi eseguire:

```bash
npx playwright install chromium
npx playwright test -c tests/demo-online/playwright.config.ts
```

## Pubblicazione Cloudflare dopo autorizzazione

1. Creare un progetto **Cloudflare Pages → Direct Upload** dedicato, ad esempio `janus-campus-demo` se il nome è disponibile. Usare il piano Free.
2. Ricostruire la demo dal commit approvato. Caricare solo `dist-demo-online/`, con `index.html`, `assets/` e `_headers` alla radice del caricamento. Lasciare che Pages gestisca le rotte interne con il fallback SPA. Lasciare vuote le variabili d’ambiente. Il progetto è statico e non richiede Pages Functions.
3. Collaudare sull’host assegnato `/login`, il ricaricamento di `/campus/iscrizioni`, il cambio ruolo, una pratica salvata, il reset e il blocco del form pubblico. Condividere solo il link demo confermato. Il link atteso, se il nome è disponibile, è `https://janus-campus-demo.pages.dev/login`.

Riferimenti. [Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Cloudflare Headers](https://developers.cloudflare.com/pages/configuration/headers/)

## Risultati del collaudo

- Build TypeScript/Vite riuscite per demo online, modalità predefinita e `campus-staging`.
- `npm test` superato. Quattro test del gateway M6, del proxy e del TLS superati localmente.
- Playwright Chromium Demo online, 5/5. Verificati i sette ruoli a 1440 e 390 px, il salvataggio di uno studente e di una bozza dopo ricaricamento, il reset isolato, il passaggio della stessa pratica fra quattro ruoli e il blocco di richieste operative. Nessuna richiesta a sistemi reali durante le prove.
- Playwright Iscrizioni della demo precedente, 15/15. Adapter M5, 3/3.
- Wrangler ha riconosciuto gli header locali. Il suo server di anteprima richiede l’accesso alle interfacce di rete, non disponibile in questo ambiente. Le route profonde sono state provate con il server di anteprima Vite.
- La pubblicazione remota non è stata avviata. Nessuna configurazione cloud o database remoto è stata modificata.
