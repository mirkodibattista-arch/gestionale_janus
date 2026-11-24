import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const index = "/campus/iscrizioni";
const sections = [
  "Anagrafica", "Residenza e recapiti", "Genitori e tutori", "Carriera scolastica",
  "Percorso JANUS", "Documenti", "Privacy e dichiarazioni", "Riepilogo",
  "Verifica e approvazione", "Attivazione",
];

async function login(page: Page, role = "segreteria") {
  await page.goto("/login");
  const accounts = page.locator(".auth-accounts");
  const roleName = role.charAt(0).toUpperCase() + role.slice(1);
  const account = accounts.getByRole("listitem", { includeHidden: true }).filter({
    has: page.getByText(roleName, { exact: true }),
  });
  const email = (await account.locator("code").textContent())?.trim();
  const password = (await accounts.locator("p code").textContent())?.trim();
  if (!email || !password) throw new Error("Dati del login demo non disponibili.");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await page.locator(".auth-card form").getByRole("button", { name: "Accedi al campus", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function section(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Sezioni della pratica" });
  const toggle = nav.locator(".en-mobile-toggle");
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await nav.getByRole("button", { name: new RegExp(name + "$") }).last().click();
  await expect(page.locator("#en-section-title")).toHaveText(name);
}

async function goBackToIndex(page: Page) {
  await page.getByRole("link", { name: "Tutte le pratiche", exact: true }).click();
  await expect(page).toHaveURL(/\/campus\/iscrizioni$/);
}

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`Segreteria: dieci sezioni, salvataggio e navigazione a ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const external: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request();
      if (new URL(request.url()).hostname === "127.0.0.1" && request.method() === "GET") return route.continue();
      external.push(request.method() + " " + request.url());
      return route.abort();
    });
    await login(page);
    if (viewport.width < 760) {
      await page.getByRole("button", { name: "Apri menu" }).click();
      await page.locator('.mobile-dash-menu a[href="/campus/iscrizioni"]').click();
    } else {
      await page.locator('.dash-sidebar a[href="/campus/iscrizioni"]').click();
    }
    await expect(page.getByRole("heading", { name: "Pratiche di iscrizione" })).toBeVisible();
    await page.getByRole("button", { name: "Nuova pratica" }).click();
    const detail = page.url();
    await expect(page).toHaveURL(/\/campus\/iscrizioni\/demo-[0-9a-f-]+$/);
    await page.getByLabel("Profilo anagrafico").selectOption("adulto");
    await expect(page.getByText("Modifiche da salvare")).toBeVisible();
    await page.getByRole("button", { name: "Salva bozza" }).click();
    await expect(page.getByRole("status")).toContainText("Bozza salvata");
    await page.reload();
    await expect(page.getByLabel("Profilo anagrafico")).toHaveValue("adulto");
    for (const name of sections) {
      await expect(page.locator("#en-section-title")).toHaveText(name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (name !== "Attivazione") {
        await page.getByRole("button", { name: "Avanti", exact: true }).focus();
        await page.keyboard.press("Enter");
        await expect(page.locator("#en-section-title")).toBeFocused();
      }
    }
    await section(page, "Riepilogo");
    await page.getByRole("button", { name: "Presenta la domanda" }).click();
    await expect(page.getByRole("alert")).toContainText("requisiti di presentazione");
    await page.getByRole("button", { name: "Vai alla sezione" }).first().click();
    await expect(page.locator("#en-section-title")).toHaveText("Residenza e recapiti");
    await goBackToIndex(page);
    await page.goBack();
    await expect(page).toHaveURL(detail);
    await page.goForward();
    await expect(page).toHaveURL(/\/campus\/iscrizioni$/);
    await page.goto(index + "/demo-fff");
    await expect(page.getByRole("heading", { name: "Pratica demo non disponibile" })).toBeVisible();
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  });
}

test("conversione con origine, integrazione, nuova revisione e rifiuto", async ({ page }) => {
  await login(page);
  await page.goto(index);
  await page.getByRole("button", { name: "Converti da Orientamento" }).click();
  await expect(page.getByRole("button", { name: "Converti ORI-DEMO-03" })).toBeDisabled();
  await page.getByRole("button", { name: "Converti ORI-DEMO-01" }).click();
  const detail = page.url();
  await expect(page.getByText(/Origine ORI-DEMO-01/)).toBeVisible();
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  await page.getByRole("button", { name: "Simula approvazione" }).click();
  await expect(page.getByRole("alert")).toContainText("requisiti di approvazione");
  await page.getByLabel("Motivo per integrazione o rifiuto").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Richiedi integrazione" }).click();
  await expect(page.locator(".en-toolbar .en-status")).toHaveText("Integrazione richiesta");
  await section(page, "Documenti");
  await page.getByLabel("Facsimile di identità").selectOption("ricevuto");
  await page.getByRole("button", { name: "Apri facsimile" }).click();
  await expect(page.getByText("FACSIMILE · IDENTITÀ DEMO")).toBeVisible();
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Ripresenta la domanda" }).click();
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  await page.getByLabel("Motivo per integrazione o rifiuto").selectOption({ index: 2 });
  await page.getByRole("button", { name: "Simula rifiuto" }).click();
  await expect(page.locator(".en-toolbar .en-status")).toHaveText("Respinta");
  await expect(page.locator(".en-history")).toContainText("Revisione 2");
  await goBackToIndex(page);
  await page.getByRole("button", { name: "Converti da Orientamento" }).click();
  const converted = page.getByRole("listitem").filter({ hasText: "ORI-DEMO-01" });
  await expect(converted).toContainText("Già convertita");
  await converted.getByRole("link", { name: "Apri pratica" }).click();
  await expect(page).toHaveURL(detail);
  await expect(page.locator(".en-toolbar .en-status")).toHaveText("Respinta");
});

test("approvazione e attivazione simulata lasciano invariata l’anagrafica demo", async ({ page }) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).hostname === "127.0.0.1" && request.method() === "GET") return route.continue();
    unexpected.push(request.url());
    return route.abort();
  });
  await login(page);
  await page.goto("/campus/studenti");
  const studentRows = page.locator("tbody tr");
  await expect(studentRows.first()).toBeVisible();
  const students = await studentRows.allTextContents();
  await page.goto(index + "/demo-002");
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  await page.getByRole("checkbox", { name: "Verifica di Segreteria" }).check();
  await page.getByRole("checkbox", { name: "Valutazione Didattica" }).check();
  await page.getByRole("checkbox", { name: "Verifica facsimile di identità" }).check();
  await page.getByRole("button", { name: "Simula approvazione" }).click();
  await expect(page.locator(".en-toolbar")).toContainText("Approvata");
  await section(page, "Attivazione");
  await expect(page.locator(".en-toolbar")).toContainText("Attivazione sospesa");
  await page.getByRole("button", { name: "Simula attivazione" }).click();
  await page.getByRole("button", { name: "Conferma esito demo" }).click();
  await expect(page.getByRole("alert")).toContainText("sospesa");
  await page.getByLabel("Condizione economica").selectOption("verificata");
  await page.getByRole("button", { name: "Simula attivazione" }).click();
  await page.getByRole("button", { name: "Conferma esito demo" }).click();
  await expect(page.locator(".en-form")).toContainText("ATT-demo-002");
  await expect(page.getByRole("button", { name: "Simula attivazione" })).toHaveCount(0);
  await page.goto("/campus/studenti");
  await expect(studentRows.first()).toBeVisible();
  expect(await studentRows.allTextContents()).toEqual(students);
  expect(unexpected).toEqual([]);
});

test("gli accessi diretti rispettano sessione, ruolo e portale", async ({ page }) => {
  await page.goto(index + "/demo-001");
  await expect(page.getByRole("heading", { name: "Accedi a JANUS" })).toBeVisible();
  await login(page, "supervisore");
  for (const path of [index, index + "/demo-001"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Accesso negato" })).toBeVisible();
  }
  await page.goto("/campus/dashboard");
  await expect(page.locator(".account-context")).toContainText("Supervisore");
});

test("una configurazione mancante blocca la presentazione e indica la sezione da completare", async ({ page }) => {
  await login(page);
  await page.goto(index + "/demo-002");
  await section(page, "Percorso JANUS");
  await page.getByLabel("Offerta richiesta").selectOption("da_confermare");
  await section(page, "Riepilogo");
  const row = page.locator('[data-rule="PRE-03"]');
  await expect(row).toContainText("PRE-03 · v1 · Non configurato");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await expect(page.getByRole("alert")).toContainText("presentazione");
  await row.getByRole("button", { name: "Vai alla sezione" }).click();
  await expect(page.locator("#en-section-title")).toBeFocused();
  await expect(page.getByLabel("Offerta richiesta")).toHaveValue("da_confermare");
  await page.getByRole("button", { name: "Salva bozza" }).click();
  await page.reload();
  await section(page, "Percorso JANUS");
  await expect(page.getByLabel("Offerta richiesta")).toHaveValue("da_confermare");
});

test("il profilo con dilazione sblocca l’attivazione senza registrare un pagamento", async ({ page }) => {
  await login(page);
  await page.goto(index + "/demo-002");
  await section(page, "Percorso JANUS");
  await page.getByLabel("Offerta richiesta").selectOption("differito");
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await expect(page.getByText(/Profilo della revisione DEMO-DIFFERITO/)).toBeVisible();
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  for (const name of ["Verifica di Segreteria", "Valutazione Didattica", "Verifica facsimile di identità"]) {
    await page.getByRole("checkbox", { name }).check();
  }
  await page.getByRole("button", { name: "Simula approvazione" }).click();
  await section(page, "Attivazione");
  await expect(page.locator('[data-rule="ATT-05"]')).toContainText("Da completare");
  await page.getByLabel("Accordo di dilazione demo").selectOption("verified");
  await expect(page.locator('[data-rule="ATT-04"]')).toContainText("Non applicabile");
  await expect(page.locator('[data-rule="ATT-05"]')).toContainText("Nessun incasso registrato");
  await page.getByRole("button", { name: "Simula attivazione" }).click();
  await page.getByRole("button", { name: "Conferma esito demo" }).click();
  await expect(page.locator(".en-form")).toContainText("ATT-demo-002");
});

test("anteprime delle tre checklist su desktop e smartphone", async ({ page }) => {
  await login(page);
  await page.goto(index + "/demo-001");
  const directory = process.env.JANUS_ENROLLMENT_SCREENSHOTS;
  for (const { format, width, height } of [
    { format: "Desktop", width: 1440, height: 1000 }, { format: "Smartphone", width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height });
    for (const [name, phase, count] of [
      ["Riepilogo", "Presentazione", 6], ["Verifica e approvazione", "Approvazione", 6], ["Attivazione", "Attivazione", 8],
    ] as const) {
      await section(page, name);
      await expect(page.getByRole("heading", { name: "Checklist di " + phase.toLowerCase() })).toBeVisible();
      await expect(page.locator(".en-checklist [data-rule]")).toHaveCount(count);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (directory) await page.screenshot({ path: join(directory, `JANUS_Validazioni_${phase}_${format}.png`), fullPage: true, animations: "disabled" });
    }
  }
});

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`Admin: menu, dieci sezioni e decisioni con permessi separati a ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const unexpected: string[] = [];
    await page.route("**/*", route => {
      const request = route.request();
      if (new URL(request.url()).hostname === "127.0.0.1" && request.method() === "GET" &&
          !["fetch", "xhr"].includes(request.resourceType())) return route.continue();
      unexpected.push(request.url());
      return route.abort();
    });
    await login(page, "admin");
    await expect(page.locator(".account-context")).toContainText("Admin");
    const mobile = viewport.width < 760;
    if (mobile) await page.getByRole("button", { name: "Apri menu" }).click();
    await page.locator(`${mobile ? ".mobile-dash-menu" : ".dash-sidebar"} a[href="/campus/iscrizioni"]`).click();
    await expect(page).toHaveURL(/\/campus\/iscrizioni$/);
    for (const name of ["Nuova pratica", "Converti da Orientamento", "Ripristina i dati demo"])
      await expect(page.getByRole("button", { name })).toHaveCount(0);
    const screenshots = process.env.JANUS_ENROLLMENT_SCREENSHOTS;
    const suffix = mobile ? "Smartphone" : "Desktop";
    if (screenshots) await page.screenshot({ path: join(screenshots, `JANUS_Admin_Iscrizioni_${suffix}.png`), fullPage: true, animations: "disabled" });

    await page.locator('a[href="/campus/iscrizioni/demo-005"]').click();
    await expect(page.getByLabel("Profilo anagrafico")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Salva bozza" })).toHaveCount(0);
    for (const name of sections) {
      await section(page, name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const counts: Record<string, number> = { Riepilogo: 6, "Verifica e approvazione": 6, Attivazione: 8 };
      const count = counts[name];
      if (count) await expect(page.locator(".en-checklist [data-rule]")).toHaveCount(count);
    }
    await section(page, "Verifica e approvazione");
    await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Richiedi integrazione" })).toHaveCount(0);
    if (screenshots) await page.screenshot({ path: join(screenshots, `JANUS_Admin_Iscrizioni_Checklist_${suffix}.png`), fullPage: true, animations: "disabled" });
    if (mobile) {
      await page.getByLabel("Motivo del rifiuto").selectOption({ index: 1 });
      await page.getByRole("button", { name: "Simula rifiuto" }).click();
      await expect(page.locator(".en-toolbar")).toContainText("Respinta");
    } else {
      await page.getByRole("button", { name: "Simula approvazione" }).click();
      await expect(page.locator(".en-toolbar")).toContainText("Approvata");
      await section(page, "Attivazione");
      await expect(page.getByLabel("Condizione economica")).toBeDisabled();
      await expect(page.getByRole("button", { name: "Simula attivazione" })).toHaveCount(0);
    }

    await page.getByRole("button", { name: "Esci" }).click();
    await login(page);
    await page.goto(index + "/demo-005");
    await section(page, "Verifica e approvazione");
    await expect(page.getByText("Decisione · Admin · Revisione 1")).toBeVisible();
    await expect(page.locator(".en-toolbar")).toContainText(mobile ? "Respinta" : "Approvata");
    if (!mobile) {
      await section(page, "Attivazione");
      await page.getByLabel("Condizione economica").selectOption("verificata");
      await page.getByRole("button", { name: "Simula attivazione" }).click();
      await page.getByRole("button", { name: "Conferma esito demo" }).click();
      await expect(page.locator(".en-form")).toContainText("ATT-demo-005");
    }
    expect(unexpected).toEqual([]);
  });
}
