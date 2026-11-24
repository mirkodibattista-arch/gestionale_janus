import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activationLabel, canReadEnrollmentDemo, enrollmentDemoPermissions, transitionEnrollmentDemo, createApplication, demoValidation, emptyDraft, getChecklists, transition,
  type Application, type Command, type Draft, type Review,
} from "../src/modules/enrollment/enrollmentModel.ts";

const adult: Draft = {
  ...emptyDraft, person: "adulto", identity: "risolta", address: "residenza1", contact: "raggiungibile",
  requested: "digitale", proposed: "assistito", career: ["biennio"], careerSource: "dichiarata",
  document: "ricevuto", notice: "consegnata", declaration: "acquisita", signer: "studente",
};
const minor: Draft = { ...adult, person: "minore", contact: "", references: { tutore: "tutore" }, signer: "referente" };

function apply(application: Application, command: Command): Application {
  const result = transition(application, command);
  if (!result.application) assert.fail(result.error);
  return result.application;
}

function reviewed(draft: Draft) {
  let application = apply(createApplication("demo-100"), { type: "present", draft });
  application = apply(application, { type: "review" });
  for (const check of ["office", "education", "document"] satisfies (keyof Review)[])
    application = apply(application, { type: "check", check, passed: true });
  return application;
}

test("separa salvataggio incompleto e soglia di presentazione", () => {
  const draft = createApplication("demo-100", { ...emptyDraft, person: "adulto" });
  assert.equal(draft.status, "bozza");
  assert.equal(draft.draft.person, "adulto");
  assert.match(transition(draft, { type: "present", draft: draft.draft }).error!, /presentazione/);
  assert.match(transition(draft, { type: "approve" }).error!, /stato corrente/);
});

test("il minore può presentare con un tutore raggiungibile e richiede verifica di rappresentanza", () => {
  const application = reviewed(minor);
  assert.ok(getChecklists(application).presentation.every((check) => check.passed));
  assert.match(transition(application, { type: "approve" }).error!, /approvazione/);
  const verified = apply(application, { type: "check", check: "representative", passed: true });
  assert.equal(apply(verified, { type: "approve" }).approvedRevision, 1);
  const withoutReference = { ...minor, references: {} };
  assert.ok(transition(createApplication("demo-100"), { type: "present", draft: withoutReference }).error);
});

test("integrazioni e ripresentazione congelano due revisioni e riaprono le verifiche", () => {
  const input = structuredClone(adult);
  const application = reviewed(input);
  assert.ok(transition(application, { type: "integrate", reason: "" }).error);
  const integration = apply(application, { type: "integrate", reason: "Aggiornamento demo" });
  input.career.push("triennio");
  const second = apply(integration, { type: "present", draft: input });
  assert.equal(second.status, "presentata");
  assert.equal(second.review.office, false);
  assert.deepEqual(second.revisions.map((entry) => entry.number), [1, 2]);
  assert.deepEqual(second.revisions[0].snapshot.career, ["biennio"]);
  assert.deepEqual(second.revisions[1].snapshot.career, ["biennio", "triennio"]);
});

test("rifiuto motivato è terminale per il prototipo", () => {
  const application = reviewed(adult);
  assert.ok(transition(application, { type: "reject", reason: "" }).error);
  const rejected = apply(application, { type: "reject", reason: "Scenario demo" });
  assert.equal(rejected.status, "respinta");
  assert.match(rejected.events.at(-1)!.label, /Scenario demo/);
  assert.ok(transition(rejected, { type: "activate" }).error);
  assert.ok(transition(rejected, { type: "present", draft: adult }).error);
});

test("attivazione sospesa, sblocco di identità ed economia e conferma idempotente", () => {
  const conflicted = reviewed({ ...adult, identity: "conflitto" });
  assert.equal(getChecklists(conflicted).approval.find(check => check.id === "APP-04")?.status, "bloccante");
  assert.ok(transition(conflicted, { type: "approve" }).error);
  const approved = apply(reviewed(adult), { type: "approve" });
  const application = apply(approved, { type: "identity", confirmed: false });
  assert.equal(activationLabel(application), "Attivazione sospesa");
  const economy = apply(application, { type: "economy", condition: "non_applicabile" });
  assert.ok(transition(economy, { type: "activate" }).error);
  const resolved = apply(apply(economy, { type: "identity", confirmed: true }), { type: "economy", condition: "verificata" });
  assert.equal(activationLabel(resolved), "Da avviare");
  const activated = apply(resolved, { type: "activate" });
  assert.equal(activated.status, "approvata");
  assert.equal(activated.activation.reference, "ATT-demo-100");
  assert.strictEqual(apply(activated, { type: "activate" }), activated);
  assert.ok(transition({ ...resolved, approvedRevision: 2 }, { type: "activate" }).error);
});

function rule(application: Application, id: string, options = demoValidation) {
  const result = Object.values(getChecklists(application, undefined, options)).flat().find(check => check.id === id);
  assert.ok(result, id);
  return result;
}

test("catalogo con 20 regole uniche e diversi esiti di applicabilità", () => {
  const checks = getChecklists(createApplication("demo-101", adult));
  assert.deepEqual(Object.keys(checks), ["presentation", "approval", "activation"]);
  assert.deepEqual(Object.values(checks).map(phase => phase.length), [6, 6, 8]);
  const all = Object.values(checks).flat();
  assert.equal(new Set(all.map(check => check.id)).size, 20);
  assert.ok(all.every(check => check.version === 1 && check.evidence && check.owner && !check.derogable));
  assert.equal(checks.presentation.find(check => check.id === "PRE-05")?.status, "non_applicabile");
});

test("un profilo istituzionale da confermare conserva la bozza e impedisce la presentazione", () => {
  const draft = { ...adult, requested: "da_confermare" };
  const application = createApplication("demo-102", draft);
  for (const id of ["PRE-03", "PRE-04", "PRE-06", "APP-03", "APP-05", "APP-06", "ATT-03", "ATT-04", "ATT-05", "ATT-06", "ATT-08"]) {
    const check = rule(application, id);
    assert.equal(check.status, "non_configurato", id);
    assert.equal(check.passed, false, id);
  }
  assert.ok(transition(application, { type: "present", draft }).error);
  assert.equal(application.status, "bozza");
});

test("profilo e revisione attesa, origine ammessa e origine già occupata", () => {
  const invalid = createApplication("demo-103", adult, "ORI-DEMO-03");
  assert.equal(rule(invalid, "PRE-05").status, "bloccante");
  const converted = createApplication("demo-104", adult, "ORI-DEMO-01");
  assert.ok(rule(converted, "PRE-05").passed);
  assert.equal(rule(converted, "PRE-05", { ...demoValidation, applications: [{ ...converted, id: "demo-other" }] }).status, "bloccante");
  assert.equal(rule(converted, "PRE-06", { ...demoValidation, expectedDraftVersion: 1 }).status, "bloccante");
  const profile = demoValidation.catalog.profiles[0];
  assert.equal(rule(converted, "PRE-06", { ...demoValidation, catalog: { ...demoValidation.catalog,
    profiles: [...demoValidation.catalog.profiles, { ...profile, version: 2 }] } }).status, "bloccante");
});

test("solo Admin o Supervisore con delega vigente decidono sulla revisione corrente", () => {
  const application = reviewed(adult);
  const options = (actor: typeof demoValidation.actors.decision, expectedRevision = 1) =>
    ({ ...demoValidation, expectedRevision, actors: { ...demoValidation.actors, decision: actor } });
  const delegated = { ...demoValidation.actors.decision, role: "Supervisore" as const };
  for (const actor of [{ ...delegated, permissions: [] }, { ...delegated, active: false },
    { ...delegated, inScope: false }, { ...delegated, role: "Segreteria" as const }]) {
    assert.ok(transition(application, { type: "approve" }, options(actor)).error);
    assert.ok(transition(application, { type: "reject", reason: "Rilievo" }, options(actor)).error);
  }
  assert.ok(transition(application, { type: "approve" }, options(delegated, 2)).error);
  assert.equal(transition(application, { type: "approve" }, options(delegated)).application?.decision?.actor, "Supervisore");
});

test("il profilo è fissato per revisione e una ripresentazione usa la nuova versione pubblicata", () => {
  const application = apply(reviewed(adult), { type: "approve" });
  const profile = demoValidation.catalog.profiles[0];
  const options = { ...demoValidation, catalog: { ...demoValidation.catalog, profiles: [
    { ...profile, published: false }, { ...profile, version: 2, contract: "required" as const }, ...demoValidation.catalog.profiles.slice(1),
  ] } };
  assert.equal(rule(application, "ATT-03", options).status, "non_applicabile");
  const reopened = apply(application, { type: "integrate", reason: "Rettifica di prova" });
  assert.ok(transition(reopened, { type: "activate" }, options).error);
  const next = transition(reopened, { type: "present", draft: adult }, options).application!;
  assert.deepEqual(next.revisions.map(revision => revision.validation?.profileVersion), [1, 2]);
  assert.equal(next.priorDecisions?.[0].revision, 1);
  assert.equal(next.decision, undefined);
  assert.equal(rule(next, "ATT-03", options).status, "da_completare");
  const missingVersion = { ...options, catalog: { ...options.catalog, profiles: options.catalog.profiles.slice(1) } };
  assert.equal(rule(application, "ATT-03", missingVersion).status, "non_configurato");
});

test("contratto, dichiarazioni e prerequisiti dipendono dal percorso sintetico", () => {
  const draft = { ...adult, requested: "assistito" };
  assert.equal(rule(createApplication("demo-105", { ...draft, declaration: "" }), "PRE-04").status, "da_completare");
  let approved = apply(reviewed(draft), { type: "approve" });
  approved = apply(approved, { type: "economy", condition: "verificata" });
  assert.equal(rule(approved, "ATT-03").status, "da_completare");
  approved = apply(approved, { type: "evidence", field: "contract", value: "invalid" });
  assert.equal(rule(approved, "ATT-03").status, "bloccante");
  approved = apply(approved, { type: "evidence", field: "contract", value: "verified" });
  assert.equal(rule(approved, "ATT-08").status, "da_completare");
  assert.ok(transition(approved, { type: "activate" }).error);
  approved = apply(approved, { type: "evidence", field: "prerequisite", value: "verified" });
  assert.ok(apply(approved, { type: "activate" }).activation.reference);
});

test("dilazione verificata non registra un incasso e una deroga eleggibile non sblocca da sola", () => {
  const approved = apply(reviewed({ ...adult, requested: "differito" }), { type: "approve" });
  assert.equal(rule(approved, "ATT-05").status, "da_completare");
  assert.equal(rule(approved, "ATT-05").derogable, false);
  const options = { ...demoValidation, catalog: { ...demoValidation.catalog, profiles: demoValidation.catalog.profiles.map(profile =>
    profile.offer === "differito" ? { ...profile, syntheticDeferralException: true as const } : profile) } };
  assert.equal(rule(approved, "ATT-05", options).status, "derogabile");
  assert.ok(transition(approved, { type: "activate" }, options).error);
  const deferred = apply(approved, { type: "evidence", field: "deferral", value: "verified" });
  assert.equal(rule(deferred, "ATT-04").status, "non_applicabile");
  assert.equal(rule(deferred, "ATT-05", { ...demoValidation, date: "2027-01-01" }).status, "bloccante");
  assert.equal(rule(deferred, "ATT-04", { ...demoValidation, date: "2027-01-01" }).status, "da_completare");
  assert.equal(apply(deferred, { type: "activate" }).activation.economy, "da_verificare");
});

test("attivazioni incompatibili tra pratiche distinte e retry sullo stesso riferimento", () => {
  const ready = apply(apply(reviewed(adult), { type: "approve" }), { type: "economy", condition: "verificata" });
  const activated = apply(ready, { type: "activate" });
  assert.equal(rule(activated, "ATT-07").status, "superato");
  assert.strictEqual(transition(activated, { type: "activate" }).application, activated);
  const corrupt = { ...activated, activation: { ...activated.activation, reference: "ATT-diverso" } };
  assert.ok(transition(corrupt, { type: "activate" }).error);
  const alternate = { ...ready, id: "demo-110" };
  const options = { ...demoValidation, applications: [activated, alternate] };
  assert.equal(rule(alternate, "ATT-06", options).status, "bloccante");
  assert.ok(transition(alternate, { type: "activate" }, options).error);
  assert.equal(rule({ ...alternate, activation: { ...alternate.activation, approvalRevoked: true } }, "ATT-01").status, "bloccante");
});

test("evidenza revocata dopo la decisione e vecchia pratica senza versione richiedono rivalutazione", () => {
  let application = apply(reviewed(minor), { type: "check", check: "representative", passed: true });
  application = apply(application, { type: "approve" });
  application = apply(application, { type: "economy", condition: "verificata" });
  const revoked = { ...application, review: { ...application.review, representativeInvalid: true } };
  assert.equal(rule(revoked, "ATT-01").status, "bloccante");
  assert.ok(transition(revoked, { type: "activate" }).error);
  const legacy = { ...application, decision: undefined, revisions: application.revisions.map(({number, snapshot}) => ({number, snapshot})) };
  assert.ok(transition(legacy, { type: "activate" }).error);
  assert.equal(apply(legacy, { type: "integrate", reason: "Riallineamento demo" }).status, "integrazione");
});

test("le capacità demo tengono distinta la decisione Admin dalla modifica e dall’attivazione", () => {
  assert.ok(canReadEnrollmentDemo("Admin"));
  assert.ok(canReadEnrollmentDemo("Segreteria"));
  for (const role of ["Supervisore", "Didattica", "Amministrazione", "Tutor", "Studente", "Audit"])
    assert.equal(canReadEnrollmentDemo(role), false);
  assert.deepEqual(enrollmentDemoPermissions("Admin"), {
    edit: false, decide: true, activate: false,
  });
  const application = reviewed(adult);
  for (const command of [
    { type: "review" }, { type: "check", check: "office", passed: false },
    { type: "integrate", reason: "QA" }, { type: "present", draft: adult },
  ] satisfies Command[]) {
    assert.match(transitionEnrollmentDemo("Admin", application, command).error!, /non consentita/);
  }
  for (const command of [{ type: "approve" }, { type: "reject", reason: "QA" }] satisfies Command[]) {
    assert.match(transitionEnrollmentDemo("Segreteria", application, command).error!, /non consentita/);
  }
  const { application: approved } = transitionEnrollmentDemo("Admin", application, { type: "approve" });
  assert.ok(approved);
  assert.equal(approved.decision?.actor, "Admin");
  assert.match(transitionEnrollmentDemo("Admin", approved, { type: "activate" }).error!, /non consentita/);
  assert.match(transitionEnrollmentDemo("Admin", approved, { type: "economy", condition: "verificata" }).error!, /non consentita/);
  assert.equal(transitionEnrollmentDemo("Segreteria", approved, { type: "economy", condition: "verificata" }).application?.activation.economy, "verificata");
});


test("decisione e attivazione ripetute conservano una sola registrazione", () => {
  const reviewing = reviewed(adult);
  const approved = transitionEnrollmentDemo("Admin", reviewing, { type: "approve" }).application!;
  assert.equal(approved.events.filter(event => event.label === "Approvazione simulata").length, 1);
  assert.equal(transitionEnrollmentDemo("Admin", approved, { type: "approve" }).application, approved);
  assert.ok(transitionEnrollmentDemo("Admin", approved, { type: "approve" }, { ...demoValidation, expectedRevision: 2 }).error);
  assert.ok(transitionEnrollmentDemo("Admin", approved, { type: "reject", reason: "QA" }).error);
  const blocked = transitionEnrollmentDemo("Segreteria", approved, { type: "activate" });
  assert.match(blocked.error!, /ATT-04/);
  const paid = transitionEnrollmentDemo("Segreteria", approved, { type: "economy", condition: "verificata" }).application!;
  const active = transitionEnrollmentDemo("Segreteria", paid, { type: "activate" }).application!;
  assert.equal(transitionEnrollmentDemo("Segreteria", active, { type: "activate" }).application, active);
  assert.equal(active.events.filter(event => event.label === "Attivazione simulata").length, 1);
  assert.ok(transitionEnrollmentDemo("Segreteria", active, { type: "activate" }, { ...demoValidation, expectedRevision: 2 }).error);
  const corrupt = { ...active, activation: { ...active.activation, reference: "ATT-unrelated" } };
  assert.ok(transitionEnrollmentDemo("Segreteria", corrupt, { type: "activate" }).error);
});
