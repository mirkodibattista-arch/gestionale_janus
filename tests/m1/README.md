# JANUS M1 su Windows 11

Requisiti del collaudo. Git, Node.js 24 o superiore, Docker Desktop con container Linux. Usa la cartella JANUS-demo già ricostruita al commit 3B.1 o successivo. Scarica e decomprimi le consegne M0 e M1.

## Importazione incrementale da 3B.1

M0 richiede `40a8f4474ed0c14b1326da1dac85a842b0454a62`. M1 richiede `fd8384af47aa8bfa46f97d7e2e78f41983918622`. Il branch M1 ha un nome dedicato e si può aprire in un altro worktree. Imposta i percorsi ai due pacchetti estratti. Esegui il blocco dalla copia JANUS-demo.

```powershell
$cartellaM0 = "$env:USERPROFILE\Downloads\JANUS_M0_Consegna"
$cartellaM1 = "$env:USERPROFILE\Downloads\JANUS_M1_Consegna"
$baseM0 = "fd8384af47aa8bfa46f97d7e2e78f41983918622"

function Import-JANUSBundle($cartella, $nome, $ramo) {
    $bundle = Join-Path $cartella "$nome.bundle"
    $check = Join-Path $cartella "$nome.sha256"
    $sha = ((Get-Content -LiteralPath $check -Raw) -split '\s+')[0]
    if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ine $sha) {
        throw "SHA-256 errato per $nome"
    }
    git bundle verify $bundle
    if ($LASTEXITCODE -ne 0) { throw "Bundle o prerequisito non disponibile per $nome" }
    git fetch $bundle "refs/heads/${ramo}:refs/heads/${ramo}"
    if ($LASTEXITCODE -ne 0) { throw "Importazione fallita per $nome" }
}

git cat-file -e "${baseM0}^{commit}" 2>$null
if ($LASTEXITCODE -ne 0) {
    Import-JANUSBundle $cartellaM0 "JANUS_M0_Baseline" "feat/janus-m0-baseline"
}
Import-JANUSBundle $cartellaM1 "JANUS_M1_Pratiche" "feat/janus-m1-pratiche"
git worktree add ..\JANUS-M1 feat/janus-m1-pratiche
if ($LASTEXITCODE -ne 0) { throw "Creazione worktree non riuscita" }
Set-Location ..\JANUS-M1
```

Se manca anche il commit 3B.1, importa prima i bundle **Admin e Segreteria → Fase 3B → Fase 3B.1** dal branch Orientamento a `e1051fae`. Se il nuovo ramo è già aperto in un worktree, usa quello.

## PostgreSQL nativo e gateway HTTP

Esegui dalla radice del nuovo worktree. Usa esclusivamente il cluster temporaneo, su loopback. `trust` serve per i ruoli tecnici sintetici di questa prova.

```powershell
npm.cmd ci
npm.cmd --prefix tests/m0 ci
npm.cmd --prefix backend/iscrizioni-m1 ci
docker run --rm --detach --name janus-m1-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m1-pg pg_isready -U postgres -d janus_m0
```

Dopo il messaggio `accepting connections`, esegui:

```powershell
npm.cmd --prefix tests/m0 test
if ($LASTEXITCODE -ne 0) { throw "Baseline M0 non riproducibile" }
npm.cmd --prefix backend/iscrizioni-m1 test
if ($LASTEXITCODE -ne 0) { throw "Collaudo M1 fallito" }
docker stop janus-m1-pg
```

M0 applica lo snapshot e inserisce le sue fixture. M1 controlla il server, aggiunge la proiezione sintetica di `auth.sessions`, applica il DDL e avvia il gateway con JWKS e JWT generati in memoria. Al termine prova anche la disabilitazione operativa del gateway. Per ripetere, ricrea il contenitore vuoto. Evita `supabase db reset` su questo branch. Le due migrazioni storiche Git descritte in M0 non compongono la baseline staging.

## Build e browser

```powershell
$env:VITE_AUTH_MODE = "demo"
$env:VITE_SUPABASE_URL = "https://janus-m1.example.test"
$env:VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fake_m1"
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npx.cmd playwright install chromium firefox
npx.cmd playwright test --workers=2
npx.cmd playwright test --browser=firefox --workers=1
npx.cmd playwright test --workers=2 --repeat-each=8 --trace=retain-on-failure -g "Admin: menu.*1440px"
```

La ripetizione mirata verifica il caso Chromium del timeout M0 con le stesse asserzioni. Il gateway M1 è indipendente dall’interfaccia demo.

## Avvio del gateway locale fuori dal collaudo

Il punto d’ingresso è `npm.cmd --prefix backend/iscrizioni-m1 start`. Richiede un database locale già inizializzato e un file JWKS pubblico locale in `JANUS_M1_LOCAL_JWKS`. Il servizio ascolta su `127.0.0.1:55433`, con issuer atteso `http://127.0.0.1:54321/auth/v1`, audience `authenticated` e sessione attiva in `auth.sessions`. Il database ascolta su `127.0.0.1:55432/janus_m0`. L’eventuale password tecnica locale viene letta da `JANUS_M1_LOCAL_DB_PASSWORD`. Il gateway chiama soltanto `janus_iscrizioni.esegui`. Usa le prove sintetiche precedenti per riprodurre subito il flusso completo.

I comandi SQL M1 sono in `supabase/m1-local`. Il DDL richiede la base locale M0, la tabella Auth delle sessioni e la variabile di sessione `janus.m1_local=on`. Le prove con PostgreSQL nativo sono state eseguite su Linux. La riproduzione PowerShell e l’integrazione con lo stack Supabase completo restano da verificare in un ambiente compatibile.
