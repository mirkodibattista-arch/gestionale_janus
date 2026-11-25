# JANUS M5 · Collaudo su Windows 11 con Firefox

Occorrono Git, Node.js 24, Docker Desktop con container Linux e Firefox. Il collaudo automatizzato è stato eseguito su Linux con PostgreSQL nativo 17.11. Le istruzioni PowerShell permettono di riprodurlo sul PC. Tutti gli operatori, le pratiche, le offerte e gli incassi sono sintetici.

## 1. Importa M5 nel tuo JANUS-demo

Estrai il pacchetto. Apri PowerShell nel repository JANUS-demo che contiene la Fase 3B.1. Il percorso crea un worktree separato e conserva il checkout precedente.

```powershell
$delivery = 'C:\JANUS\JANUS_M5_Consegna'
function Import-JanusBundle($file, $branch, $parent, $commit) {
  git cat-file -e "${commit}^{commit}" 2>$null
  if ($LASTEXITCODE -eq 0) { return }
  git cat-file -e "${parent}^{commit}"
  if ($LASTEXITCODE -ne 0) { throw "Manca il prerequisito $parent" }
  $bundle = Join-Path $delivery "$file.bundle"
  $checksum = Join-Path $delivery "$file.sha256"
  $hash = ((Get-Content -LiteralPath $checksum -Raw) -split '\s+')[0]
  if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ine $hash) {
    throw "SHA-256 non corrispondente per $bundle"
  }
  git bundle verify $bundle
  if ($LASTEXITCODE -ne 0) { throw 'Bundle non verificato' }
  git fetch $bundle "refs/heads/${branch}"
  if ($LASTEXITCODE -ne 0) { throw 'Importazione locale fallita' }
  if ((git rev-parse FETCH_HEAD).Trim() -ne $commit) { throw "Commit inatteso per $bundle" }
}
$m0 = 'fd8384af47aa8bfa46f97d7e2e78f41983918622'
$m1 = '003f7d0cc9deab282b0dd0903f1eb840f73359ea'
$m2 = 'ed8307a2751c61ab8388ece58944d429fe86345c'
$m3 = '411a0cca1a7774d0e59add910fff1c0e7d18097d'
$m4 = 'f9028f419cab01f0abc3ef1e42c5ce1f9338367c'
$m5 = (Get-Content -LiteralPath (Join-Path $delivery 'JANUS_M5_Commit.txt') -Raw).Trim()
Import-JanusBundle 'cumulativo/JANUS_M0_Baseline' 'feat/janus-m0-baseline' '40a8f4474ed0c14b1326da1dac85a842b0454a62' $m0
Import-JanusBundle 'cumulativo/JANUS_M1_Pratiche' 'feat/janus-m1-pratiche' $m0 $m1
Import-JanusBundle 'cumulativo/JANUS_M2_Catalogo' 'feat/janus-m2-catalogo' $m1 $m2
Import-JanusBundle 'cumulativo/JANUS_M3_Economia' 'feat/janus-m3-economia' $m2 $m3
Import-JanusBundle 'cumulativo/JANUS_M4_Attivazione' 'feat/janus-m4-attivazione' $m3 $m4
Import-JanusBundle 'JANUS_M5_Integrazione' 'feat/janus-m5-integrazione' $m4 $m5
git merge-base --is-ancestor $m4 $m5
if ($LASTEXITCODE -ne 0) { throw 'Discendenza M5 da M4 non confermata' }
git worktree add --detach ..\JANUS-M5 $m5
if ($LASTEXITCODE -ne 0) { throw 'Worktree M5 non creato' }
Set-Location ..\JANUS-M5
npm.cmd ci
npm.cmd --prefix backend/iscrizioni-m1 ci
```

## 2. Avvia e inizializza PostgreSQL

Esegui da PowerShell nel nuovo worktree. La porta 55432 viene pubblicata soltanto su `127.0.0.1`. Il database dedicato accetta al bootstrap esclusivamente la configurazione sintetica prevista.

```powershell
docker run --detach --name janus-m5-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m5-pg pg_isready -U postgres -d janus_m0
```

Attendi `accepting connections` prima di continuare. Il bootstrap verifica versione 17, collegamento locale e assenza dello schema applicativo e dei ruoli JANUS. Inizializza tutto da M0 a M5.

```powershell
$env:JANUS_M5_DOCKER_LOOPBACK = '1'
$runtime = Join-Path $env:LOCALAPPDATA 'JANUS-M5-sintetico'
node backend/iscrizioni-m1/bootstrap-m5.mjs $runtime
```

Il file `accessi.json` contiene le password casuali dei soli operatori sintetici. Il gateway usa `auth.json`, che contiene la chiave di firma locale e gli hash delle password. Conserva i file nel profilo Windows e usa le password senza incollarle in chat.

```powershell
notepad.exe (Join-Path $runtime 'accessi.json')
```

| E-mail sintetica | Attività |
|---|---|
| `segreteria@janus-local.test` | Compila, presenta, verifica e attiva la propria pratica |
| `segreteria2@janus-local.test` | Prova il perimetro di una diversa Segreteria |
| `admin@janus-local.test` | Approva, riconcilia e assegna gli incarichi |
| `didattica@janus-local.test` | Registra i riscontri sulla revisione assegnata |
| `amministrazione@janus-local.test` | Prepara le condizioni e registra l’incasso sintetico |
| `verifica@janus-local.test` | Verifica il movimento come secondo operatore |

## 3. Avvia gateway e frontend

Apri due finestre PowerShell nello stesso worktree.

**Finestra gateway**

```powershell
$env:JANUS_M5_LOCAL_AUTH_FILE = Join-Path $env:LOCALAPPDATA 'JANUS-M5-sintetico\auth.json'
node backend/iscrizioni-m1/server.mjs
```

**Finestra frontend**

```powershell
$env:VITE_AUTH_MODE = 'local'
$env:VITE_SUPABASE_URL = 'https://janus-m5.example.test'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_fake_m5'
npm.cmd run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Apri [JANUS locale](http://127.0.0.1:5174/login) in Firefox. Usa l’indirizzo `127.0.0.1` esatto perché il gateway verifica l’origine. Se manca un servizio, il portale locale mostra l’errore. La demo 3B.1 resta nel proprio worktree e può essere avviata separatamente con `VITE_AUTH_MODE=demo`.

## 4. Checklist di collaudo personale

- [ ] Accedi con Segreteria. Usa **Nuova pratica** o filtra la coda di Orientamento per `M1-5` e converti la richiesta.
- [ ] In Anagrafica scrivi nome `SINT-NOME-MANUALE`, cognome `SINT-COGNOME-MANUALE`, data di nascita `1995-01-01`, email `manuale@example.test`, comune `SINT-COMUNE` e provincia `RM`. Salva, premi F5 e verifica i campi.
- [ ] Congela la revisione. In **Percorso JANUS** collega l’offerta Gold Digital e la classe 1. Lascia vuoto il rappresentante per questo maggiorenne.
- [ ] In **Documenti** verifica il recapito e registra la dichiarazione `DIC` con riferimento `SINT-INFORMATIVA`. Presenta. Controlla le sei PRE nel Riepilogo.
- [ ] Avvia la verifica, torna in Documenti e registra Verifica Segreteria, Identità con codice `SINT-784512000001` e Documento `ID` con riferimento `SINT-FACSIMILE`. Usa un codice sintetico distinto per ogni persona.
- [ ] Esci e accedi con Admin. Nella stessa pratica apri **Verifica e approvazione**. Assegna Didattica, approva, registra la riconciliazione **Nuovo studente** e assegna entrambi gli operatori Amministrazione.
- [ ] Accedi con Didattica, apri **Carriera scolastica** e registra il prerequisito con scadenza futura.
- [ ] Accedi con Amministrazione. In **Verifica e approvazione** prepara una rata da `50000` centesimi con scadenza futura, conferma le condizioni e registra il riscontro contrattuale. Registra un incasso da `20000` centesimi sulla rata 1 con riferimento univoco `SINT-INCASSO-MANUALE-01`.
- [ ] Prova negativa. Accedi con Segreteria, vai in **Attivazione** e prova il comando. ATT-04 deve risultare bloccante. Cerca `SINT-NOME-MANUALE` in Studenti e verifica che sia assente.
- [ ] Torna con il secondo operatore economico e verifica l’incasso. Accedi con Segreteria, valuta le otto ATT e attiva. Registra i riferimenti mostrati. Ripeti con **Verifica esito idempotente**.
- [ ] Apri **Anagrafica studenti**, cerca `SINT-NOME-MANUALE` e controlla che sia presente una sola iscrizione. Ricarica. Prova anche con finestra ridotta a circa 390 px.
- [ ] Arresta e riavvia gateway e frontend. Controlla che l’iscrizione resti disponibile. Con un diverso operatore Segreteria, verifica che l’URL della pratica non dia accesso.
- [ ] Arresta il gateway e premi Aggiorna elenco. Verifica il messaggio di indisponibilità. Riavvia il gateway per riprendere.

## 5. Arresto, ripristino e test automatici

Arresta gateway e frontend con **Ctrl+C** nelle rispettive finestre. `docker stop janus-m5-pg` arresta il database e conserva i dati del container. Riparti con `docker start janus-m5-pg` e usa gli stessi file locali.

Per una nuova prova da zero, usa un nuovo container vuoto dopo avere rimosso il precedente container sintetico `janus-m5-pg`. Scegli una nuova cartella runtime o archivia quella della prova precedente. Il bootstrap rifiuta riuso di schema e file di autenticazione.

Per i test automatici, parti da un cluster sintetico appena inizializzato e tieni aperti gateway e frontend.

```powershell
$env:JANUS_M5_ACCESS_FILE = Join-Path $env:LOCALAPPDATA 'JANUS-M5-sintetico\accessi.json'
npx.cmd playwright install chromium firefox
node tests/m5/api.mjs
npx.cmd playwright test --config tests/m5/playwright.config.ts --reporter=line
node --experimental-transform-types --test tests/m5/adapter.test.ts
```
