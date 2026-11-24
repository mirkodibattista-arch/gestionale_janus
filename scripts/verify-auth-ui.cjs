// Test di integrazione React in jsdom. Non è un browser completo né un test Windows.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const demoPassword = require("./demo-login-fixture.cjs");
const { JSDOM } = require("jsdom");
const dom = new JSDOM(
  '<!doctype html><html><body><div id="root"></div></body></html>',
  { url: "http://janus.test/login" },
);
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "Event",
  "MouseEvent",
  "StorageEvent",
  "FormData",
])
  global[key] = dom.window[key];
Object.defineProperty(global, "navigator", {
  value: dom.window.navigator,
  configurable: true,
});
window.scrollTo = () => {};
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require("react");
const { act } = React;
const { createRoot } = require("react-dom/client");
const cache = new Map();
let backendCalls = 0;
global.fetch = () => {
  backendCalls++;
  throw Error("No network permitted in demo tests");
};
const mode = process.argv.includes("--disabled") ? "disabled" : "demo";
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const source = fs
    .readFileSync(file, "utf8")
    .replaceAll("import.meta.env", JSON.stringify({ VITE_AUTH_MODE: mode }));
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const result = { exports: {} };
  new Function("require", "module", "exports", code)(
    (id) => {
      if (!id.startsWith(".")) return require(id);
      const candidate = path.resolve(path.dirname(file), id);
      if (candidate.endsWith("/src/lib/supabase"))
        return {
          supabase: {
            functions: {
              invoke() {
                backendCalls++;
                throw Error("Backend forbidden");
              },
            },
          },
        };
      const resolved = [".tsx", ".ts", ".js", ""]
        .map((ext) => candidate + ext)
        .find((f) => fs.existsSync(f));
      if (!resolved) throw Error(`Unknown module ${id}`);
      return load(resolved);
    },
    result,
    result.exports,
  );
  cache.set(file, result.exports);
  return result.exports;
}
const App = load(path.resolve(__dirname, "../src/App.tsx")).default;
let root;
const sleep = () => new Promise((resolve) => setTimeout(resolve, 10));
async function start(hash = "/login", keep = false) {
  if (root) await act(async () => root.unmount());
  if (!keep) window.localStorage.clear();
  window.history.replaceState(null, "", hash);
  root = createRoot(document.getElementById("root"));
  await act(async () => root.render(React.createElement(App)));
  await act(async () => {
    await sleep();
  });
}
async function route(hash) {
  await act(async () => {
    const { navigate } = load(
      path.resolve(__dirname, "../src/routing/routes.ts"),
    );
    navigate(hash);
    await sleep();
  });
  await act(async () => {
    await sleep();
  });
}
async function input(id, value) {
  const node = document.getElementById(id);
  assert.ok(node, `Input ${id}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set.call(node, value);
    node.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
async function click(selector) {
  const button = document.querySelector(selector);
  assert.ok(button, selector);
  await act(async () => {
    button.click();
    await sleep();
  });
}
async function clickText(text) {
  const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text);
  assert.ok(button, text);
  await act(async () => { button.click(); await sleep(); });
}
async function editStudent() {
  await clickText("Anagrafica");
  await clickText("Modifica studente");
}
async function login(role, email = `${role.toLowerCase()}@janus-demo.test`) {
  await route("/login");
  await input("login-email", email);
  await input("login-password", demoPassword);
  await act(async () => {
    document
      .querySelector(".auth-card form")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
    await sleep();
  });
  assert.equal(document.querySelector(".account-context b")?.textContent, role);
  assert.equal(
    window.location.pathname,
    role === "Studente" ? "/campus/studente" : "/campus/dashboard",
  );
}
(async () => {
  await start();
  if (mode === "disabled") {
    assert.ok(document.querySelector(".auth-submit").disabled);
    assert.ok(
      document
        .querySelector('[role="alert"]')
        .textContent.includes("disattivata"),
    );
    await route("#/campus/dashboard");
    assert.equal(document.querySelector(".dashboard-shell"), null);
    await act(async () => root.unmount());
    dom.window.close();
    console.log("UI React: disattivazione demo verificata.");
    return;
  }
  await start("#/campus/dashboard");
  assert.ok(document.querySelector("#login-email"));
  assert.equal(document.querySelector(".dashboard-shell"), null);
  await start();
  await input("login-email", "studente@janus-demo.test");
  await input("login-password", "wrong");
  await click('button[aria-label="Mostra password"]');
  assert.equal(document.getElementById("login-password").type, "text");
  await click('button[aria-label="Nascondi password"]');
  assert.equal(document.getElementById("login-password").type, "password");
  await act(async () => {
    document
      .querySelector(".auth-card form")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
    await sleep();
  });
  assert.ok(
    document.querySelector("#login-error").textContent.includes("non corretti"),
  );
  for (const role of [
    "Admin",
    "Supervisore",
    "Segreteria",
    "Amministrazione",
    "Didattica",
    "Tutor",
    "Studente",
    "Audit",
  ]) {
    await start();
    await login(role);
    assert.equal(document.querySelector(".dashboard-shell select"), null);
    assert.ok(document.querySelectorAll(".cp-metrics article").length === 4);
    const firstMetric = {
      Admin: "Studenti attivi",
      Supervisore: "Iscrizioni in lavorazione",
      Segreteria: "Iscrizioni in lavorazione",
      Amministrazione: "Saldo da ricevere",
      Didattica: "Studenti seguiti",
      Tutor: "I miei studenti",
      Studente: "Avanzamento",
      Audit: "Studenti autorizzati",
    };
    assert.equal(
      document.querySelector(".cp-metrics article > div > span").textContent,
      firstMetric[role],
    );
    if (role !== "Studente") {
      const allowedLinks = [
        ...document.querySelectorAll("nav[data-portal-navigation] a"),
      ].map((a) => a.getAttribute("href"));
      const quickLinks = [...document.querySelectorAll(".cp-priorities a")].map(
        (a) => a.getAttribute("href"),
      );
      assert.equal(quickLinks.length, 3);
      assert.ok(
        quickLinks.every((link) => allowedLinks.includes(link)),
        `${role}: scorciatoie autorizzate`,
      );
      await route(quickLinks[0]);
      assert.ok(document.querySelector(".cp-panel"));
      await route("/campus/dashboard");
    }
    if (["Tutor", "Segreteria"].includes(role))
      assert.ok(
        !document
          .querySelector(".dash-sidebar")
          .textContent.includes("Amministrazione"),
      );
    // Remount alla stessa URL: ripristino della sessione dopo ricaricamento.
    await start(
      role === "Studente" ? "/campus/studente" : "/campus/dashboard",
      true,
    );
    assert.equal(
      document.querySelector(".account-context b").textContent,
      role,
    );
    const href = document
      .querySelectorAll("nav[data-portal-navigation] a")[1]
      .getAttribute("href");
    // Every exposed route must render a real module rather than a placeholder.
    const links = [
      ...document.querySelectorAll("nav[data-portal-navigation] a"),
    ].map((a) => a.getAttribute("href"));
    for (const link of links) {
      await route(link);
      assert.ok(document.querySelector(".dashboard-shell"), `${role}: ${link}`);
      assert.equal(document.querySelector(".module-preview"), null);
    }
    await route(role === "Studente" ? "/campus/dashboard" : "/campus/studente");
    assert.ok(
      document.querySelector("h1").textContent.includes("Accesso negato"),
    );
    await route(href);
    assert.ok(document.querySelector(".cp-panel"));
    if (role === "Studente") {
      assert.equal(document.querySelector(".dash-sidebar"), null);
      assert.ok(
        !document
          .querySelector(".student-content")
          .textContent.includes("Nota interna"),
      );
    }
    await route("#/campus/dashboard");
    await click(".mobile-menu");
    assert.ok(document.querySelector(".mobile-dash-menu"));
    await click(".mobile-dash-menu a:nth-child(2)");
    assert.equal(document.querySelector(".mobile-dash-menu"), null);
    await route("#/campus/dashboard");
    if (["Studente", "Tutor", "Segreteria"].includes(role)) {
      await route("#/campus/amministrazione");
      assert.ok(
        document.querySelector("h1").textContent.includes("Accesso negato"),
      );
      assert.equal(document.querySelector(".dashboard-shell"), null);
      await click(".auth-status .auth-submit");
      assert.ok(document.querySelector(".account-context"));
    }
    await click(".campus-logout");
    assert.ok(document.querySelector("#login-email"));
    await route("#/campus/dashboard");
    assert.equal(document.querySelector(".dashboard-shell"), null);
    console.log(`UI React: ${role} login, route, sessione e logout OK`);
  }
  // Cross-module demo workflow: one record, changes reflected everywhere.
  await start();
  await login("Admin");
  await route("#/campus/studenti");
  await click(".cp-toolbar .cp-button.primary");
  async function fill(selector, value) {
    const node = document.querySelector(selector);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set.call(node, value);
      node.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  }
  async function submit(selector) {
    await act(async () => {
      document
        .querySelector(selector)
        .dispatchEvent(
          new window.Event("submit", { bubbles: true, cancelable: true }),
        );
      await sleep();
    });
  }
  await fill('input[name="name"]', "Demo Nuovo Studente");
  await fill('input[name="email"]', "nuovo@example.test");
  await submit(".cp-form");
  assert.ok(
    document
      .querySelector(".cp-profile-head")
      .textContent.includes("Demo Nuovo Studente"),
  );
  await editStudent();
  await fill('input[name="name"]', "Demo Studente Aggiornato");
  await fill('input[name="email"]', "studente1@example.test");
  await submit(".cp-form");
  assert.ok(
    document.querySelector('[role="alert"]').textContent.includes("univoca"),
  );
  assert.ok(
    document
      .querySelector(".cp-profile-head")
      .textContent.includes("Demo Nuovo Studente"),
  );
  await fill('input[name="email"]', "aggiornato@example.test");
  await fill('input[name="city"]', "Firenze");
  await submit(".cp-form");
  assert.ok(
    document
      .querySelector(".cp-profile-head")
      .textContent.includes("Demo Studente Aggiornato"),
  );
  assert.ok(document.querySelector(".cp-two").textContent.includes("Firenze"));
  await click(".cp-stack > .cp-link");
  await fill('input[aria-label="Cerca studenti"]', "aggiornato@example.test");
  assert.equal(document.querySelectorAll("tbody tr").length, 1);
  assert.ok(
    document
      .querySelector("tbody")
      .textContent.includes("Demo Studente Aggiornato"),
  );
  await route("#/campus/segreteria");
  assert.ok(
    document
      .querySelector("tbody")
      .textContent.includes("Demo Studente Aggiornato"),
  );
  await route("#/campus/attivita");
  const before = document.querySelectorAll("tbody tr").length;
  await fill('input[name="note"]', "Contatto test tra moduli");
  await submit(".cp-form");
  assert.equal(document.querySelectorAll("tbody tr").length, before + 1);
  await route("#/campus/dashboard");
  assert.equal(
    document.querySelectorAll(".cp-metrics strong")[2].textContent,
    "25",
  );
  await route("#/campus/amministrazione");
  const openBefore = document.querySelectorAll("tbody button").length;
  await click("tbody button");
  assert.equal(
    document.querySelectorAll("tbody button").length,
    openBefore - 1,
  );
  await route("#/campus/segreteria");
  const missingBefore = document.querySelectorAll("tbody button").length;
  await click("tbody button");
  assert.equal(
    document.querySelectorAll("tbody button").length,
    missingBefore - 1,
  );
  await route("/campus/dashboard");
  assert.equal(
    Number(
      document.querySelector(
        '.cp-priorities a[href="/campus/segreteria"] .cp-priority-count',
      ).textContent,
    ),
    missingBefore - 1,
  );
  assert.equal(
    Number(
      document.querySelector(
        '.cp-priorities a[href="/campus/amministrazione"] .cp-priority-count',
      ).textContent,
    ),
    openBefore - 1,
  );
  await click('button[aria-label="Cambia tema"]');
  assert.ok(document.querySelector(".campus-app.light"));
  await click(".campus-logout");
  await login("Audit");
  await route("#/campus/studenti");
  assert.equal(document.querySelectorAll("tbody tr").length, 6);
  assert.equal(document.querySelector(".cp-toolbar .cp-button"), null);
  await click(".cp-student-link");
  assert.equal(
    document.querySelector(".cp-profile-head + .cp-two select"),
    null,
  );
  assert.ok(
    !document.querySelector(".cp-stack").textContent.includes("Registra saldo"),
  );
  assert.equal(document.querySelector(".cp-stack > .cp-button"), null);
  await route("#/campus/attivita");
  assert.equal(document.querySelector("form"), null);
  await route("#/campus/operatori");
  assert.ok(
    document.querySelector("h1").textContent.includes("Accesso negato"),
  );
  await start();
  await login("Tutor");
  await route("#/campus/studenti");
  assert.equal(
    document.querySelector(".cp-panel-head p").textContent.split(" ")[0],
    "8",
  );
  console.log(
    "Campus: creazione studente, attività/KPI, pagamento, documenti, tema, perimetro Tutor/Audit e divieti Audit OK.",
  );
  // Shared registry across the two portals; no independent student copy.
  await start();
  await login("Admin");
  await route("/campus/studenti");
  await fill('input[aria-label="Cerca studenti"]', "ST-001");
  await click(".cp-student-link");
  await editStudent();
  await fill('input[name="city"]', "Firenze");
  await submit(".cp-form");
  await clickText("Riepilogo");
  const assignment = document.querySelector(".cp-two select");
  await act(async () => {
    assignment.value = "TU-2";
    assignment.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await click(".campus-logout");
  await login("Studente");
  await route("/campus/studente/profilo");
  assert.ok(
    document.querySelector(".student-content").textContent.includes("Firenze"),
  );
  assert.ok(
    !document
      .querySelector(".student-content")
      .textContent.includes("Sofia Brina"),
  );
  await route("/campus/studente/il-mio-tutor");
  assert.ok(
    document
      .querySelector(".student-content")
      .textContent.includes("Riccardo Blu"),
  );
  await route("/campus/studente/comunicazioni");
  assert.equal(document.querySelectorAll(".cp-list > div").length, 2);
  assert.ok(
    !document
      .querySelector(".student-content")
      .textContent.includes("Nota interna"),
  );
  await click(".cp-list button");
  await route("/campus/studente/dashboard");
  assert.equal(
    document.querySelectorAll(".cp-metrics strong")[3].textContent,
    "1",
  );
  await route("/campus/studente/profilo/ST-002");
  assert.ok(
    document.querySelector("h1").textContent.includes("Pagina non trovata"),
  );
  // A second identity in test only proves isolation is not tied to ST-001.
  const { demoAccounts } = load(
    path.resolve(__dirname, "../src/modules/auth/demoAccounts.ts"),
  );
  const second = {
    id: "test-student-2",
    email: "secondo@janus-demo.test",
    displayName: "Secondo demo",
    role: "Studente",
    active: true,
    scope: { studentId: "ST-002" },
  };
  demoAccounts.push(second);
  try {
    await start();
    await login("Studente", second.email);
    await route("/campus/studente/profilo");
    assert.ok(
      document
        .querySelector(".student-content")
        .textContent.includes("Sofia Brina"),
    );
    assert.ok(
      !document
        .querySelector(".student-content")
        .textContent.includes("Andrea Alba"),
    );
    const saved = JSON.parse(window.localStorage.getItem("janus.demo-auth.v1"));
    window.localStorage.setItem(
      "janus.demo-auth.v1",
      JSON.stringify({ ...saved, scope: { studentId: "ST-001" } }),
    );
    await start("/campus/studente/profilo", true);
    assert.ok(
      document
        .querySelector(".student-content")
        .textContent.includes("Sofia Brina"),
    );
  } finally {
    demoAccounts.pop();
  }
  const { visibleStudents } = load(
    path.resolve(__dirname, "../src/modules/campus/permissions.ts"),
  );
  const { createFixtures } = load(
    path.resolve(__dirname, "../src/modules/campus/fixtures.ts"),
  );
  assert.deepEqual(visibleStudents(createFixtures(), { role: "Studente" }), []);
  console.log(
    "Due portali: route separate, anagrafica/tutor condivisi, due identità studente isolate, scope alterato ignorato e notifiche personali OK.",
  );
  await start();
  await login("Studente");
  // Simula la notifica storage che il browser emette dopo il logout in un'altra scheda.
  await act(async () => {
    window.localStorage.removeItem("janus.demo-auth.v1");
    window.dispatchEvent(
      new window.StorageEvent("storage", { key: "janus.demo-auth.v1" }),
    );
  });
  assert.ok(document.querySelector("#login-email"));
  assert.equal(document.querySelector(".dashboard-shell"), null);
  await login("Studente");
  await act(async () => {
    const saved = JSON.parse(window.localStorage.getItem("janus.demo-auth.v1"));
    saved.issuedAt = Date.now() - 8 * 60 * 60 * 1000 - 100;
    window.localStorage.setItem("janus.demo-auth.v1", JSON.stringify(saved));
    window.dispatchEvent(new window.Event("focus"));
  });
  assert.ok(document.querySelector("#login-email"));
  await route("#/campus/%bad");
  assert.ok(
    document.querySelector("h1").textContent.includes("Pagina non trovata"),
  );
  // Exercise provider guards directly, even when no editing button is rendered.
  await act(async () => root.unmount());
  window.localStorage.clear();
  const { AuthProvider, useAuth } = load(
    path.resolve(__dirname, "../src/modules/auth/AuthProvider.tsx"),
  );
  const { CampusProvider, useCampus } = load(
    path.resolve(__dirname, "../src/modules/campus/CampusProvider.tsx"),
  );
  let auth, campus;
  function Probe() {
    auth = useAuth();
    campus = useCampus();
    return null;
  }
  root = createRoot(document.getElementById("root"));
  await act(async () =>
    root.render(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(CampusProvider, null, React.createElement(Probe)),
      ),
    ),
  );
  for (const role of [
    "Audit",
    "Studente",
    "Supervisore",
    "Tutor",
    "Didattica",
    "Amministrazione",
  ]) {
    await act(async () =>
      auth.signIn(`${role.toLowerCase()}@janus-demo.test`, demoPassword),
    );
    const original = campus.data.students[0];
    await act(async () => {
      assert.equal(
        campus.mutate({
          type: "update-student",
          id: original.id,
          details: { ...original, name: "Vietato Demo" },
        }),
        false,
      );
    });
    assert.equal(campus.data.students[0], original);
  }
  await act(async () =>
    auth.signIn("segreteria@janus-demo.test", demoPassword),
  );
  const original = campus.data.students[0];
  await act(async () => {
    assert.equal(
      campus.mutate({
        type: "update-student",
        id: "inesistente",
        details: original,
      }),
      false,
    );
    assert.equal(
      campus.mutate({
        type: "update-student",
        id: original.id,
        details: { ...original, age: -1 },
      }),
      false,
    );
    assert.equal(
      campus.mutate({
        type: "update-student",
        id: original.id,
        details: {
          ...original,
          name: "Aggiornato Segreteria",
          balance: 0,
          tutorId: "TU-3",
        },
      }),
      true,
    );
  });
  assert.equal(campus.data.students[0].name, "Aggiornato Segreteria");
  assert.equal(campus.data.students[0].balance, original.balance);
  assert.equal(campus.data.students[0].tutorId, original.tutorId);
  console.log(
    "Studenti: modifica, duplicati, ricerca email, coerenza reparti e guardie dirette per ruolo OK.",
  );
  // Fase 2: scheda dall'elenco, sezioni, referenti e matrice di modifica.
  const referentsSelector = '[aria-label="Referenti dello studente"]';
  for (const role of ["Admin", "Segreteria", "Supervisore", "Didattica", "Amministrazione", "Tutor", "Audit", "Studente"]) {
    await start();
    await login(role);
    await route("/campus/studenti");
    if (["Studente", "Amministrazione"].includes(role)) {
      assert.ok(document.querySelector("h1").textContent.includes("Accesso negato"), role);
      assert.equal(document.querySelector('[aria-label="Sezioni scheda studente"]'), null);
      assert.equal(document.querySelector(referentsSelector), null);
      continue;
    }
    await click(".cp-student-link");
    assert.equal(document.querySelector('[aria-label="Sezioni scheda studente"] [aria-current="page"]').textContent.trim(), "Riepilogo");
    assert.ok(document.querySelector(".cp-two").textContent.includes("Iscrizione e percorso"));
    await clickText("Anagrafica");
    assert.ok(document.querySelector(".cp-two").textContent.includes("Anagrafica e contatti"));
    assert.ok(!document.querySelector(".cp-two").textContent.includes("Iscrizione e percorso"));
    const editable = ["Admin", "Segreteria"].includes(role);
    assert.equal([...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Modifica studente"), editable, role);
    await clickText("Referenti");
    assert.ok(document.querySelector(referentsSelector));
    assert.equal(Boolean(document.querySelector(`${referentsSelector} form`)), editable, role);
    if (!editable) {
      assert.equal([...document.querySelectorAll("button")].some(b => b.textContent === "Rimuovi"), false);
      continue;
    }
    const storageBefore = JSON.stringify(Object.entries(window.localStorage));
    const sessionStorageBefore = JSON.stringify(Object.entries(window.sessionStorage));
    assert.equal(document.querySelector(`${referentsSelector} input[name="name"]`).validity.valueMissing, true);
    await fill(`${referentsSelector} input[name="name"]`, "Referente Sintetico");
    await submit(`${referentsSelector} form`);
    assert.ok(document.querySelector(`${referentsSelector} [role="status"]`).textContent.includes("almeno un recapito"));
    assert.equal(Boolean(document.querySelector(`${referentsSelector} .cp-list`)), false);
    await fill(`${referentsSelector} input[name="email"]`, "non-valida");
    assert.equal(document.querySelector(`${referentsSelector} input[name="email"]`).validity.typeMismatch, true);
    await submit(`${referentsSelector} form`);
    assert.equal(Boolean(document.querySelector(`${referentsSelector} .cp-list`)), false);
    await fill(`${referentsSelector} input[name="email"]`, "referente@example.invalid");
    await submit(`${referentsSelector} form`);
    assert.ok(document.querySelector(`${referentsSelector} .cp-list`).textContent.includes("Referente Sintetico"));
    assert.equal(document.querySelector(`${referentsSelector} input[name="name"]`).value, "");
    await clickText("Riepilogo");
    await clickText("Referenti");
    assert.ok(document.querySelector(`${referentsSelector} .cp-list`)?.textContent.includes("Referente Sintetico"), "Referenti conservati cambiando sezione");
    const originalStudentName = document.querySelector(".cp-profile-head h2").textContent;
    await clickText("Torna agli studenti");
    const otherLink = [...document.querySelectorAll(".cp-student-link")].find(link => !link.textContent.includes(originalStudentName));
    assert.ok(otherLink);
    await act(async () => { otherLink.click(); await sleep(); });
    await clickText("Referenti");
    assert.equal(Boolean(document.querySelector(`${referentsSelector} .cp-list`)), false, "Referenti isolati per studente");
    await clickText("Torna agli studenti");
    const originalLink = [...document.querySelectorAll(".cp-student-link")].find(link => link.textContent.includes(originalStudentName));
    assert.ok(originalLink);
    await act(async () => { originalLink.click(); await sleep(); });
    await clickText("Referenti");
    assert.ok(document.querySelector(`${referentsSelector} .cp-list`).textContent.includes("Referente Sintetico"));

    await fill(`${referentsSelector} input[name="name"]`, "Secondo Sintetico");
    await fill(`${referentsSelector} input[name="phone"]`, "0000000000");
    await submit(`${referentsSelector} form`);
    assert.equal(document.querySelectorAll(`${referentsSelector} .cp-list > div`).length, 2);
    await clickText("Rimuovi");
    assert.equal(document.querySelectorAll(`${referentsSelector} .cp-list > div`).length, 1);
    assert.ok(!document.querySelector(`${referentsSelector} .cp-list`).textContent.includes("Referente Sintetico"));
    await clickText("Rimuovi");
    assert.equal(Boolean(document.querySelector(`${referentsSelector} .cp-list`)), false);
    await fill(`${referentsSelector} input[name="name"]`, "Temporaneo Sintetico");
    await fill(`${referentsSelector} input[name="phone"]`, "0000000000");
    await submit(`${referentsSelector} form`);
    assert.equal(JSON.stringify(Object.entries(window.localStorage)), storageBefore);
    assert.equal(JSON.stringify(Object.entries(window.sessionStorage)), sessionStorageBefore);
    await start("/campus/studenti", true);
    await click(".cp-student-link");
    await clickText("Referenti");
    assert.equal(Boolean(document.querySelector(`${referentsSelector} .cp-list`)), false);
  }
  assert.equal(backendCalls, 0);
  console.log("Fase 2: apertura, tre sezioni, referenti sintetici aggiunti/rimossi, cambio scheda, reset e permessi degli 8 ruoli OK. Nessuna persistenza o rete.");
  // Anteprima isolata: validazioni, transizioni e nessuna mutazione dell'elenco.
  await start();
  await login("Admin");
  await route("/campus/studenti");
  const rowsBeforePreview = document.querySelector("tbody").textContent;
  const previewSelector = '[aria-label="Anteprima anagrafica studente"]';
  async function previewButton(text) {
    const button = [...document.querySelectorAll("button")].find(b => b.textContent === text);
    assert.ok(button, text);
    await act(async () => button.click());
  }
  async function submitPreview() {
    await act(async () => document.querySelector(`${previewSelector} form`).dispatchEvent(
      new window.Event("submit", { bubbles: true, cancelable: true }),
    ));
  }
  const previewText = () => document.querySelector(previewSelector).textContent;
  const field = name => document.querySelector(`${previewSelector} input[name="${name}"]`);
  await previewButton("Anteprima nuova anagrafica");
  assert.equal(document.querySelectorAll(`${previewSelector} input`).length, 11);
  assert.equal(document.querySelectorAll(`${previewSelector} select`).length, 3);
  assert.equal(field("nome").validity.valueMissing, true);
  await previewButton("Salva bozza (demo)");
  assert.match(previewText(), /Bozza salvata/);
  await fill('input[name="nome"]', "   ");
  await fill('input[name="cognome"]', "Sintetico");
  await submitPreview();
  assert.match(previewText(), /Inserisci nome e cognome/);
  await fill('input[name="nome"]', "Persona Demo");
  await fill('input[name="codiceFiscale"]', "ABC");
  await submitPreview();
  assert.match(previewText(), /16 caratteri/);
  await fill('input[name="codiceFiscale"]', "");
  await fill('input[name="cap"]', "12A45");
  await submitPreview();
  assert.match(previewText(), /5 cifre/);
  await fill('input[name="cap"]', "00100");
  await fill('input[name="email"]', "non-valida");
  assert.equal(field("email").validity.typeMismatch, true);
  await fill('input[name="email"]', "persona@example.invalid");
  await fill('input[name="dataNascita"]', "2099-01-01");
  assert.equal(field("dataNascita").validity.rangeOverflow, true);
  await submitPreview();
  assert.match(previewText(), /non può essere futura/);
  assert.match(previewText(), /stato: Bozza/);
  await fill('input[name="dataNascita"]', "2000-01-01");
  await previewButton("Salva bozza (demo)");
  await fill('input[name="nome"]', "Modifica non salvata");
  await previewButton("Ripristina bozza");
  assert.equal(field("nome").value, "Persona Demo");
  await submitPreview();
  assert.match(previewText(), /stato: In verifica/);
  await fill('input[name="nome"]', "Nuova modifica");
  assert.match(previewText(), /stato: Bozza/);
  await previewButton("Ripristina bozza");
  assert.match(previewText(), /stato: Bozza/);
  await previewButton("Chiudi anteprima");
  assert.equal(document.querySelector("tbody").textContent, rowsBeforePreview);
  await previewButton("Anteprima nuova anagrafica");
  assert.equal(field("nome").value, "");
  await fill('input[name="nome"]', "Temporaneo");
  await start("/campus/studenti", true);
  assert.equal(document.querySelector(previewSelector), null);
  for (const role of ["Admin", "Segreteria", "Supervisore", "Didattica", "Amministrazione", "Tutor", "Audit", "Studente"]) {
    await start();
    await login(role);
    await route("/campus/studenti");
    const available = [...document.querySelectorAll("button")].some(b => b.textContent === "Anteprima nuova anagrafica");
    assert.equal(available, ["Admin", "Segreteria"].includes(role), role);
  }
  console.log("Anagrafica demo: 14 campi, validazioni, bozza/ripristino/invio, reset stato, chiusura/ricaricamento e accessi degli 8 ruoli OK.");

  await act(async () => root.unmount());
  dom.window.close();
  assert.equal(backendCalls, 0);
  console.log(
    "UI React: credenziali errate, password visibile/nascosta, sessione cross-tab simulata, expiry e route sconosciute OK. Nessuna chiamata Supabase.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
