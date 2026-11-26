import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Page } from "@playwright/test";

const roles = ["Admin", "Supervisore", "Segreteria", "Didattica", "Amministrazione", "Tutor", "Studente"];
const application = "/campus/iscrizioni/demo-002";

async function selectRole(page: Page, role: string, path?: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: role, exact: true }).click();
  await expect(page).toHaveURL(role === "Studente" ? /\/campus\/studente$/ : /\/campus\/dashboard$/);
  if (path) await page.goto(path);
}

async function section(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Sezioni della pratica" }).getByRole("button", { name: new RegExp(name + "$") }).last().click();
  await expect(page.locator("#en-section-title")).toHaveText(name);
}

async function screenshot(page: Page, name: string) {
  const path = process.env.JANUS_DEMO_SCREENSHOTS;
  if (path) await page.screenshot({ path: join(path, name + ".png"), animations: "disabled", fullPage: true });
}

for (const width of [1440, 390]) {
  test(`sette ruoli senza credenziali e layout a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Scegli un ruolo" })).toBeVisible();
    await expect(page.locator("#login-email, #login-password")).toHaveCount(0);
    await expect(page.locator(".auth-role")).toHaveCount(7);
    await screenshot(page, width === 390 ? "JANUS_Demo_Ruoli_Smartphone" : "JANUS_Demo_Ruoli_Desktop");
    for (const role of roles) {
      await expect(page.getByRole("button", { name: role, exact: true })).toBeVisible();
      await page.getByRole("button", { name: role, exact: true }).click();
      await expect(page.locator("[data-portal]")).toHaveAttribute("data-portal", role === "Studente" ? "studente" : "azienda");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (role === "Admin" && width === 1440) await screenshot(page, "JANUS_Demo_Admin_Desktop");
      if (role === "Studente" && width === 390) await screenshot(page, "JANUS_Demo_Studente_Smartphone");
      await page.reload();
      await expect(page.locator("[data-portal]")).toBeVisible();
      await page.getByRole("button", { name: "Cambia ruolo", exact: true }).click();
      await expect(page).toHaveURL(/\/login$/);
    }
  });
}

test("studente sintetico, bozza persistente e reset isolato", async ({ page }) => {
  await selectRole(page, "Segreteria", "/campus/studenti");
  await page.getByRole("button", { name: "Nuovo studente", exact: true }).click();
  const name = await page.getByLabel("Nome e cognome").inputValue();
  await page.getByLabel("Email", { exact: true }).fill("probe@janus.invalid.com");
  await page.getByRole("button", { name: "Aggiungi alla demo" }).click();
  await expect(page.getByRole("alert")).toContainText("email fittizia");
  await page.getByLabel("Email", { exact: true }).fill("studente-prova@example.test");
  await page.getByRole("button", { name: "Aggiungi alla demo" }).click();
  await expect(page.getByText("Studente demo salvato in questo browser.")).toBeVisible();
  await page.reload();
  await page.getByRole("textbox", { name: "Cerca studenti" }).fill(name);
  await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();

  await page.goto("/campus/iscrizioni");
  await page.getByRole("button", { name: "Nuova pratica" }).click();
  await page.getByLabel("Profilo anagrafico").selectOption("adulto");
  await page.getByRole("button", { name: "Salva bozza" }).click();
  await expect(page.getByRole("status")).toContainText("Bozza salvata");
  const draft = page.url();
  await selectRole(page, "Admin", draft);
  await expect(page.getByLabel("Profilo anagrafico")).toHaveValue("adulto");
  await expect(page.getByLabel("Profilo anagrafico")).toBeDisabled();
  await page.evaluate(() => localStorage.setItem("janus.other-environment", "sentinella"));
  await page.goto("/login");
  page.once("dialog", dialog => dialog.accept());
  // The reset reloads /login: wait for that navigation before reading storage.
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Azzera i dati demo" }).click()]);
  await expect(page.getByRole("heading", { name: "Scegli un ruolo" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("janus.demo-online.v1.")))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("janus.other-environment"))).toBe("sentinella");
  await selectRole(page, "Admin", draft);
  await expect(page.getByRole("heading", { name: "Pratica demo non disponibile" })).toBeVisible();
});

test("passaggio pratica fra Segreteria, Didattica, Admin e Amministrazione", async ({ page }) => {
  await selectRole(page, "Segreteria", application);
  await section(page, "Riepilogo");
  await page.getByRole("button", { name: "Presenta la domanda" }).click();
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Avvia la verifica" }).click();
  await page.getByRole("checkbox", { name: "Verifica di Segreteria" }).click();
  await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Verifica facsimile di identità" }).click();
  await expect(page.getByRole("checkbox", { name: "Verifica facsimile di identità" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Valutazione Didattica" })).toBeDisabled();

  await selectRole(page, "Didattica", application);
  await section(page, "Verifica e approvazione");
  await expect(page.getByRole("checkbox", { name: "Verifica di Segreteria" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Valutazione Didattica" }).click();
  await expect(page.getByRole("checkbox", { name: "Valutazione Didattica" })).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "Pratica demo aggiornata." })).toBeVisible();
  await selectRole(page, "Admin", application);
  await section(page, "Verifica e approvazione");
  await page.getByRole("button", { name: "Simula approvazione" }).click();
  await expect(page.locator(".en-toolbar")).toContainText("Approvata");
  await screenshot(page, "JANUS_Demo_Iscrizione_Desktop");

  await selectRole(page, "Amministrazione", application);
  await section(page, "Attivazione");
  await expect(page.getByRole("button", { name: "Simula attivazione" })).toHaveCount(0);
  await page.getByLabel("Condizione economica").selectOption("verificata");
  await expect(page.getByRole("status").filter({ hasText: "Pratica demo aggiornata." })).toBeVisible();
  await selectRole(page, "Segreteria", application);
  await section(page, "Attivazione");
  await expect(page.getByLabel("Condizione economica")).toBeDisabled();
  await page.getByRole("button", { name: "Simula attivazione" }).click();
  await page.getByRole("button", { name: "Conferma esito demo" }).click();
  await expect(page.locator(".en-form")).toContainText("ATT-demo-002");
  await page.reload();
  await section(page, "Attivazione");
  await expect(page.locator(".en-form")).toContainText("ATT-demo-002");
});

test("nessuna richiesta operativa, token o accesso a ruoli fuori perimetro", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    if (new URL(request.url()).origin === "http://127.0.0.1:4273" && request.method() === "GET" &&
        !["fetch", "xhr"].includes(request.resourceType())) return route.continue();
    requests.push(request.url());
    return route.abort();
  });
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
  await selectRole(page, "Studente", application);
  await expect(page.getByText("Accesso negato", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(["janus.demo-online.v1.role"]);
  expect(requests).toEqual([]);
  const headers = readFileSync("dist-demo-online/_headers", "utf8");
  expect(headers).toContain("connect-src 'none'");
  expect(headers).toContain("form-action 'none'");
});
