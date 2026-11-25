# JANUS M0 su Windows 11

La suite ricostruisce la baseline applicativa del 25 novembre 2026 su **PostgreSQL 17 nativo**. Usa soltanto UUID, recapiti e profili fittizi. Dello schema gestito Auth riproduce la chiave primaria UUID di `auth.users`, necessaria alle FK. Il perimetro include il login tecnico PostgreSQL e il codice del repository Orientamento, con identità Edge simulate.

## 1. Importa il bundle

Servono Git e la copia di JANUS-demo che contiene `40a8f4474ed0c14b1326da1dac85a842b0454a62`. Conserva il bundle e il file SHA-256 nella stessa cartella.

```powershell
$bundle = "$env:USERPROFILE\Downloads\JANUS_M0_Baseline.bundle"
$checksum = "$env:USERPROFILE\Downloads\JANUS_M0_Baseline.sha256"
$expected = ((Get-Content -LiteralPath $checksum -Raw) -split '\s+')[0]
if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ine $expected) {
    throw 'SHA-256 del bundle non corrispondente'
}
git cat-file -e "40a8f4474ed0c14b1326da1dac85a842b0454a62^{commit}"
git bundle verify $bundle
git fetch $bundle refs/heads/feat/janus-m0-baseline:refs/heads/feat/janus-m0-baseline
git worktree add ..\JANUS-M0 feat/janus-m0-baseline
Set-Location ..\JANUS-M0
```

Esegui questi comandi dalla copia JANUS-demo aggiornata. Se Git segnala il commit mancante, recupera prima i bundle precedenti nell’ordine **Admin e Segreteria → Fase 3B → Fase 3B.1**, a partire dal ramo Git `feat/janus-orientation-dashboard` a `e1051fae`. Se un comando Git fallisce, fermati a quel comando. Il worktree separato permette di tenere aperta la demo nel checkout precedente.

## 2. Avvia PostgreSQL 17 isolato

Servono Node.js 24 o superiore e, per questo esempio, Docker Desktop avviato con container Linux. Il contenitore di prova ascolta soltanto sul loopback del PC, porta 55432. Il login senza password vale esclusivamente per il cluster temporaneo e vuoto con dati fittizi. Esegui la suite dal nuovo worktree.

```powershell
npm.cmd ci
npm.cmd --prefix tests/m0 ci
docker run --rm --detach --name janus-m0-pg --publish 127.0.0.1:55432:5432 --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB=janus_m0 postgres:17.11
docker exec janus-m0-pg pg_isready -U postgres -d janus_m0
```

Se `pg_isready` indica che il database si sta inizializzando, ripetilo fino a `accepting connections`. La suite usa un host, una porta e un nome database fissi. Richiede un PostgreSQL 17 con ruoli e namespace JANUS assenti. Dopo la prova ricrea il contenitore per eseguirla su un nuovo database vuoto.

```powershell
npm.cmd --prefix tests/m0 test
docker stop janus-m0-pg
```

## 3. Esegui regressioni frontend e Edge

```powershell
$env:VITE_AUTH_MODE = "demo"
$env:VITE_SUPABASE_URL = "https://janus-m0.example.test"
$env:VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fake_m0"
npm.cmd run build
npm.cmd test
npx.cmd playwright install chromium firefox
npx.cmd playwright test --workers=1
npx.cmd playwright test --browser=firefox --workers=1
```

I test usano l’autenticazione demo e richieste simulate. Per il solo modulo Iscrizioni, passa `tests/browser/enrollment.spec.ts` a Playwright. Le verifiche del sorgente distribuito di `richiesta-contatto` sono riproducibili disponendo della copia esatta dell’`index.ts` v4 verificata da SHA-256. Il runner sostituisce ambiente e SDK con fixture e blocca la rete.

```powershell
node tests/m0/check-contact-deployed.mjs C:\percorso\index.ts
```

## File della baseline

| File | Contenuto |
|---|---|
| `staging-metadata.json` | Metadati PostgreSQL, conteggi aggregati, Data API e metadati Edge |
| `staging-schema.sql` | DDL applicativo per un cluster di prova dedicato |
| `fixtures.sql` | Dati esclusivamente sintetici |
| `catalog.sql` | Inventario locale usato nel confronto strutturale |
| `check-support.sql`, `integrity.sql`, `privileges.sql` | Asserzioni native di integrità, trigger, ruoli e RLS |
| `run-db.mjs` | Suite e regressione Orientamento con il repository e il gestore effettivi |
| `edge-source-hashes.json` | Impronte dei file Edge di staging e di Git |
| `check-contact-deployed.mjs` | Verifica offline della funzione pubblica v4 |

La simulazione Auth e gli stub Edge non sostituiscono i test con GoTrue, PostgREST, Storage e gateway Supabase. La pagina Data API di staging è stata verificata separatamente in sola lettura. Il collaudo M0 è stato eseguito su Linux. Le istruzioni PowerShell sono fornite per la riproduzione su Windows 11.
