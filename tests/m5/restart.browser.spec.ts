import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("anagrafica e iscrizione dopo il riavvio dei servizi",async({page,browserName})=>{
  const accounts:{email:string;password:string}[]=JSON.parse(await readFile(process.env.JANUS_M5_ACCESS_FILE!,"utf8"));
  const account=accounts.find(x=>x.email.startsWith("segreteria@"))!;
  await page.goto("/login");
  await page.locator("#login-email").fill(account.email);
  await page.locator("#login-password").fill(account.password);
  await page.locator(".auth-submit").click();
  await expect(page.locator(".account-context b")).toHaveText("Segreteria");
  await page.goto("/campus/studenti");
  await page.getByLabel("Cerca studente").fill("SINT-POS-"+browserName.toUpperCase());
  const area=page.getByRole("region",{name:"Anagrafica persistente"});
  await expect(area.locator("summary")).toHaveCount(1);
  await area.locator("summary").click();
  await expect(area.getByRole("list",{name:"Iscrizioni associate"}).locator("li")).toHaveCount(1);
});
