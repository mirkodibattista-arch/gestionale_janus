import { allowed, evaluateChecklists, isMinor, phasePassed, validationStamp, type Check, type ValidationOptions, type ValidationStamp } from "./enrollmentValidation.ts";
import { demoActors, demoCatalog, demoDate } from "./enrollmentValidationFixtures.ts";

export type { Check } from "./enrollmentValidation";

export const sections = [
  "Anagrafica", "Residenza e recapiti", "Genitori e tutori", "Carriera scolastica",
  "Percorso JANUS", "Documenti", "Privacy e dichiarazioni", "Riepilogo",
  "Verifica e approvazione", "Attivazione",
] as const;

export type Section = (typeof sections)[number];
export type Status = "bozza" | "presentata" | "in_verifica" | "integrazione" | "approvata" | "respinta";
export const statusLabels: Record<Status, string> = {
  bozza: "Bozza", presentata: "Presentata", in_verifica: "In verifica",
  integrazione: "Integrazione richiesta", approvata: "Approvata", respinta: "Respinta",
};

export type Draft = {
  person: string;
  identity: string;
  address: string;
  domicile: string;
  contact: string;
  references: Record<string, string>;
  career: string[];
  careerSource: string;
  requested: string;
  proposed: string;
  document: string;
  notice: string;
  declaration: string;
  signer: string;
  marketing: boolean;
  images: boolean;
};

export const emptyDraft: Draft = {
  person: "", identity: "", address: "", domicile: "", contact: "", references: {},
  career: [], careerSource: "", requested: "", proposed: "", document: "", notice: "",
  declaration: "", signer: "", marketing: false, images: false,
};

export type Review = {
  office: boolean; education: boolean; representative: boolean; document: boolean;
  representativeInvalid?: boolean; documentInvalid?: boolean;
};
export type EvidenceStatus = "pending" | "verified" | "invalid";
export type Activation = {
  economy: "da_verificare" | "verificata" | "non_applicabile";
  reference?: string; revision?: number; identityConfirmed?: boolean; approvalRevoked?: boolean;
  contract?: EvidenceStatus; deferral?: EvidenceStatus; deferralExpires?: string; prerequisite?: EvidenceStatus;
  checks?: Check[];
};
type Decision = { kind: "approved" | "rejected"; revision: number; date: string; actor: string; minor: boolean; checks: Check[] };
export type Application = {
  id: string;
  origin?: string;
  status: Status;
  draft: Draft;
  draftVersion?: number;
  revisions: { number: number; snapshot: Draft; validation?: ValidationStamp; presentation?: Check[] }[];
  review: Review;
  approvedRevision?: number;
  decision?: Decision;
  priorDecisions?: Decision[];
  activation: Activation;
  events: { label: string; revision: number }[];
};

const emptyReview: Review = { office: false, education: false, representative: false, document: false };

export function createApplication(id: string, draft: Draft = emptyDraft, origin?: string): Application {
  return {
    id, origin, status: "bozza", draft: structuredClone(draft), draftVersion: 0, revisions: [],
    review: { ...emptyReview }, activation: { economy: "da_verificare" }, events: [],
  };
}

export const isEditable = (status: Status) => status === "bozza" || status === "integrazione";

export function currentDraft(application: Application): Draft {
  return isEditable(application.status)
    ? application.draft
    : application.revisions.at(-1)?.snapshot ?? application.draft;
}

export const demoValidation: ValidationOptions = { catalog: demoCatalog, date: demoDate, actors: demoActors };

export function getChecklists(application: Application, draft = currentDraft(application), options = demoValidation) {
  const checks = evaluateChecklists(application, draft, options);
  const revision = application.revisions.at(-1);
  if (!isEditable(application.status) && revision?.presentation) checks.presentation = revision.presentation;
  if (!isEditable(application.status) && application.decision && application.decision.revision === revision?.number)
    checks.approval = application.decision.checks;
  if (application.activation.checks) checks.activation = application.activation.checks;
  return checks;
}

export function compilationIndicators(draft: Draft) {
  return [
    Boolean(draft.person && draft.identity),
    Boolean(draft.address && (draft.contact || draft.person === "minore")),
    draft.person === "adulto" || draft.person === "duplicato" ||
      Object.values(draft.references).some((value) => value === "raggiungibile" || value === "tutore"),
    Boolean(draft.career.length && draft.careerSource),
    Boolean(draft.requested && draft.proposed),
    draft.document === "ricevuto",
    Boolean(draft.notice && draft.declaration && draft.signer),
  ];
}

function phaseError(message: string, checks: ReturnType<typeof getChecklists>["presentation"]): Result {
  const missing = checks.find((check) => !check.passed);
  return { error: missing ? message + " " + missing.id + " · " + missing.label : message };
}

export type Command =
  | { type: "present"; draft: Draft }
  | { type: "review" }
  | { type: "check"; check: "office" | "education" | "representative" | "document"; passed: boolean }
  | { type: "integrate" | "reject"; reason: string }
  | { type: "approve" }
  | { type: "economy"; condition: Activation["economy"] }
  | { type: "identity"; confirmed: boolean }
  | { type: "evidence"; field: "contract" | "deferral" | "prerequisite"; value: EvidenceStatus }
  | { type: "activate" };
export type EnrollmentDemoRole = "Admin" | "Segreteria" | "Supervisore" | "Didattica" | "Amministrazione";
export const canReadEnrollmentDemo = (role: string, online = false): role is EnrollmentDemoRole =>
  role === "Admin" || role === "Segreteria" ||
  (online && ["Supervisore", "Didattica", "Amministrazione"].includes(role));

export function enrollmentDemoPermissions(role: EnrollmentDemoRole) {
  const office = role === "Segreteria";
  return { edit: office, decide: role === "Admin", activate: office };
}

export function enrollmentWorkflowPermissions(role: EnrollmentDemoRole, online = false) {
  const permissions = enrollmentDemoPermissions(role);
  return {
    ...permissions,
    education: online ? role === "Didattica" : permissions.edit,
    finance: online ? role === "Amministrazione" : permissions.edit,
  };
}

export function transitionEnrollmentDemo(role: EnrollmentDemoRole, application: Application, command: Command, options = demoValidation, online = false): Result {
  const permissions = enrollmentWorkflowPermissions(role, online);
  const permitted = (() => {
    switch (command.type) {
      case "approve":
      case "reject": return permissions.decide;
      case "activate":
      case "identity": return permissions.activate;
      case "economy": return permissions.finance;
      case "evidence": return command.field === "prerequisite" ? permissions.education : permissions.finance;
      case "check": return command.check === "education" ? permissions.education : permissions.edit;
      default: return permissions.edit;
    }
  })();
  if (!permitted) return { error: "Azione non consentita per questo ruolo demo." };

  return transition(application, command, options);
}

export type Result = { application: Application; error?: undefined } | { error: string; application?: undefined };

export function transition(application: Application, command: Command, options = demoValidation): Result {
  const revision = application.revisions.at(-1)?.number ?? 0;
  const draft = command.type === "present" ? command.draft : currentDraft(application);
  const checks = evaluateChecklists(application, draft, options);
  const decision = (kind: "approved" | "rejected") => ({ kind, revision, date: options.date,
    actor: options.actors.decision.role, minor: isMinor(application, draft, options), checks: checks.approval });
  const update = (patch: Partial<Application>, label?: string, number = revision): Result => ({
    application: { ...application, ...patch, events: label ? [...application.events, { label, revision: number }] : application.events },
  });
  switch (command.type) {
    case "present": {
      if (!isEditable(application.status)) break;
      const validation = validationStamp(application, draft, options);
      if (!validation || !phasePassed(checks.presentation)) return phaseError("Completa i requisiti di presentazione.", checks.presentation);
      return update({
        status: "presentata", draft: structuredClone(command.draft),
        draftVersion: (application.draftVersion ?? 0) + 1,
        revisions: [...application.revisions, { number: revision + 1, snapshot: structuredClone(draft), validation, presentation: checks.presentation }],
        approvedRevision: undefined,
        decision: undefined,
        priorDecisions: application.decision ? [...(application.priorDecisions ?? []), application.decision] : application.priorDecisions,
        activation: { economy: "da_verificare" },
        review: { ...emptyReview },
      }, "Domanda presentata", revision + 1);
    }
    case "review":
      if (application.status === "presentata") return update({ status: "in_verifica" }, "Verifica avviata");
      break;
    case "check":
      if (application.status === "in_verifica") return update({ review: { ...application.review, [command.check]: command.passed } });
      break;
    case "integrate":
    case "reject":
      if (application.status !== "in_verifica" &&
          !(command.type === "integrate" && application.status === "approvata" && !application.activation.reference)) break;
      if (options.expectedRevision !== undefined && options.expectedRevision !== revision)
        return { error: "È disponibile una revisione più recente." };
      if (command.type === "reject" && !allowed(options.actors.decision, "decide", "Admin", "Supervisore"))
        return { error: "Decisione non autorizzata." };
      if (command.type === "integrate" && !allowed(options.actors.office, "present", "Segreteria"))
        return { error: "Integrazione non autorizzata." };
      if (!command.reason) return { error: "Seleziona una motivazione sintetica." };
      return command.type === "integrate"
        ? update({ status: "integrazione", review: { ...emptyReview } }, "Integrazione richiesta · " + command.reason)
        : update({ status: "respinta", decision: decision("rejected") }, "Rifiuto simulato · " + command.reason);
    case "approve":
      if (application.status === "approvata" && application.approvedRevision === revision &&
          application.decision?.kind === "approved" && application.decision.revision === revision &&
          application.decision.actor === options.actors.decision.role &&
          (options.expectedRevision === undefined || options.expectedRevision === revision) &&
          allowed(options.actors.decision, "decide", "Admin", "Supervisore")) {
        return { application };
      }
      if (application.status !== "in_verifica") break;
      if (!phasePassed(checks.approval)) return phaseError("Completa i requisiti di approvazione.", checks.approval);
      return update({ status: "approvata", approvedRevision: revision, decision: decision("approved") }, "Approvazione simulata");
    case "economy":
      if (application.status === "approvata" && !application.activation.reference)
        return update({ activation: { ...application.activation, economy: command.condition } }, "Condizione economica aggiornata");
      break;
    case "identity":
      if (application.status === "approvata" && !application.activation.reference)
        return update({ activation: { ...application.activation, identityConfirmed: command.confirmed } }, "Controllo identità aggiornato");
      break;
    case "evidence":
      if (application.status !== "approvata" || application.activation.reference) break;
      return update({ activation: { ...application.activation, [command.field]: command.value,
        ...(command.field === "deferral" && { deferralExpires: command.value === "verified" ? "2026-12-31" : undefined }),
      } }, "Riscontro sintetico aggiornato");
    case "activate":
      if (application.status !== "approvata") break;
      if (application.activation.reference) {
        if (!allowed(options.actors.office, "activate", "Segreteria") ||
          (options.expectedRevision !== undefined && options.expectedRevision !== revision) ||
          !checks.activation.find(check => check.id === "ATT-07")?.passed) {
          return { error: "Il riferimento esistente non è utilizzabile per questa richiesta." };
        }
        return { application };
      }
      if (!phasePassed(checks.activation)) return phaseError("L’attivazione è sospesa. Controlla i requisiti mancanti.", checks.activation);
      return update({ activation: { ...application.activation, reference: "ATT-" + application.id, revision, checks: checks.activation } }, "Attivazione simulata");
  }
  return { error: "L’azione non è disponibile per lo stato corrente della pratica." };
}

export function activationLabel(application: Application, options = demoValidation) {
  if (application.activation.reference) return "Attivata · simulazione";
  if (application.status !== "approvata") return "Da avviare";
  return phasePassed(getChecklists(application, undefined, options).activation) ? "Da avviare" : "Attivazione sospesa";
}
