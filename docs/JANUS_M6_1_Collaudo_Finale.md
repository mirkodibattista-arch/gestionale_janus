# JANUS Digital Campus · M6.1 Collaudo finale della demo online

| Voce | Valore |
|---|---|
| Branch | `feat/janus-m6-demo-online` (solo locale, nessun push) |
| Commit collaudato | `2d7035a80d2bce1430d13e565700e182ea75efa0` |
| Commit correttivo locale | `f5c1a8d` · *M6.1 collaudo: fix demo online e test E2E dei flussi* |
| Data | 26 novembre 2026 |
| Build | `bash deploy/campus-demo/build.sh` → `dist-demo-online/` (460 KB) |
| Server di prova | `vite preview` su `http://127.0.0.1:4273` |
| Browser | Chromium (Playwright 1.65), 1440×1000 e 390×844 |
| Ambiente | Container Linux isolato, Node 22. Il collaudo non ha usato l’istanza aperta sul PC Windows, ma la stessa build ricostruita dal commit indicato. |

## Giudizio finale

**GO alla pubblicazione** su un progetto Cloudflare Pages dedicato, a tre condizioni:

1. Pubblicare dal commit correttivo `f5c1a8d` o successivo, non da `2d7035a`.
2. Ripetere sull’host `*.pages.dev` lo smoke test della sezione *Verifica dopo la pubblicazione*.
3. Provare almeno una volta la demo su un iPhone con Safari. Il collaudo automatico copre solo Chromium.

Tutte le 16 verifiche obbligatorie sono superate dopo le correzioni. Non resta aperto nessun difetto bloccante.

## Riepilogo numerico

| Indicatore | Prima delle correzioni | Dopo le correzioni |
|---|---|---|
| Verifiche obbligatorie (16) | 15 superate · 1 fallita (V16, errore console) | **16 superate · 0 fallite** |
| Test Playwright demo online | 4/5 (race nel test di reset) | **15/15**. Ripetuti 3 volte: **45/45** |
| Test Playwright della build locale non demo (`tests/browser`) | n.d. | **45/45** |
| `npm test` (refactor, UI pubblica, auth, orientamento, iscrizioni) | superato | **superato** (6/6 e 16/16 nei test node) |
| TypeScript `tsc -b` | superato | **superato** |
| Build demo online, predefinita e `campus-staging` | 3/3 | **3/3** |
| Clic su pulsanti e link interni (7 ruoli, tutti i moduli) | n.d. | **1.042 clic**, 0 errori JavaScript, 0 controlli guasti |
| Pagine visitate con la CSP di produzione applicata | n.d. | **tutte, 0 violazioni** |
| Richieste di rete operative (fetch/XHR, POST, origini esterne) | 0 | **0** |

## Risultati delle 16 verifiche

Le verifiche sono automatizzate in `tests/demo-online/collaudo.spec.ts`, che si affianca ai test esistenti in `campus.spec.ts`. Ogni scenario registra anche gli errori JavaScript e le richieste di rete.

| # | Verifica | Esito | Come è stata provata |
|---|---|---|---|
| 1 | Accesso senza credenziali ai sette ruoli | ✅ | Nessun campo password nella pagina. Sette pulsanti. Ogni ruolo apre il proprio portale: sei sul Portale Aziendale e lo Studente sul Portale Studente. |
| 2 | Dashboard, menu, navigazione e permessi | ✅ | Menu per ruolo: Admin 14, Supervisore 10, Segreteria 8, Didattica 10, Amministrazione 7, Tutor 6, Studente 10 voci. Ogni voce è stata aperta con un clic. Nove accessi diretti fuori perimetro mostrano *Accesso negato*, ad esempio Tutor → Iscrizioni, Studente → Portale Aziendale e Admin → Portale Studente. Il Supervisore vede le pratiche in sola lettura. Una route inesistente viene gestita. |
| 3 | Creazione e modifica di uno studente sintetico | ✅ | La Segreteria crea uno studente. Il telefono `+39 333…`, dall’aspetto reale, viene rifiutato. Dopo la modifica di nome, città e stato, il dato resta dopo il refresh ed è visibile all’Admin. Il Tutor non può creare studenti. |
| 4 | Compilazione delle dieci sezioni di una nuova iscrizione | ✅ | Pratica nuova compilata sezione per sezione con *Avanti*: anagrafica, residenza, referenti, carriera, percorso, documenti con facsimile, privacy e consensi. Il contatore arriva a 7 su 7, la bozza resta dopo il refresh e la checklist di presentazione risulta completa. Sono provate anche la conversione da Orientamento, il blocco della richiesta non idonea e il blocco della presentazione incompleta. |
| 5 | Presentazione da parte della Segreteria | ✅ | La pratica passa da *Bozza* a *Presentata* e poi *In verifica*. I dati diventano di sola lettura. La Segreteria spunta le sue due verifiche, mentre la Valutazione Didattica le resta disabilitata. |
| 6 | Valutazione Didattica | ✅ | La Didattica spunta solo la propria valutazione. Non può approvare e non può modificare le verifiche della Segreteria. |
| 7 | Approvazione Admin | ✅ | Checklist di approvazione completa. *Simula approvazione* porta la pratica in *Approvata* e la registra nello storico. È stata provata anche la richiesta di integrazione della Segreteria. |
| 8 | Verifica economica Amministrazione | ✅ | L’Amministrazione imposta *Verificata · simulazione*. Non vede *Simula attivazione*. La Segreteria vede la condizione in sola lettura. |
| 9 | Attivazione simulata | ✅ | La Segreteria esegue *Simula attivazione* e conferma. Compare il riferimento `ATT-<id pratica>` con lo stato *Attivata · simulazione*. |
| 10 | Portale Studente | ✅ | Le nove sezioni del portale si aprono. Una modifica della città di ST-001 fatta dalla Segreteria compare nel profilo dello Studente, anche dopo il refresh. |
| 11 | Persistenza dopo refresh e cambio ruolo | ✅ | La pratica attivata resta dopo il refresh e il passaggio al Supervisore. Lo storico conserva i cinque eventi del flusso. Valgono anche le prove di persistenza delle verifiche 3, 4 e 10. |
| 12 | Ripristino dei dati demo | ✅ | *Ripristina le pratiche demo* riporta le pratiche da 6 a 5. Se si annulla la conferma di *Azzera i dati demo*, nulla viene cancellato. Dopo la conferma non resta nessuna chiave `janus.demo-online.v1.*`, mentre la chiave sentinella di un altro ambiente resta intatta. Spariscono studente e bozza. È stato provato anche *Ripristina dati demo* da Impostazioni. |
| 13 | Blocco dell’invio del form Orientamento | ✅ | Il form si compila in tutti i passaggi. L’invio mostra *Invio disattivato nella demo…* e non genera richieste. Il risultato è lo stesso con la CSP di produzione. |
| 14 | Nessuna richiesta verso servizi reali | ✅ | In ogni scenario sono registrate le richieste fetch, XHR, WebSocket, non GET o verso altre origini: risultato **0**. Il bundle non contiene `supabase.co` né `createClient`. Gli unici URL esterni sono due link a `istitutojanus.it`, che si aprono solo con un clic in una nuova scheda. `_headers` imposta `connect-src 'none'` e `form-action 'none'`. |
| 15 | Responsive desktop e smartphone | ✅ | Per ogni ruolo e ogni voce di menu, a 1440 e 390 px, nessuno scorrimento orizzontale della pagina. A 390 px funzionano il menu mobile, il selettore compatto delle sezioni della pratica, la Home e la scelta dei ruoli. |
| 16 | Errori JavaScript, pulsanti e collegamenti | ✅ dopo B1 | Prima della correzione, il primo caricamento produceva un 404 su `/favicon.ico` con errore in console. Dopo la correzione gli errori sono 0. I link interni puntano tutti a route valide e ogni pulsante visibile ha un nome accessibile. Il crawler ha eseguito 1.042 clic. I pochi senza effetto visibile sono attesi: *Azzera filtri* senza filtri attivi, moduli con campi obbligatori vuoti, conferme annullate ed export CSV, che scarica `JANUS_report_demo.csv`. |

### Controlli aggiuntivi

- **CSP di produzione applicata.** Il server di anteprima Vite non invia gli header di `_headers`, che Cloudflare invece applica. La CSP è stata iniettata su ogni risposta: ruoli e moduli navigati, nuova pratica, tema, invio Orientamento e reset funzionano con 0 violazioni.
- **Attività del Tutor** registrata e ancora presente dopo il refresh. **Operatore Admin**: un’email reale viene rifiutata, una fittizia viene salvata e poi rimossa dal reset.
- **Isolamento dai sistemi reali.** Le build predefinita e `campus-staging` compilano. La suite `tests/browser` della build non demo passa 45 su 45. Le modifiche non toccano autenticazione Supabase, gateway M6, backend o migrazioni.

## Bug individuati e corretti

| ID | Gravità | Problema | Correzione | File |
|---|---|---|---|---|
| B1 | Media, fa fallire V16 | Nessuna favicon. Ogni primo caricamento genera `404 /favicon.ico` ed errore in console. | Favicon SVG con il marchio esistente: riquadro scuro, J bianca, accento ciano. È consentita da `img-src 'self'`. | `public/favicon.svg`, `index.html` |
| B2 | Media, riguarda i dati personali | In Admin → Operatori la demo accettava email reali, ad esempio `@gmail.com`, e le salvava nel browser. Gli studenti invece erano già limitati alle email fittizie. | Nella demo online l’email dell’operatore deve avere dominio `.test`, `.example` o `.invalid`. Il messaggio è dedicato e il campo ha il segnaposto `nome@example.test`. Le altre modalità non cambiano. | `src/modules/campus/CampusProvider.tsx`, `src/modules/campus/OperationsModule.tsx` |
| B3 | Bassa, testo | Il pannello *Modifica studente* diceva *Le modifiche durano fino al ricaricamento.*, ma nella demo online le modifiche restano. | Nella demo il testo diventa *Le modifiche salvate restano in questo browser.* Le altre modalità non cambiano. | `src/modules/students/StudentsModule.tsx` |
| B4 | Bassa, solo nel test | Il test esistente di reset falliva in modo intermittente. Leggeva `localStorage` mentre `/login` si ricaricava (*Execution context was destroyed*). L’applicazione era corretta. | Il test ora attende l’evento `load` dopo *Azzera i dati demo*. | `tests/demo-online/campus.spec.ts` |

Nessuna funzionalità è stata rimossa o disattivata per far passare i test.

## File modificati

| File | Tipo |
|---|---|
| `index.html` | Correzione B1 |
| `public/favicon.svg` | Nuovo, correzione B1 |
| `src/modules/campus/CampusProvider.tsx` | Correzione B2 |
| `src/modules/campus/OperationsModule.tsx` | Correzione B2 |
| `src/modules/students/StudentsModule.tsx` | Correzione B3 |
| `tests/demo-online/campus.spec.ts` | Correzione B4 |
| `tests/demo-online/collaudo.spec.ts` | Nuovo, 10 scenari E2E del collaudo |
| `docs/screenshots/m6-1-collaudo/*.jpg` | Nuovi, 15 screenshot |
| `docs/JANUS_M6_1_Collaudo_Finale.md` | Nuovo, questo rapporto |

## Commit locale

Due commit locali sopra `2d7035a`, sul branch `feat/janus-m6-demo-online`. **Nessun push, merge o deploy.**

1. `f5c1a8d` · `[CF-Pages-Skip] M6.1 collaudo: fix demo online e test E2E dei flussi` contiene correzioni, test e screenshot.
2. Il commit successivo aggiunge questo rapporto.

Il prefisso `[CF-Pages-Skip]` segue la convenzione del commit di partenza.

## Funzionalità reali e simulate

**Reali nel browser:**

- La navigazione fra i sette ruoli e i due portali.
- Le regole di visibilità dei menu e delle route.
- Le validazioni dei moduli, comprese quelle che accettano solo email e telefoni fittizi.
- Il motore delle checklist PRE, APP e ATT e le transizioni di stato della pratica.
- Lo storico della pratica.
- La persistenza in `localStorage` condivisa fra i ruoli dello stesso browser.
- Il reset dei dati.
- L’export CSV, generato nel browser.
- Tema chiaro e scuro.

**Simulate, senza effetti fuori dal browser:**

- L’accesso, perché non c’è identità né sessione server e il ruolo si sceglie con un clic.
- I permessi, applicati solo nell’interfaccia, senza RLS né controllo server.
- Presentazione, verifiche, approvazione, rifiuto e integrazione.
- La verifica economica, perché non c’è libro mastro né incasso.
- L’attivazione, che produce solo il riferimento `ATT-…` e non crea studente né contratto.
- Documenti e firme, che sono facsimili.
- Le richieste di Orientamento, che sono fixture. Il loro invio è bloccato.
- Operatori senza account.
- Notifiche e calendario dimostrativi.

**Restano solo nella build autenticata M5/M6, non pubblicata con questa demo:** Supabase Auth con MFA, RLS, coda PostgreSQL delle richieste, catalogo configurabile, libro mastro M3, inserimento atomico di iscrizione e studente.

## Limitazioni residue

1. **Solo Chromium.** Safari su iOS, Firefox ed Edge non sono stati provati in automatico. Le API usate sono `localStorage`, `navigator.locks` (con alternativa), `crypto.randomUUID` e `structuredClone`, supportate da Safari 15.4 in poi. Conviene comunque una prova manuale su iPhone.
2. **Contesto sicuro obbligatorio.** `crypto.randomUUID` richiede HTTPS o `localhost`/`127.0.0.1`. Su `*.pages.dev` funziona. Se la demo venisse aperta via HTTP su un IP di rete locale, *Nuova pratica* e *Nuovo studente* non funzionerebbero.
3. **Dati legati al browser.** Le modifiche non passano fra dispositivi o browser diversi e chi visita può leggerle e cancellarle. Prima di presentare la demo conviene usare *Azzera i dati demo*.
4. **Testo libero.** Note delle attività e nomi non possono essere controllati in automatico contro i dati personali. Il disclaimer della pagina dei ruoli chiede di usare solo dati sintetici.
5. **Indicatori della dashboard.** *Iscrizioni in lavorazione* conta gli studenti dell’anagrafica in stato *In iscrizione*, non le pratiche del modulo Iscrizioni. L’attivazione simulata non aggiorna l’anagrafica, come già indicato nel rapporto M6.1. Durante la presentazione i numeri possono sembrare incoerenti.
6. **Cosmetico.** A 390 px l’intestazione del Portale Studente va su due righe: marchio e tema sulla prima, *Cambia ruolo* e menu sulla seconda. È leggibile e funzionante ed è stata lasciata invariata per non toccare il design.
7. **Le spunte di verifica si aggiornano dopo il salvataggio asincrono,** con un ritardo di pochi millisecondi. Non si nota nell’uso, ma i test usano `click` e non `check`.
8. **Selettore del ruolo.** `AGENTS.md` vieta un selettore manuale del ruolo. Qui è accettabile solo perché la build demo è isolata e senza credenziali, e non deve finire nella build autenticata.
9. **Test non eseguibili in questo ambiente.** `tests/m5/adapter.test.ts` richiede Node 24 per la sintassi TypeScript. `tests/m6/http.test.mjs` richiede il pacchetto `postgres` del backend. Falliscono allo stesso modo anche sul commit di partenza e le aree interessate non sono state modificate.
10. **Cloudflare non provato dal vivo,** come previsto dai divieti. Il fallback SPA di Pages, dovuto all’assenza di `404.html` e `_redirects`, e l’applicazione di `_headers` vanno verificati dopo la pubblicazione.

## Verifica dopo la pubblicazione

Sull’host assegnato, ad esempio `https://janus-campus-demo.pages.dev`:

1. Su `/login` compaiono sette ruoli e la favicon, senza errori in console.
2. Il ricaricamento diretto di `/campus/iscrizioni/demo-002` dopo la scelta della Segreteria apre la pratica.
3. Gli strumenti sviluppatore mostrano gli header `Content-Security-Policy` e `X-Robots-Tag: noindex, nofollow`.
4. Una bozza salvata resta dopo il cambio ruolo e il refresh.
5. *Azzera i dati demo* fa sparire la bozza.
6. L’invio del form `/orientamento` resta bloccato.
7. Ripetere i punti 1, 4 e 6 da iPhone con Safari.

## Riprodurre il collaudo

```bash
npm ci
bash deploy/campus-demo/build.sh
npx playwright install chromium
JANUS_DEMO_SCREENSHOTS=./screenshots npx playwright test -c tests/demo-online/playwright.config.ts
```

Il server di anteprima sulla porta 4273 va arrestato prima di avviare i test, perché la configurazione lo avvia da sola.

## Screenshot

### Desktop

| | |
|---|---|
| ![Scelta ruoli](screenshots/m6-1-collaudo/01_ruoli_desktop.jpg) Scelta dei ruoli | ![Dashboard Admin](screenshots/m6-1-collaudo/03_admin_dashboard_desktop.jpg) Dashboard Admin |
| ![Studente modificato](screenshots/m6-1-collaudo/05_studente_modificato_desktop.jpg) Studente sintetico modificato | ![Riepilogo](screenshots/m6-1-collaudo/06_iscrizione_riepilogo_desktop.jpg) Riepilogo con checklist completa |
| ![Didattica](screenshots/m6-1-collaudo/07_valutazione_didattica_desktop.jpg) Valutazione Didattica | ![Approvazione](screenshots/m6-1-collaudo/08_approvazione_admin_desktop.jpg) Approvazione Admin |
| ![Economica](screenshots/m6-1-collaudo/09_verifica_economica_desktop.jpg) Verifica economica | ![Attivazione](screenshots/m6-1-collaudo/10_attivazione_simulata_desktop.jpg) Attivazione simulata |
| ![Portale Studente](screenshots/m6-1-collaudo/12_portale_studente_desktop.jpg) Profilo nel Portale Studente | ![Orientamento](screenshots/m6-1-collaudo/14_orientamento_bloccato_desktop.jpg) Invio Orientamento bloccato |

### Smartphone (390 px)

| | | |
|---|---|---|
| ![Ruoli](screenshots/m6-1-collaudo/02_ruoli_smartphone.jpg) Ruoli | ![Admin](screenshots/m6-1-collaudo/04_admin_dashboard_smartphone.jpg) Dashboard Admin | ![Segreteria](screenshots/m6-1-collaudo/15_segreteria_dashboard_smartphone.jpg) Dashboard Segreteria |
| ![Iscrizione](screenshots/m6-1-collaudo/11_iscrizione_smartphone.jpg) Pratica con sezioni compatte | ![Studente](screenshots/m6-1-collaudo/13_portale_studente_smartphone.jpg) Portale Studente | |
