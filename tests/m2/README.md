# JANUS M2 su Windows 11

Servono Git, Node.js 24 o superiore e PostgreSQL 17. I comandi seguenti usano PowerShell e Docker Desktop con container Linux per creare un cluster di prova isolato. Usa i file estratti dal pacchetto M2 e una copia Git di JANUS che contenga almeno il commit 3B.1. Il database espone soltanto il loopback e usa l'autenticazione di prova del cluster temporaneo con fixture sintetiche.

## Aggiornamento da M1 o 3B.1

Dal repository JANUS, imposta il percorso della cartella estratta. Lo script controlla l'hash e il prerequisito di ogni bundle e crea un worktree separato. Le operazioni `git fetch` qui leggono i file locali.

```powershell
$delivery = 'C:\JANUS\JANUS_M2_Consegna'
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
$m2 = (Get-Content -LiteralPath (Join-Path $delivery 'JANUS_M2_Commit.txt') -Raw).Trim()
Import-JanusBundle 'cumulativo/JANUS_M0_Baseline' 'feat/janus-m0-baseline' '40a8f4474ed0c14b1326da1dac85a842b0454a62' $m0
Import-JanusBundle 'cumulativo/JANUS_M1_Pratiche' 'feat/janus-m1-pratiche' $m0 $m1
Import-JanusBundle 'JANUS_M2_Catalogo' 'feat/janus-m2-catalogo' $m1 $m2
git merge-base --is-ancestor $m1 $m2
if ($LASTEXITCODE -ne 0) { throw 'Discendenza M2 da M1 non confermata' }
git worktree add --detach ..\JANUS-M2 $m2
if ($LASTEXITCODE -ne 0) { throw 'Worktree M2 non creato' }
Set-Location ..\JANUS-M2
```

## Ricostruzione e collaudo nativo

```powershell
npm.cmd ci
npm.cmd --prefix tests/m0 ci
npm.cmd --prefix backend/iscrizioni-m1 ci
docker run --rm --detach --name janus-m2-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m2-pg pg_isready -U postgres -d janus_m0
npm.cmd --prefix tests/m0 test
node backend/iscrizioni-m1/m2.test.mjs
docker stop janus-m2-pg
```

Attendi `accepting connections` prima di eseguire i test. M0 verifica la baseline e Orientamento. La suite M2 aggiunge fixture M1, applica M1 e M2 su quella baseline e verifica i comandi HTTP firmati. Per ripetere la regressione M1, crea un altro cluster vuoto sulla stessa porta, ripeti M0 e lancia `npm.cmd --prefix backend/iscrizioni-m1 test`. I runner M1 e M2 verificano anche le rispettive disattivazioni, quindi usano due cluster temporanei distinti.

```powershell
$env:VITE_AUTH_MODE = 'demo'
$env:VITE_SUPABASE_URL = 'https://janus-m0.example.test'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_fake_m0'
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npx.cmd playwright install chromium firefox
npx.cmd playwright test --browser=chromium --workers=1
npx.cmd playwright test --browser=firefox --workers=1
```

La suite browser verifica il frontend demo preesistente. Per il nuovo backend M2 la suite nativa firma JWT sintetici ES256 e passa attraverso lo stesso server Node dei comandi M1. I test con l'intero stack Supabase richiedono un ambiente locale dedicato con Auth, PostgREST, Deno Edge Runtime e Storage.

## API e rollback locale

Il server si avvia con lo script M1 e `JANUS_M2_LOCAL_ENABLED=1`. Richiede JWKS pubbliche locali tramite `JANUS_M1_LOCAL_JWKS` e sessioni attive nel cluster. Usa `POST /v1/iscrizioni-m2/<azione>` con lo stesso Bearer JWT previsto da M1. La suite dimostra comandi completi in `backend/iscrizioni-m1/m2.test.mjs`. Le richieste e i dati sintetici sono definiti in `tests/m2/fixture.mjs`.

Il bootstrap SQL locale usa M0, le fixture M1 e `001_pratiche.sql` prima di M2. Imposta `janus.m1_local='on'` e `janus.m2_local='on'` soltanto nella sessione di migrazione a cui si riferiscono. Per sospendere M2, rimuovi il flag del server, riavvialo e applica `supabase/m2-local/disabilita.sql` sul cluster isolato, con lo stesso flag SQL. Ripristinare l'accesso richiede il grant puntuale della migrazione e il riavvio col flag HTTP. Conserva le righe storiche e il vincolo che protegge le pratiche già presentate.
