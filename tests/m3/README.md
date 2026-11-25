# JANUS M3 su Windows 11

Servono Git, Node.js 24 o superiore e PostgreSQL 17 in un cluster temporaneo. L’esempio usa Docker Desktop con container Linux. Tutte le richieste e le identità dei test sono sintetiche.

## Importa il bundle

Estrai il pacchetto e apri PowerShell nella copia locale di JANUS. Lo script controlla la catena dei bundle applicabili e crea un worktree separato. Usa un repository con almeno il commit 3B.1.

```powershell
$delivery = 'C:\JANUS\JANUS_M3_Consegna'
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
$m3 = (Get-Content -LiteralPath (Join-Path $delivery 'JANUS_M3_Commit.txt') -Raw).Trim()
Import-JanusBundle 'cumulativo/JANUS_M0_Baseline' 'feat/janus-m0-baseline' '40a8f4474ed0c14b1326da1dac85a842b0454a62' $m0
Import-JanusBundle 'cumulativo/JANUS_M1_Pratiche' 'feat/janus-m1-pratiche' $m0 $m1
Import-JanusBundle 'cumulativo/JANUS_M2_Catalogo' 'feat/janus-m2-catalogo' $m1 $m2
Import-JanusBundle 'JANUS_M3_Economia' 'feat/janus-m3-economia' $m2 $m3
git merge-base --is-ancestor $m2 $m3
if ($LASTEXITCODE -ne 0) { throw 'Discendenza M3 da M2 non confermata' }
git worktree add --detach ..\JANUS-M3 $m3
if ($LASTEXITCODE -ne 0) { throw 'Worktree M3 non creato' }
Set-Location ..\JANUS-M3
```

## Collaudo nativo

```powershell
npm.cmd ci
npm.cmd --prefix tests/m0 ci
npm.cmd --prefix backend/iscrizioni-m1 ci
docker run --rm --detach --name janus-m3-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m3-pg pg_isready -U postgres -d janus_m0
```

Attendi `accepting connections`. I runner M1, M2 e M3 applicano le proprie migrazioni e collaudano la disattivazione. Usa un cluster temporaneo vuoto per ogni runner; in ciascuno esegui prima M0.

```powershell
npm.cmd --prefix tests/m0 test
node backend/iscrizioni-m1/m3.test.mjs
docker stop janus-m3-pg
```

Per la regressione di M1 o M2, sostituisci `m3.test.mjs` con `m1.test.mjs` oppure `m2.test.mjs` sul cluster appena ricreato. I test nativi usano JWT ES256 e sessioni sintetiche.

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

## Comandi e ripristino locale

Il gateway Node riceve richieste `POST /v1/iscrizioni-m3/<azione>` con il Bearer JWT locale. Richiede `JANUS_M3_LOCAL_ENABLED=1`, le chiavi pubbliche `JANUS_M1_LOCAL_JWKS` e una sessione locale valida. Il test `m3.test.mjs` dimostra il contratto delle richieste. La migrazione `003_economia.sql` richiede M0, M1, M2, il nome database `janus_m0` e `SET janus.m3_local='on'` sul collegamento che applica il DDL.

Per sospendere M3, rimuovi il flag e riavvia il gateway. Applica `supabase/m3-local/disabilita.sql` nello stesso perimetro locale con il flag SQL. Il registro resta conservato. Dopo la correzione, ripristina il grant puntuale presente a fine migrazione e riaccendi il flag HTTP. Per ripetere da zero usa un cluster sintetico nuovo.
