// Collaudo finale M6.1: flussi operativi completi della demo online senza credenziali.
import { join } from "node:path";
import { test, expect, type Page } from "@playwright/test";

const BASE = "http://127.0.0.1:4273";
const roles = ["Admin", "Supervisore", "Segreteria", "Didattica", "Amministrazione", "Tutor", "Studente"] as const;
const shots = process.env.JANUS_DEMO_SCREENSHOTS;

async function shot(page: Page, name: string) {
  if (!shots) return;
  // Sticky 100vh sidebars render mid-page in full-page captures unless the page starts at the top.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled", fullPage: true });
}

async function asRole(page: Page, role: string, path?: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(`^${role}( Ruolo corrente)?$`) }).click();
  await expect(page).toHaveURL(role === "Studente" ? /\/campus\/studente$/ : /\/campus\/dashboard$/);
  if (path) await page.goto(path);
}

async function section(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Sezioni della pratica" })
    .getByRole("button", { name: new RegExp(name + "$") }).last().click();
  await expect(page.locator("#en-section-title")).toHaveText(name);
}

/** Enrollment selects: the wrapping label also contains option text, so match on the caption span. */
function field(page: Page, caption: string) {
  return page.locator("label.en-field").filter({ has: page.locator("xpath=./span[normalize-space()='" + caption + "']") }).locator("select");
}

/** Records JS errors and every request that leaves the static origin or uses fetch/XHR. */
function guard(page: Page) {
  const errors: string[] = [];
  const outbound: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== BASE || ["fetch", "xhr", "websocket", "eventsource"].includes(request.resourceType()) || request.method() !== "GET")
      outbound.push(request.method() + " " + request.url());
  });
  return { errors, outbound };
}

async function resetAll(page: Page) {
  await page.goto("/login");
  page.once("dialog", dialog => dialog.accept());
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("button", { name: "Azzera i dati demo" }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Scegli un ruolo" })).toBeVisible();
}

test.describe.configure({ mode: "serial", timeout: 120_000 });

test("V1-V2 · accesso ai sette ruoli, menu, navigazione e permessi", async ({ page }) => {
  const g = guard(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/login");
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  await expect(page.locator(".auth-role")).toHaveCount(7);
  const expectedMenus: Record<string, number> = {
    Admin: 14, Supervisore: 10, Segreteria: 8, Didattica: 10, Amministrazione: 7, Tutor: 6, Studente: 10,
  };
  for (const role of roles) {
    await asRole(page, role);
    const nav = page.getByRole("navigation", { name: role === "Studente" ? "Il mio percorso" : "Navigazione campus" });
    const items = nav.getByRole("link");
    await expect(items).toHaveCount(expectedMenus[role]);
    // Every menu entry opens a module without errors or denial.
    const hrefs = await items.evaluateAll(links => links.map(link => link.getAttribute("href")!));
    for (const href of hrefs) {
      await nav.locator(`a[href="${href}"]`).click();
      await expect(page).toHaveURL(BASE + href);
      await expect(page.getByText("Accesso negato", { exact: true })).toHaveCount(0);
      await expect(page.locator("main")).not.toBeEmpty();
    }
    await shot(page, "V2_" + role + "_Desktop");
  }
  // Permission boundaries: direct URL access outside the role perimeter is denied.
  const denied: [string, string][] = [
    ["Tutor", "/campus/iscrizioni"], ["Tutor", "/campus/permessi"], ["Amministrazione", "/campus/studenti"],
    ["Segreteria", "/campus/permessi"], ["Didattica", "/campus/amministrazione"], ["Supervisore", "/campus/impostazioni"],
    ["Studente", "/campus/dashboard"], ["Studente", "/campus/iscrizioni/demo-002"], ["Admin", "/campus/studente/profilo"],
  ];
  for (const [role, path] of denied) {
    await asRole(page, role, path);
    await expect(page.getByText("Accesso negato", { exact: true }), role + " " + path).toBeVisible();
  }
  // Read-only enrollment for Supervisore: no edit/decision controls.
  await asRole(page, "Supervisore", "/campus/iscrizioni");
  await expect(page.getByRole("button", { name: "Nuova pratica" })).toHaveCount(0);
  await page.goto("/campus/iscrizioni/demo-005");
  await section(page, "Verifica e approvazione");
  await expect(page.getByRole("button", { name: "Simula approvazione" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeDisabled();
  // Unknown route.
  await page.goto("/campus/inesistente");
  await expect(page.getByText(/non trovat|Accesso negato/).first()).toBeVisible();
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V3 · creazione e modifica di uno studente sintetico, visibile ad altri ruoli", async ({ page }) => {
  const g = guard(page);
  await resetAll(page);
  await asRole(page, "Segreteria", "/campus/studenti");
  await page.getByRole("button", { name: "Nuovo studente", exact: true }).click();
  await page.getByLabel("Nome e cognome").fill("Collaudo Sintetico Uno");
  await page.getByLabel("Email", { exact: true }).fill("collaudo.uno@example.test");
  // Real-looking contact data must be refused.
  await page.getByLabel("Telefono demo").fill("+39 333 123 4567");
  await page.getByRole("button", { name: "Aggiungi alla demo" }).click();
  await expect(page.getByRole("alert")).toContainText("numero fittizio");
  await page.getByLabel("Telefono demo").fill("+39 000 000 0101");
  await page.getByLabel("Città").fill("Città di Prova");
  await page.getByRole("button", { name: "Aggiungi alla demo" }).click();
  await expect(page.getByText("Studente demo salvato in questo browser.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Collaudo Sintetico Uno" })).toBeVisible();
  // Edit.
  await page.getByRole("button", { name: "Anagrafica", exact: true }).click();
  await page.getByRole("button", { name: "Modifica studente" }).click();
  await page.getByLabel("Nome e cognome").fill("Collaudo Sintetico Modificato");
  await page.getByLabel("Città").fill("Borgo di Prova");
  await page.getByLabel("Stato").selectOption("Attivo");
  await page.getByRole("button", { name: "Salva modifiche demo" }).click();
  await expect(page.getByRole("heading", { name: "Collaudo Sintetico Modificato" })).toBeVisible();
  await shot(page, "V3_Studente_Modificato_Desktop");
  // Refresh and other role (Admin) see the change.
  await page.reload();
  await page.getByRole("textbox", { name: "Cerca studenti" }).fill("Collaudo Sintetico Modificato");
  await expect(page.getByRole("row").filter({ hasText: "Collaudo Sintetico Modificato" })).toBeVisible();
  await asRole(page, "Admin", "/campus/studenti");
  await page.getByRole("textbox", { name: "Cerca studenti" }).fill("Modificato");
  await expect(page.getByRole("row").filter({ hasText: "Borgo di Prova" })).toBeVisible();
  // Tutor cannot create students.
  await asRole(page, "Tutor", "/campus/studenti");
  await expect(page.getByRole("button", { name: "Nuovo studente", exact: true })).toHaveCount(0);
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V2b · attività Tutor, operatore Admin e ripristino da Impostazioni", async ({ page }) => {
  const g = guard(page);
  await resetAll(page);
  await asRole(page, "Tutor", "/campus/attivita");
  await page.getByLabel("Nota").fill("Nota di collaudo sintetica");
  await page.getByRole("button", { name: "Registra attività demo" }).click();
  await expect(page.getByRole("status")).toContainText("Attività registrata");
  await page.reload();
  await expect(page.getByText("Nota di collaudo sintetica").first()).toBeVisible();
  // Operators: real-looking email refused, synthetic accepted and persisted.
  await asRole(page, "Admin", "/campus/operatori");
  await page.getByLabel("Nome", { exact: true }).fill("Operatore Collaudo");
  await page.getByLabel("Email demo").fill("operatore.collaudo@gmail.com");
  await page.getByRole("button", { name: "Aggiungi operatore demo" }).click();
  await expect(page.getByRole("status")).toContainText("email fittizia");
  await page.getByLabel("Email demo").fill("operatore.collaudo@example.test");
  await page.getByRole("button", { name: "Aggiungi operatore demo" }).click();
  await expect(page.getByRole("status")).toContainText("Operatore aggiunto");
  await page.reload();
  await expect(page.getByText("operatore.collaudo@example.test")).toBeVisible();
  // Settings reset restores fixtures and returns to the role picker.
  await page.goto("/campus/impostazioni");
  page.once("dialog", dialog => dialog.accept());
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Ripristina dati demo" }).click()]);
  await expect(page).toHaveURL(/\/login$/);
  await asRole(page, "Admin", "/campus/operatori");
  await expect(page.getByText("operatore.collaudo@example.test")).toHaveCount(0);
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V4-V9 · nuova iscrizione in dieci sezioni e flusso completo fra cinque ruoli", async ({ page }) => {
  const g = guard(page);
  await resetAll(page);
  await asRole(page, "Segreteria", "/campus/iscrizioni");
  await page.getByRole("button", { name: "Nuova pratica" }).click();
  await expect(page).toHaveURL(/\/campus\/iscrizioni\/demo-[0-9a-f-]{36}$/);
  const url = page.url().replace(BASE, "");
  const id = url.split("/").pop()!;

  // 1 Anagrafica
  await expect(page.locator("#en-section-title")).toHaveText("Anagrafica");
  await field(page, "Profilo anagrafico").selectOption("adulto");
  await field(page, "Esito identità").selectOption("risolta");
  await page.getByRole("button", { name: "Avanti" }).click();
  // 2 Residenza e recapiti
  await expect(page.locator("#en-section-title")).toHaveText("Residenza e recapiti");
  await field(page, "Residenza").selectOption("residenza1");
  await field(page, "Domicilio").selectOption("uguale");
  await field(page, "Recapito personale").selectOption("raggiungibile");
  await page.getByRole("button", { name: "Avanti" }).click();
  // 3 Genitori e tutori (facoltativo per l'adulto: si lascia vuoto)
  await expect(page.locator("#en-section-title")).toHaveText("Genitori e tutori");
  await page.getByRole("button", { name: "Avanti" }).click();
  // 4 Carriera scolastica
  await expect(page.locator("#en-section-title")).toHaveText("Carriera scolastica");
  await page.getByRole("checkbox", { name: "Biennio · Istituto Esempio A" }).check();
  await field(page, "Provenienza delle informazioni").selectOption("documentata");
  await page.getByRole("button", { name: "Avanti" }).click();
  // 5 Percorso JANUS
  await expect(page.locator("#en-section-title")).toHaveText("Percorso JANUS");
  await field(page, "Offerta richiesta").selectOption("digitale");
  await field(page, "Proposta didattica").selectOption("assistito");
  await page.getByRole("button", { name: "Avanti" }).click();
  // 6 Documenti
  await expect(page.locator("#en-section-title")).toHaveText("Documenti");
  await field(page, "Facsimile di identità").selectOption("ricevuto");
  await page.getByRole("button", { name: "Apri facsimile" }).click();
  await expect(page.getByText("FACSIMILE · IDENTITÀ DEMO")).toBeVisible();
  await page.getByRole("button", { name: "Avanti" }).click();
  // 7 Privacy e dichiarazioni
  await expect(page.locator("#en-section-title")).toHaveText("Privacy e dichiarazioni");
  await field(page, "Informativa demo v1").selectOption("consegnata");
  await field(page, "Dichiarazione demo v1").selectOption("acquisita");
  await field(page, "Firmatario sintetico").selectOption("studente");
  await page.getByRole("checkbox", { name: "Uso delle immagini" }).check();
  await page.getByRole("button", { name: "Salva bozza" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bozza salvata" })).toBeVisible();
  await expect(page.getByText("7 di 7 sezioni di compilazione complete")).toBeVisible();
  // Draft survives a reload.
  await page.reload();
  await section(page, "Percorso JANUS");
  await expect(field(page, "Offerta richiesta")).toHaveValue("digitale");
  // 8 Riepilogo → presentazione (V5)
  await section(page, "Riepilogo");
  await expect(page.locator('[data-phase="presentation"] li[data-passed="false"]')).toHaveCount(0);
  await shot(page, "V4_Riepilogo_Desktop");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await expect(page.locator(".en-toolbar .en-status").first()).toHaveText("Presentata");
  await expect(page.getByText("Dati della domanda in sola lettura")).toBeVisible();
  // 9 Verifica: Segreteria avvia e completa le sue verifiche
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  await expect(page.locator(".en-toolbar .en-status").first()).toHaveText("In verifica");
  await page.getByRole("checkbox", { name: "Verifica di Segreteria" }).click();
  await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Verifica facsimile di identità" }).click();
  await expect(page.getByRole("checkbox", { name: "Verifica facsimile di identità" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Valutazione Didattica" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Simula approvazione" })).toHaveCount(0);

  // V6 Didattica
  await asRole(page, "Didattica", url);
  await section(page, "Verifica e approvazione");
  await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Simula approvazione" })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Valutazione Didattica" }).click();
  await expect(page.getByRole("checkbox", { name: "Valutazione Didattica" })).toBeChecked();
  await shot(page, "V6_Didattica_Desktop");

  // V7 Admin
  await asRole(page, "Admin", url);
  await section(page, "Verifica e approvazione");
  await expect(page.locator('[data-phase="approval"] li[data-passed="false"]')).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Valutazione Didattica" })).toBeDisabled();
  await page.getByRole("button", { name: "Simula approvazione" }).click();
  await expect(page.locator(".en-toolbar")).toContainText("Approvata");
  await expect(page.getByText("Approvazione simulata")).toBeVisible();
  await shot(page, "V7_Admin_Approvazione_Desktop");

  // V8 Amministrazione
  await asRole(page, "Amministrazione", url);
  await section(page, "Attivazione");
  await expect(page.getByRole("button", { name: "Simula attivazione" })).toHaveCount(0);
  await field(page, "Condizione economica").selectOption("verificata");
  await expect(page.getByRole("status").filter({ hasText: "Pratica demo aggiornata." })).toBeVisible();
  await shot(page, "V8_Amministrazione_Desktop");

  // V9 Segreteria attiva
  await asRole(page, "Segreteria", url);
  await section(page, "Attivazione");
  await expect(field(page, "Condizione economica")).toBeDisabled();
  await expect(field(page, "Condizione economica")).toHaveValue("verificata");
  await page.getByRole("button", { name: "Simula attivazione" }).click();
  await page.getByRole("button", { name: "Conferma esito demo" }).click();
  await expect(page.locator(".en-form")).toContainText("ATT-" + id);
  await expect(page.locator(".en-toolbar")).toContainText("Attivata · simulazione");
  await shot(page, "V9_Attivazione_Desktop");

  // V11 persistenza dopo refresh e cambio ruolo
  await page.reload();
  await section(page, "Attivazione");
  await expect(page.locator(".en-form")).toContainText("ATT-" + id);
  await asRole(page, "Supervisore", "/campus/iscrizioni");
  await expect(page.locator(".en-summary")).toContainText("Attivate1");
  await page.goto(url);
  await section(page, "Verifica e approvazione");
  for (const label of ["Domanda presentata", "Verifica avviata", "Approvazione simulata", "Condizione economica aggiornata", "Attivazione simulata"])
    await expect(page.locator(".en-history")).toContainText(label);
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V4b · conversione da Orientamento, integrazione e rifiuto", async ({ page }) => {
  const g = guard(page);
  await resetAll(page);
  await asRole(page, "Segreteria", "/campus/iscrizioni");
  await page.getByRole("button", { name: "Converti da Orientamento" }).click();
  await expect(page.getByRole("button", { name: "Converti ORI-DEMO-03" })).toBeDisabled();
  await page.getByRole("button", { name: "Converti ORI-DEMO-01" }).click();
  await expect(page).toHaveURL(/\/campus\/iscrizioni\/demo-/);
  await expect(page.locator(".en-id")).toContainText("ORI-DEMO-01");
  // Integrazione richiesta dalla Segreteria e rifiuto Admin su demo-005.
  await page.goto("/campus/iscrizioni/demo-005");
  await section(page, "Verifica e approvazione");
  await field(page, "Motivo dell’integrazione").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Richiedi integrazione" }).click();
  await expect(page.locator(".en-toolbar .en-status").first()).toHaveText("Integrazione richiesta");
  await asRole(page, "Admin", "/campus/iscrizioni/demo-001");
  await section(page, "Verifica e approvazione");
  await expect(page.getByRole("button", { name: "Simula rifiuto" })).toHaveCount(0);
  // Presentation blocked when requirements are missing.
  await asRole(page, "Segreteria", "/campus/iscrizioni");
  await page.getByRole("button", { name: "Nuova pratica" }).click();
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await expect(page.getByRole("alert")).toContainText("Completa i requisiti di presentazione");
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V10-V11 · portale Studente e persistenza delle modifiche di Segreteria", async ({ page }) => {
  const g = guard(page);
  await resetAll(page);
  await asRole(page, "Studente");
  await expect(page.getByRole("heading", { name: /^Ciao,/ })).toBeVisible();
  const name = (await page.getByRole("heading", { name: /^Ciao,/ }).textContent())!;
  for (const [path, heading] of [["profilo", "Il mio profilo"], ["materie", "Materie"], ["avanzamento", "Avanzamento"],
    ["comunicazioni", "Comunicazioni"], ["piano-studi", "Piano di studi"], ["calendario", "Calendario"],
    ["documenti", "Documenti"], ["esami", "Esami"], ["il-mio-tutor", "Il mio tutor"]]) {
    await page.goto("/campus/studente/" + path);
    await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
  }
  await page.goto("/campus/studente/profilo");
  await shot(page, "V10_Studente_Profilo_Desktop");
  // Segreteria edits the student's own record; the portal reflects it.
  await asRole(page, "Segreteria", "/campus/studenti");
  await page.getByRole("textbox", { name: "Cerca studenti" }).fill("ST-001");
  await page.getByRole("row").filter({ hasText: "ST-001" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "Anagrafica", exact: true }).click();
  await page.getByRole("button", { name: "Modifica studente" }).click();
  await page.getByLabel("Città").fill("Città Collaudo");
  await page.getByRole("button", { name: "Salva modifiche demo" }).click();
  await expect(page.getByText("Città Collaudo").first()).toBeVisible();
  await asRole(page, "Studente", "/campus/studente/profilo");
  await expect(page.getByText("Città Collaudo").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Città Collaudo").first()).toBeVisible();
  await page.goto("/campus/studente");
  await expect(page.getByRole("heading", { name })).toBeVisible();
  expect(g.errors).toEqual([]);
  expect(g.outbound).toEqual([]);
});

test("V12 · ripristino dei dati demo", async ({ page }) => {
  await resetAll(page);
  await asRole(page, "Segreteria", "/campus/studenti");
  await page.getByRole("button", { name: "Nuovo studente", exact: true }).click();
  const name = await page.getByLabel("Nome e cognome").inputValue();
  await page.getByRole("button", { name: "Aggiungi alla demo" }).click();
  await expect(page.getByText("Studente demo salvato in questo browser.")).toBeVisible();
  await page.goto("/campus/iscrizioni");
  await page.getByRole("button", { name: "Nuova pratica" }).click();
  await field(page, "Profilo anagrafico").selectOption("minore");
  await page.getByRole("button", { name: "Salva bozza" }).click();
  const draft = page.url().replace(BASE, "");
  // Modular reset of enrollments only.
  await page.goto("/campus/iscrizioni");
  await expect(page.locator(".en-summary")).toContainText("Totale pratiche6");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Ripristina le pratiche demo" }).click();
  await expect(page.locator(".en-summary")).toContainText("Totale pratiche5");
  // Global reset from the role picker.
  await page.evaluate(() => localStorage.setItem("janus.altro-ambiente", "sentinella"));
  await page.goto("/login");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Azzera i dati demo" }).click();
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("janus.demo-online.v1.")))).toBe(true);
  await resetAll(page);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("janus.demo-online.v1.")))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("janus.altro-ambiente"))).toBe("sentinella");
  await asRole(page, "Segreteria", "/campus/studenti");
  await page.getByRole("textbox", { name: "Cerca studenti" }).fill(name);
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  await page.goto(draft);
  await expect(page.getByRole("heading", { name: "Pratica demo non disponibile" })).toBeVisible();
});

test("V13-V14 · form Orientamento bloccato e nessuna richiesta operativa", async ({ page }) => {
  const g = guard(page);
  await page.goto("/");
  await expect(page.locator("#nome")).toBeVisible();
  await page.goto("/orientamento");
  await page.locator("#nome").fill("Nome di prova");
  await page.locator("#cognome").fill("Cognome di prova");
  await page.locator("#email").fill("orientamento@example.test");
  await page.locator("#telefono").fill("+39 000 000 0000");
  await page.getByRole("button", { name: "Continua" }).click();
  await page.getByRole("button", { name: "Continua" }).click();
  await page.getByRole("checkbox", { name: /Ho letto/ }).check();
  await page.getByRole("button", { name: "Invia richiesta demo" }).click();
  await expect(page.getByRole("alert")).toContainText("Invio disattivato");
  await shot(page, "V13_Orientamento_Bloccato_Desktop");
  // Navigate every role once more while watching the network.
  for (const role of roles) await asRole(page, role);
  expect(g.outbound).toEqual([]);
  expect(g.errors).toEqual([]);
});

for (const device of [{ name: "Smartphone", width: 390, height: 844 }, { name: "Desktop", width: 1440, height: 1000 }]) {
  test(`V15-V16 · responsive ${device.name}: menu, overflow, pulsanti e link`, async ({ page }) => {
    const g = guard(page);
    await page.setViewportSize({ width: device.width, height: device.height });
    const broken: string[] = [];
    for (const role of roles) {
      await asRole(page, role);
      const mobile = device.width < 800;
      if (mobile) {
        await page.getByRole("button", { name: "Apri menu" }).click();
        await expect(page.getByRole("navigation", { name: /mobile/ })).toBeVisible();
      }
      const nav = page.getByRole("navigation", {
        name: role === "Studente" ? (mobile ? "Il mio percorso mobile" : "Il mio percorso") : (mobile ? "Navigazione campus mobile" : "Navigazione campus"),
      });
      const hrefs = await nav.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href")!));
      expect(hrefs.length, role).toBeGreaterThan(5);
      for (const href of hrefs) {
        await page.goto(href);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overflow > 0) broken.push(`${role} ${href} overflow ${overflow}px`);
        // Internal links must resolve to known routes.
        const links = await page.locator("main a[href^='/']").evaluateAll(as => as.map(a => a.getAttribute("href")!));
        for (const link of links) if (!/^\/(campus\/[a-z0-9/-]+|login|orientamento|#.*)?$/.test(link)) broken.push(`${role} ${href} link ${link}`);
        // Buttons must have an accessible name.
        const unnamed = await page.locator("button:visible").evaluateAll(bs => bs.filter(b =>
          !(b.textContent?.trim() || b.getAttribute("aria-label") || b.getAttribute("title"))).length);
        if (unnamed) broken.push(`${role} ${href} ${unnamed} pulsanti senza nome`);
      }
      await page.goto(role === "Studente" ? "/campus/studente" : "/campus/dashboard");
      await shot(page, `V15_${role}_${device.name}`);
    }
    // Enrollment detail on this viewport.
    await asRole(page, "Segreteria", "/campus/iscrizioni/demo-002");
    if (device.width < 800) {
      await page.locator(".en-mobile-toggle").click();
      await expect(page.getByRole("navigation", { name: "Sezioni della pratica" }).getByRole("button", { name: /Riepilogo$/ })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await shot(page, `V15_Iscrizione_${device.name}`);
    await page.goto("/login");
    await shot(page, `V15_Login_${device.name}`);
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(broken).toEqual([]);
    expect(g.errors).toEqual([]);
    expect(g.outbound).toEqual([]);
  });
}
