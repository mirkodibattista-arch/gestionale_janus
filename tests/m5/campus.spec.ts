import { readFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

type Account = {email:string;password:string};
const office=async (page:Page)=>page.locator(".account-context b");
const scope=(page:Page,name:string)=>page.getByRole("form",{name,exact:true});
const section=(page:Page,name:string)=>page.getByRole("navigation",{name:"Dieci sezioni delle iscrizioni"})
  .getByRole("button",{name,exact:true}).click();
const btn=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
function date(inDays:number) {
  const d=new Date();d.setDate(d.getDate()+inDays);return d.toISOString().slice(0,10);
}
async function login(page:Page,alias:string,role:string,target="/campus/dashboard") {
  const accounts:Account[]=JSON.parse(await readFile(process.env.JANUS_M5_ACCESS_FILE!,"utf8"));
  const account=accounts.find(x=>x.email.startsWith(alias+"@"))!;
  const logout=btn(page,"Esci");
  if(await logout.isVisible()) {
    await logout.click();
    await expect(page).toHaveURL(/\/login$/);
  } else await page.goto("/login");
  await page.locator("#login-email").fill(account.email);
  await page.locator("#login-password").fill(account.password);
  await page.locator(".auth-submit").click();
  await expect(await office(page)).toHaveText(role);
  if(target!=="/campus/dashboard") await page.goto(target);
}
async function evidence(page:Page,kind:string,ref?:string,req?:string) {
  const form=scope(page,"Evidenze della revisione");
  await form.getByLabel("Tipo evidenza").selectOption(kind);
  if(req) await form.getByLabel("Requisito").selectOption(req);
  if(ref) await form.getByLabel(kind==="identita"?"Identificativo forte sintetico":"Riferimento evidenza").fill(ref);
  await form.getByRole("button",{name:"Registra evidenza"}).click();
  await expect(page.getByText("Evidenza registrata.",{exact:true})).toBeVisible();
  await expect(page.getByRole("list",{name:"Evidenze registrate"}).getByText(new RegExp("^"+kind))).toBeVisible();
}
async function capture(page:Page,info:TestInfo,name:string) {
  await page.screenshot({path:info.outputPath(name+".png"),fullPage:true});
}
async function prepare(page:Page,info:TestInfo,name:string,code:string,convert:boolean) {
  await login(page,"segreteria","Segreteria");
  if(convert) {
    await btn(page,"Richieste di Orientamento").click();
    await page.getByLabel("Cerca in Orientamento").fill("M1-5");
    const source=page.getByRole("listitem").filter({hasText:"M1-5 Sintetico"});
    await expect(source).toBeVisible();
    const convertButton=source.getByRole("button",{name:"Converti richiesta",exact:true});
    if(await convertButton.isVisible()) await convertButton.click();
    else await source.getByRole("link",{name:"Apri pratica",exact:true}).click();
  } else await btn(page,"Nuova pratica").click();
  await expect(page).toHaveURL(/\/campus\/iscrizioni\/[a-f0-9-]+$/);
  const quest=new URL(page.url()).pathname;
  const form=scope(page,"Dati della bozza");
  await form.getByLabel("Nome",{exact:true}).fill(name);
  await form.getByLabel("Cognome",{exact:true}).fill("SINT-CAMPUS");
  await form.getByLabel("Data di nascita").fill("1995-01-01");
  await form.getByLabel("Email studente").fill("studente@example.test");
  await form.getByLabel("Comune di residenza").fill("SINT-COMUNE");
  await form.getByLabel("Provincia di residenza").fill("RM");
  await form.getByRole("button",{name:"Salva bozza"}).click();
  await expect(page.getByText("Bozza salvata sul server.",{exact:true})).toBeVisible();
  await page.reload();
  await expect(form.getByLabel("Nome",{exact:true})).toHaveValue(name);
  expect(await page.evaluate(()=>Object.values(localStorage).join("|"))).not.toContain(name);
  await btn(page,"Congela revisione").click();
  await expect(page.getByText(/Origine.*Revisione 1/)).toBeVisible();
  await section(page,"Percorso JANUS");
  await page.getByLabel("Offerta formativa").selectOption({index:1});
  await page.getByLabel("Classe 1",{exact:true}).check();
  await btn(page,"Collega offerta").click();
  await expect(page.getByText(/Classi 1/)).toBeVisible();
  await section(page,"Documenti");
  await evidence(page,"recapito");
  await evidence(page,"dichiarazione","SINT-INFORMATIVA","DIC");
  await btn(page,"Presenta pratica").click();
  await expect(btn(page,"Avvia verifica")).toBeVisible();
  await section(page,"Riepilogo");
  await expect(page.getByRole("region",{name:"Checklist PRE"}).locator("[data-rule]")).toHaveCount(6);
  await btn(page,"Avvia verifica").click();
  await expect(page.locator(".en-status")).toHaveText("In verifica");
  await section(page,"Documenti");
  await evidence(page,"segreteria");
  await evidence(page,"identita",code);
  await evidence(page,"documento","SINT-FACSIMILE","ID");
  if(convert) await capture(page,info,"segreteria");
  await login(page,"admin","Admin",quest);
  await section(page,"Verifica e approvazione");
  await page.getByLabel("Operatore Didattica").selectOption({label:"didattica@janus-local.test"});
  await btn(page,"Assegna Didattica").click();
  await expect(page.getByText("Operazione confermata dal server.")).toBeVisible();
  await btn(page,"Approva pratica").click();
  await expect(page.locator(".en-status")).toHaveText("Approvata");
  await expect(page.getByRole("region",{name:"Checklist APP"}).locator("[data-rule]")).toHaveCount(6);
  await btn(page,"Registra riconciliazione").click();
  await expect(page.getByText("Operazione confermata dal server.")).toBeVisible();
  for(const alias of ["amministrazione","verifica"]) {
    await page.getByLabel("Operatore economico").selectOption({label:alias+"@janus-local.test"});
    await btn(page,"Assegna Amministrazione").click();
    await expect(page.getByText("Operazione confermata dal server.")).toBeVisible();
  }
  if(convert) await capture(page,info,"admin");
  await login(page,"didattica","Didattica",quest);
  await section(page,"Carriera scolastica");
  await page.getByLabel("Scadenza riscontro").fill(date(5)+"T12:00");
  await btn(page,"Verifica prerequisito").click();
  await expect(page.getByText("Operazione confermata dal server.")).toBeVisible();
  await login(page,"amministrazione","Amministrazione",quest);
  await section(page,"Verifica e approvazione");
  await expect(page.getByText(/Tariffa Gold v1/)).toBeVisible();
  await page.getByLabel("Scadenza rata 1").fill(date(8));
  await btn(page,"Prepara condizioni").click();
  await btn(page,"Conferma condizioni").click();
  await expect(btn(page,"Registra riscontro contratto")).toBeVisible();
  await btn(page,"Registra riscontro contratto").click();
  await expect(page.locator("[data-rule=ATT-03]")).toContainText("superata");
  await page.getByLabel("Incasso in centesimi").fill("20000");
  await page.getByLabel("Riferimento univoco incasso").fill("SINT-INCASSO-"+name);
  await btn(page,"Registra incasso").click();
  await expect(page.getByRole("list",{name:"Movimenti economici"})).toContainText("In attesa di verifica");
  await expect(page.getByRole("button",{name:/Verifica incasso/})).toHaveCount(0);
  return quest;
}

test("percorso persistente, recupero, attivazione e anagrafica",async({page,browserName},info)=>{
  const name="SINT-POS-"+browserName.toUpperCase();
  const code="SINT-"+(browserName==="chromium"?"555000000001":"555000000002");
  const quest=await prepare(page,info,name,code,browserName==="chromium");
  await login(page,"verifica","Amministrazione",quest);
  await section(page,"Verifica e approvazione");
  await btn(page,"Verifica incasso SINT-INCASSO-"+name).click();
  await expect(page.getByText("Incasso verificato dal secondo operatore.")).toBeVisible();
  await login(page,"segreteria","Segreteria",quest);
  await section(page,"Attivazione");
  await btn(page,"Valuta otto regole ATT").click();
  const rules=page.getByRole("region",{name:"Checklist ATT"});
  await expect(rules.locator("[data-rule]")).toHaveCount(8);
  await expect(rules.locator("[data-blocked=true]")).toHaveCount(0);
  await capture(page,info,"checklist-att");
  if(browserName==="chromium") {
    await page.route("**/api-janus/v1/iscrizioni-m4/attiva",async route=>{
      const committed=await route.fetch();
      expect(committed.status()).toBe(200);
      expect((await committed.json()).dato.esito).toBe("attivata");
      await route.abort();
    },{times:1});
  }
  await btn(page,"Attiva studente").click();
  if(browserName==="chromium") {
    await expect(page.getByRole("alert")).toContainText("Esito di attivazione non ricevuto");
    await expect(page.locator(".en-status")).toHaveText("Approvata");
    await btn(page,"Rileggi dal server").click();
  }
  await expect(page.locator(".en-status")).toHaveText("Attivata");
  await expect(page.getByText("Esito di attivazione non ricevuto.",{exact:false})).toHaveCount(0);
  const ref=await page.getByText(/^Iscrizione ATT-/).innerText();
  await capture(page,info,"attivazione");
  await btn(page,"Verifica esito idempotente").click();
  await expect(page.getByText(ref,{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Apri anagrafica studenti"}).click();
  await page.getByLabel("Cerca studente").fill(name);
  await expect(page.getByRole("region",{name:"Anagrafica persistente"}).locator("summary")).toHaveCount(1);
  await expect(page.getByRole("list",{name:"Iscrizioni associate"})).toContainText(ref.replace("Iscrizione ",""));
  await capture(page,info,"anagrafica");
  await page.reload();
  await page.getByLabel("Cerca studente").fill(name);
  await expect(page.getByRole("list",{name:"Iscrizioni associate"})).toContainText(ref.replace("Iscrizione ",""));
});

test("incasso non verificato e anagrafica invariata a 390 px",async({page,browserName},info)=>{
  await page.setViewportSize({width:390,height:844});
  const name="SINT-NEG-"+browserName.toUpperCase();
  const quest=await prepare(page,info,name,"SINT-"+(browserName==="chromium"?"555000000003":"555000000004"),false);
  await login(page,"segreteria","Segreteria",quest);
  await section(page,"Attivazione");
  await btn(page,"Attiva studente").click();
  await expect(page.getByRole("alert")).toContainText("Operazione bloccata");
  await expect(page.getByRole("region",{name:"Checklist ATT"}).locator("[data-rule=ATT-04]")).toHaveAttribute("data-blocked","true");
  await expect(page.locator(".en-status")).toHaveText("Approvata");
  await capture(page,info,"blocco-mobile");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.goto("/campus/studenti");
  await page.getByLabel("Cerca studente").fill(name);
  await expect(page.getByText("0 studenti visibili",{exact:true})).toBeVisible();
});

test("errore backend spiegato senza passaggio alla demo",async({page})=>{
  await login(page,"segreteria","Segreteria");
  await page.route("**/api-janus/v1/campus-locale/elenco",route=>route.abort());
  await btn(page,"Aggiorna elenco").click();
  await expect(page.getByRole("alert")).toContainText("Backend locale non disponibile");
  await expect(page.getByText("Simulazione interna",{exact:true})).toHaveCount(0);
});
