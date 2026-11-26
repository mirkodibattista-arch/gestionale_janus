# JANUS Digital Campus · M6.1

## Baseline e perimetro

- Branch `feat/janus-m6-cloud-staging`, derivato da `26528953901786cccf0719fdf2264e383b4ec36a`.
- App Campus persistente M5 con una modalità di build `campus-staging`. Home e layout JANUS, moduli di pratica, valutazioni, economia, attivazione e anagrafica riutilizzano i componenti esistenti.
- Database dedicato `janus-campus-staging`, ref `plvehnvoqhjpfdpwowwp`, Supabase Free, regione Francoforte. Baseline M0–M5 applicata su PostgreSQL 17.12. Due contatti sintetici caricati nella coda.
- Hosting previsto su Render Free e Cloudflare Pages Free. URL previsto `https://janus-campus-staging.pages.dev`, subordinato alla creazione e al collaudo del progetto Pages.
- Sviluppo e aggiornamenti sul branch Campus. Il solo push del branch esegue la CI. La pubblicazione usa un tag esplicito e promuove la stessa revisione di frontend e backend.

## Componenti e sicurezza

Pages inoltra da `/api-janus/v1/` verso il gateway Render autenticando il proxy. Node verifica l’origine, i metodi e gli input. Il servizio HTTP `/healthz` restituisce la disponibilità delle funzioni SQL richieste. L’immagine Docker del runtime contiene solo il codice cloud e le dipendenze runtime Node.

Il gateway usa Supabase Auth con JWT asimmetrici, chiavi pubbliche JWKS e MFA TOTP obbligatoria per Admin. Il browser riceve cookie host-only `Secure`, `HttpOnly`, `SameSite=Strict`. Il login richiede la registrazione pubblica disattivata. Alla scadenza dell’access token occorre rientrare. Il ruolo si risolve sul profilo DB attivo. La sessione applicativa privata viene riletta dal motore M0–M5 e la presenza della sessione Auth si verifica tramite una funzione privata di sola lettura. Il logout revoca prima la sessione applicativa.

Lo schema cloud deriva dai sorgenti SQL M0–M5. Il generatore controlla le sezioni adattate per evitare di applicare una catena inattesa. I ruoli runtime operano tramite funzioni esplicite, fuori dalla Data API. Lo staging serve al collaudo sintetico. La Home conserva il form con invio sospeso e i moduli M5 usano la coda sintetica. Testi e dati di prova devono essere fittizi.

## Configurazione iniziale

1. Aprire il [progetto Supabase Campus](https://supabase.com/dashboard/project/plvehnvoqhjpfdpwowwp). In Auth disabilitare le registrazioni e gli account anonimi, attivare TOTP e usare una chiave di firma JWT ES256 o RS256. Conservare una chiave pubblicabile corrente. Verificare l’esposizione Data API e mantenere gli schemi JANUS fuori dalle API pubbliche. Lo script `node supabase/campus-staging/schema.mjs` genera la migrazione iniziale per un database dedicato vuoto. Su questo progetto risulta già applicata. Le modifiche successive entrano come migrazioni incrementali.
2. Configurare un segreto casuale per il ruolo SQL `janus_m1_gateway` e predisporre il DSN TLS. Il runtime accetta il collegamento diretto o il Session Pooler sulla porta 5432 con l'utente `janus_m1_gateway.<ref>` per IPv4. Verificare TLS e autenticazione con il ruolo effettivo. Conservare il DSN owner solo per le operazioni di manutenzione.
3. Creare il Web Service Render **Free** `janus-campus-staging-api` dal repository e branch Campus, regione Francoforte, con auto-deploy disattivato. Usare il Blueprint `render.yaml` o configurare Docker con root `backend/iscrizioni-m1`, Dockerfile `./cloud.Dockerfile` e health check `/healthz`. Impostare le variabili del Blueprint. Per la CA del database seguire la procedura TLS qui sotto. La chiave condivisa del proxy deve essere generata casualmente con almeno 32 byte.
4. Creare un nuovo progetto Cloudflare Pages **Direct Upload** `janus-campus-staging`, con branch di produzione impostato su `feat/janus-m6-cloud-staging`. Impostare nel suo ambiente di produzione `JANUS_CAMPUS_ORIGIN`, `JANUS_CAMPUS_BACKEND` e il segreto `JANUS_CAMPUS_PROXY_KEY`. Configurare GitHub Actions con i riferimenti e i segreti elencati nel workflow. Verificare in Render e Pages che il progetto destinatario sia quello Campus.
5. Creare gli operatori sintetici tramite Supabase Auth Admin. Il comando `node backend/iscrizioni-m1/provision-campus.mjs accounts` richiede un JSON su stdin con `adminKey` e `passwords` indicizzate per `admin`, `segreteria`, `segreteria2`, `didattica`, `amministrazione` e `verifica`. Fornire le variabili `JANUS_CAMPUS_PROJECT_REF`, `JANUS_CAMPUS_PUBLISHABLE_KEY` e `JANUS_CAMPUS_OWNER_DSN` tramite un canale privato. Usare password casuali distinte. Dopo un errore parziale, verificare gli utenti Auth creati prima di ritentare. Consegnare gli accessi tramite un canale sicuro.
6. Pubblicare il commit corrente verificato con un tag nuovo `janus-campus-release-*`. La pipeline verifica che il tag punti alla testa del branch M6, distribuisce il backend, poi pubblica Pages con Wrangler. Per la prima apertura, l’Admin configura il secondo fattore nella schermata di accesso. Caricare il catalogo con `node backend/iscrizioni-m1/provision-campus.mjs catalog` fornendo via stdin un JSON con credenziali sintetiche Admin e un TOTP corrente. Il seed usa la sessione reale e il motore applicativo.
7. Provare dal link Pages accesso e logout Admin e Segreteria, conversione Orientamento, bozza, revisione, approvazione, pratica respinta o in integrazione, separazione dei ruoli economici, anteprima ATT, attivazione e persistenza dopo una nuova sessione. Verificare inoltre le negazioni senza sessione, da profilo fuori assegnazione e verso Data API/Storage.

## Aggiornamenti e rollback

Prima di qualsiasi migrazione incrementale preparare un backup verificato e mantenere la compatibilità tra versione nuova e precedente. Registrare SHA, deploy Render, deploy Pages e versione schema. In caso di regressione applicativa, ripromuovere la coppia di deployment precedentemente collaudata. In caso di corruzione o incompatibilità dei dati, sospendere le scritture e provare il ripristino del backup su un ambiente isolato prima di cambiare destinazione. Conservare il tag e gli identificativi del rilascio per poter ripetere il collaudo.

Con Render Free l’API può richiedere un avvio a freddo. Supabase Free può sospendere il progetto dopo un periodo di bassa attività. Entrambi i servizi sono indipendenti dal PC. L’eventuale promozione a piani superiori usa gli stessi componenti e lo stesso schema.

## Verifiche M6.1

| Prova | Esito |
|---|---|
| Build Campus, regressioni frontend e adapter M5 | Superate |
| PostgreSQL nativo 17.11 | M0 66, M1 22, M2 18, M3 12 e M4 18 verifiche superate |
| API M5 e browser Chromium | API superata, 4 prove browser superate, inclusa persistenza dopo riavvio di gateway e database |
| HTTP M6, proxy e schema con ruolo di migrazione senza superuser | Verifiche locali con identità simulate superate |
| Supabase gestito 17.12 | Migrazione e due fixture applicate. RLS su 52/52 tabelle negli schemi JANUS. Lettura anonima dell’anagrafica negata via Data API. JWKS ES256 verificato. |
| Release pubblica | Dipende dagli accessi provider, dal provisioning degli account e dal collaudo online |

## Opzione gratuita con un solo servizio Render

Se l’accesso a Pages blocca la prima consegna, il Dockerfile `deploy/campus-staging/standalone.Dockerfile` serve lo stesso frontend e la stessa API su un solo Render Web Service Free. Impostare la root del servizio sulla radice del repository, il Dockerfile indicato e `JANUS_CAMPUS_ORIGIN` sull’URL HTTPS effettivo assegnato da Render. Il container imposta `JANUS_CAMPUS_STATIC_DIR` e non richiede il segreto proxy in questa modalità. L’URL Render è quello da condividere dopo il collaudo. Il workflow a tag pubblica la configurazione con Pages e va usato quando le relative risorse esistono.


## TLS PostgreSQL su Render

Con `SELF_SIGNED_CERT_IN_CHAIN`, verificare la catena verso la CA ufficiale del progetto. In Supabase Campus aprire **Database Settings → SSL Configuration → Download certificate**. Usare il certificato del progetto `plvehnvoqhjpfdpwowwp` e conservare anche l’hostname esatto mostrato in **Connect → Session pooler**.

In Render, nel solo servizio Campus, scegliere una modalità:

- Caricare l’intero PEM multilinea come variabile `JANUS_CAMPUS_DATABASE_CA`.
- In **Environment → Secret Files** aggiungere `supabase-campus-ca.pem` con il PEM e impostare `JANUS_CAMPUS_DATABASE_CA_FILE=/etc/secrets/supabase-campus-ca.pem`.

La CA configurata vale solo per la connessione PostgreSQL. Il client continua a verificare la catena e l’hostname indicato nel DSN. Il DSN termina in `/postgres` e il suo ruolo resta `janus_m1_gateway.<ref>` per il Session Pooler. Prima di ridistribuire, verificare con psql sullo stesso hostname e ruolo usando `sslmode=verify-full` e `sslrootcert=<percorso del PEM>`. In Render salvare le modifiche e ridistribuire manualmente il servizio Campus Free. Dopo il deploy, `/healthz` deve rispondere `200` con `{"dato":{"pronto":true}}`.

Fonti. [Supabase · SSL Enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Render · Environment Variables and Secrets](https://render.com/docs/configure-environment-variables)
