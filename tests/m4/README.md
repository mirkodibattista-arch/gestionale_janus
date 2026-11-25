# JANUS M4 su Windows 11

Servono Git, Node.js 24 o superiore e PostgreSQL 17 in un cluster temporaneo. L’esempio usa Docker Desktop con container Linux. Tutte le richieste e le identità dei test sono sintetiche.

## Importa il bundle

Estrai il pacchetto e apri PowerShell nella copia locale di JANUS. Lo script controlla la catena dei bundle applicabili e crea un worktree separato. Usa un repository con almeno il commit 3B.1.

```powershell
$delivery = 'C:\JANUS\JANUS_M4_Consegna'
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
$m4 = (Get-Content -LiteralPath (Join-Path $delivery 'JANUS_M4_Commit.txt') -Raw).Trim()
Import-JanusBundle 'cumulativo/JANUS_M0_Baseline' 'feat/janus-m0-baseline' '40a8f4474ed0c14b1326da1dac85a842b0454a62' $m0
Import-JanusBundle 'cumulativo/JANUS_M1_Pratiche' 'feat/janus-m1-pratiche' $m0 $m1
Import-JanusBundle 'cumulativo/JANUS_M2_Catalogo' 'feat/janus-m2-catalogo' $m1 $m2
Import-JanusBundle 'cumulativo/JANUS_M3_Economia' 'feat/janus-m3-economia' $m2 $m3
Import-JanusBundle 'JANUS_M4_Attivazione' 'feat/janus-m4-attivazione' $m3 $m4
git merge-base --is-ancestor $m3 $m4
if ($LASTEXITCODE -ne 0) { throw 'Discendenza M4 da M3 non confermata' }
git worktree add --detach ..\JANUS-M4 $m4
if ($LASTEXITCODE -ne 0) { throw 'Worktree M4 non creato' }
Set-Location ..\JANUS-M4
```

## Collaudo nativo

```powershell
npm.cmd ci
npm.cmd --prefix tests/m0 ci
npm.cmd --prefix backend/iscrizioni-m1 ci
docker run --rm --detach --name janus-m4-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m4-pg pg_isready -U postgres -d janus_m0
```

Attendi `accepting connections`. I runner M1, M2, M3 e M4 applicano le proprie migrazioni e collaudano la disattivazione. Usa un cluster temporaneo vuoto per ogni runner; in ciascuno esegui prima M0.

```powershell
npm.cmd --prefix tests/m0 test
node backend/iscrizioni-m1/m4.test.mjs
```

Per la regressione delle fasi precedenti, esegui `m1.test.mjs`, `m2.test.mjs` o `m3.test.mjs` sul cluster appena ricreato. I test nativi usano JWT ES256 e sessioni sintetiche. M4 emette le righe `DIMOSTRAZIONE`, `DIMOSTRAZIONE_NEGATIVA` e `CONCORRENZA`, con conteggi prima/dopo, otto regole, esito persistito, replay e prove di lock.

Per riprodurre la prova di riavvio PostgreSQL, esegui le righe seguenti prima di fermare il container. Le query confrontano lo stesso contenuto persistente su entrambe le connessioni.

```powershell
$proof = "select md5(string_agg(to_jsonb(e)::text||to_jsonb(i)::text,'' order by e.chiave)) from janus_attivazione.esiti e join janus_attivazione.iscrizioni i on i.id=e.iscrizione"
$before = docker exec janus-m4-pg psql -X -U postgres -d janus_m0 -At -v ON_ERROR_STOP=1 -c $proof
if ($LASTEXITCODE -ne 0 -or -not $before) { throw 'Lettura iniziale fallita' }
docker restart janus-m4-pg
docker exec janus-m4-pg pg_isready -U postgres -d janus_m0
$after = docker exec janus-m4-pg psql -X -U postgres -d janus_m0 -At -v ON_ERROR_STOP=1 -c $proof
if ($LASTEXITCODE -ne 0 -or $after -ne $before) { throw 'Esiti diversi dopo il riavvio' }
docker stop janus-m4-pg
```

## Test browser e diagnosi

```powershell
$env:VITE_AUTH_MODE = 'demo'
$env:VITE_SUPABASE_URL = 'https://janus-m0.example.test'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_fake_m0'
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npx.cmd playwright install chromium firefox
npx.cmd playwright test --browser=chromium --workers=1 --retries=0 --reporter=json > chromium-primo.json
npx.cmd playwright test --browser=firefox --workers=1 --retries=0 --reporter=json > firefox-primo.json
$cases = 'dashboard (Supervisore e logout a 390px|Admin e logout a 1440px)|scheda fase 2: sezioni e referenti a 390px'
npx.cmd playwright test --browser=chromium --workers=1 --retries=0 --repeat-each=5 --trace=retain-on-failure --grep $cases
npx.cmd playwright test --config tests/m3/playwright-preview.config.ts --browser=chromium --workers=1 --retries=0 --repeat-each=5 --trace=retain-on-failure --grep $cases
```

La seconda prova usa il build già generato e disattiva di fatto il reload del server di sviluppo. Esegue le stesse asserzioni. In caso di fallimento ripeti il singolo caso con `--grep`, registrando il retry separatamente.

## Comandi locali e ripristino

Il gateway riceve `POST /v1/iscrizioni-m4/<azione>` con Bearer JWT locale. L’abilitazione richiede `JANUS_M4_LOCAL_ENABLED=1` e le chiavi pubbliche mediante `JANUS_M1_LOCAL_JWKS`. Il DDL `004_attivazione.sql` richiede M0–M3 nel database `janus_m0` e `SET janus.m4_local='on'` sul collegamento della migrazione.

L’azione `attiva` riceve `domanda` UUID, `revisione` intera, `decisione` (l’ID della valutazione della decisione) e `chiave` UUID. `decisione` restituisce l’ID alla Segreteria assegnata e all’Admin. Un esito `bloccata` riporta tutte le regole, senza scritture. Riutilizza la stessa chiave alla ripetizione della stessa richiesta. Il runner `m4.test.mjs` mostra il flusso completo e i payload degli altri comandi.

Per sospendere M4 rimuovi il flag HTTP, riavvia il gateway e applica `supabase/m4-local/disabilita.sql` con lo stesso flag SQL. Il rollback conserva iscrizioni, anagrafiche e audit. Dopo la correzione ripristina il grant esatto di fine migrazione. Per riprodurre da zero usa un cluster sintetico nuovo. Le attivazioni già registrate rimangono disponibili nei dati del collaudo.
