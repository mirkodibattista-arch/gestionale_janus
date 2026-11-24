import type { Application, Draft, Section } from "./enrollmentModel";

export type Phase = "presentation" | "approval" | "activation";
type RuleId = "PRE-01" | "PRE-02" | "PRE-03" | "PRE-04" | "PRE-05" | "PRE-06"
  | "APP-01" | "APP-02" | "APP-03" | "APP-04" | "APP-05" | "APP-06"
  | "ATT-01" | "ATT-02" | "ATT-03" | "ATT-04" | "ATT-05" | "ATT-06" | "ATT-07" | "ATT-08";
type Role = "Admin" | "Supervisore" | "Segreteria" | "Didattica" | "Amministrazione" | "Tutor" | "Studente";
type Permission = "present" | "decide" | "activate";
export type Actor = { role: Role; active: boolean; inScope: boolean; permissions: readonly Permission[] };
type Requirement = "required" | "not_required" | "unconfigured";
export type ValidationProfile = {
  id: string; version: number; offer: string; annuality?: string; published: boolean; presentationOpen?: boolean;
  declaration: Requirement; didactics: Requirement; documents: Requirement; contract: Requirement;
  representation: Requirement | "minor_or_representative";
  payment: "advance" | "deferred" | "not_required" | "unconfigured";
  prerequisite: Requirement;
  syntheticDeferralException?: true;
  compatibility: Readonly<Partial<Record<string, "compatible" | "incompatible">>> | "unconfigured";
};
export type ValidationCatalog = {
  profiles: readonly ValidationProfile[];
  admissibleOrigins: readonly string[];
  birthDates: Readonly<Record<string, string>>;
};
export type ValidationOptions = {
  catalog: ValidationCatalog; date: string;
  actors: Record<"office" | "decision", Actor>;
  applications?: readonly Application[];
  expectedRevision?: number;
  expectedDraftVersion?: number;
};
export type RuleStatus = "superato" | "da_completare" | "bloccante" | "derogabile" | "non_applicabile" | "non_configurato";
type Outcome = { status: RuleStatus; label: string; section?: Section };
export type Check = Outcome & {
  id: RuleId; version: number; phase: Phase; section: Section; owner: string; evidence: string;
  applicability: "si" | "no" | "da_determinare"; derogable: boolean; passed: boolean;
};
export type RuleVersions = Record<RuleId, number>;
export type ValidationStamp = { profileId: string; profileVersion: number; versions: RuleVersions; date: string };
type Context = {
  app: Application; draft: Draft; options: ValidationOptions; profile?: ValidationProfile;
  minor: boolean; ageKnown: boolean; reference: boolean; revision?: number; profileConflict: boolean;
};
type Rule = {
  phase: Phase; section: Section; owner: string; evidence: string; version: number;
  evaluate: (context: Context) => Outcome;
};

const pass = (label: string): Outcome => ({ status: "superato", label });
const missing = (label: string, section?: Section): Outcome => ({ status: "da_completare", label, section });
const block = (label: string, section?: Section): Outcome => ({ status: "bloccante", label, section });
const derogable = (label: string): Outcome => ({ status: "derogabile", label });
const skip = (label: string): Outcome => ({ status: "non_applicabile", label });
const unconfigured = (label: string): Outcome => ({ status: "non_configurato", label });

function required(setting: Requirement | undefined, name: string, evaluate: () => Outcome): Outcome {
  if (!setting || setting === "unconfigured") return unconfigured(name + " · configurazione da confermare");
  if (setting === "not_required") return skip(name + " · non richiesto dal profilo sintetico");
  return evaluate();
}

export function allowed(actor: Actor, permission: Permission, ...roles: Role[]) {
  return actor.active && actor.inScope && roles.includes(actor.role) && actor.permissions.includes(permission);
}

function context(app: Application, draft: Draft, options: ValidationOptions): Context {
  const frozen = app.status === "bozza" || app.status === "integrazione" ? undefined : app.revisions.at(-1)?.validation;
  const applicable = options.catalog.profiles.filter(profile => profile.offer === draft.requested);
  const published = applicable.filter(profile => profile.published);
  const matching = frozen
    ? applicable.filter(profile => profile.id === frozen.profileId && profile.version === frozen.profileVersion)
    : published.length ? published : applicable;
  const birth = options.catalog.birthDates[draft.person];
  const date = options.date;
  const ageKnown = Boolean(birth && date >= birth);
  const minor = ageKnown && Number(date.slice(0, 4)) - Number(birth.slice(0, 4)) -
    Number(date.slice(5) < birth.slice(5)) < 18;
  return { app, draft, options, profile: matching.length === 1 ? matching[0] : undefined,
    minor, ageKnown, reference: Object.values(draft.references).some(value => value === "raggiungibile" || value === "tutore"),
    revision: app.revisions.at(-1)?.number, profileConflict: matching.length > 1 };
}

const declarationValid = ({ draft, minor }: Context) => draft.notice === "consegnata" && draft.declaration === "acquisita" &&
  (draft.signer === "referente" || (!minor && draft.signer === "studente"));

function validDeferral(app: Application, date: string) {
  return app.activation.deferral === "verified" && Boolean(app.activation.deferralExpires && date <= app.activation.deferralExpires);
}

function duplicates(context: Context) {
  const { app, draft, options, profile } = context;
  return (options.applications ?? []).filter(candidate => {
    if (candidate.id === app.id || !candidate.activation.reference) return false;
    const identity = candidate.revisions.at(-1)?.snapshot.person;
    const stamp = candidate.revisions.at(-1)?.validation;
    const other = options.catalog.profiles.find(item => item.id === stamp?.profileId && item.version === stamp.profileVersion);
    return identity === draft.person && (!other?.annuality || other.annuality === profile?.annuality);
  });
}

const rules = {
  "PRE-01": { phase: "presentation", version: 1, section: "Anagrafica", owner: "Segreteria", evidence: "Profilo sintetico, anagrafica dichiarata e residenza demo",
    evaluate: ({ draft, ageKnown }) => !draft.person ? missing("Seleziona un profilo anagrafico sintetico")
      : !ageKnown ? block("La data anagrafica sintetica non è coerente con la data della pratica")
      : !draft.address ? missing("Indica una residenza", "Residenza e recapiti") : pass("Dati minimi sintetici presenti") },
  "PRE-02": { phase: "presentation", version: 1, section: "Residenza e recapiti", owner: "Segreteria", evidence: "Recapito o referente raggiungibile",
    evaluate: ({ draft, minor, reference }) => draft.contact === "raggiungibile" || (minor && reference)
      ? pass("Recapito raggiungibile ai fini della pratica")
      : minor ? missing("Indica un recapito o un referente raggiungibile", "Genitori e tutori") : missing("Indica un recapito raggiungibile") },
  "PRE-03": { phase: "presentation", version: 1, section: "Percorso JANUS", owner: "Segreteria e responsabile catalogo", evidence: "Offerta e annualità da catalogo",
    evaluate: ({ draft, profile }) => !draft.requested ? missing("Seleziona percorso e annualità")
      : !profile?.annuality || profile.presentationOpen === undefined ? unconfigured("Annualità o finestra del percorso da confermare")
      : !profile.presentationOpen ? block("Il percorso non è disponibile per l’annualità scelta") : pass("Offerta e annualità coerenti") },
  "PRE-04": { phase: "presentation", version: 1, section: "Privacy e dichiarazioni", owner: "Segreteria", evidence: "Informativa e dichiarazione demo v1 con attore",
    evaluate: c => required(c.profile?.declaration, "Dichiarazione in presentazione", () => declarationValid(c)
      ? pass("Informativa, dichiarazione e soggetto registrati") : missing("Completa dichiarazione, informativa e firmatario")) },
  "PRE-05": { phase: "presentation", version: 1, section: "Riepilogo", owner: "Segreteria", evidence: "Origine sintetica ammessa e collegamento univoco",
    evaluate: ({ app, options }) => !app.origin ? skip("Pratica di origine manuale")
      : !options.catalog.admissibleOrigins.includes(app.origin) || options.applications?.some(other => other.id !== app.id && other.origin === app.origin)
        ? block("L’origine non è utilizzabile per questa pratica") : pass("Origine Orientamento ammessa e tracciata") },
  "PRE-06": { phase: "presentation", version: 1, section: "Riepilogo", owner: "Responsabile catalogo e Segreteria", evidence: "Profilo pubblicato, permesso e versione attesa",
    evaluate: ({ app, profile, options, profileConflict }) => !allowed(options.actors.office, "present", "Segreteria") ? block("Presentazione non autorizzata")
      : options.expectedDraftVersion !== undefined && options.expectedDraftVersion !== (app.draftVersion ?? 0) ? block("La bozza è stata aggiornata. Ricarica la pratica")
      : profileConflict ? block("Più profili corrispondono alla pratica. Verifica il catalogo")
      : profile?.published ? pass("Profilo pubblicato e bozza coerente") : unconfigured("Profilo pubblicato da configurare") },
  "APP-01": { phase: "approval", version: 1, section: "Verifica e approvazione", owner: "Admin o Supervisore delegato", evidence: "Attore autorizzato e revisione corrente",
    evaluate: ({ app, options, revision }) => !allowed(options.actors.decision, "decide", "Admin", "Supervisore") ? block("Decisione non autorizzata")
      : options.expectedRevision !== undefined && options.expectedRevision !== revision ? block("È disponibile una revisione più recente")
      : revision === undefined || app.status !== "in_verifica" ? block("Avvia la verifica sulla revisione corrente")
      : !app.revisions.at(-1)?.validation ? unconfigured("Ripresenta la pratica per fissare le regole della revisione")
      : pass("Approvatore demo abilitato sulla revisione in verifica") },
  "APP-02": { phase: "approval", version: 1, section: "Verifica e approvazione", owner: "Segreteria", evidence: "Verifica di Segreteria sulla revisione",
    evaluate: ({ app }) => app.review.office ? pass("Verifica di Segreteria completata") : missing("Completa la verifica di Segreteria") },
  "APP-03": { phase: "approval", version: 1, section: "Carriera scolastica", owner: "Didattica", evidence: "Carriera, provenienza, proposta e riscontro didattico",
    evaluate: ({ app, draft, profile }) => required(profile?.didactics, "Verifica Didattica", () => !draft.proposed
      ? missing("Registra la proposta didattica", "Percorso JANUS")
      : app.review.education && draft.career.length && draft.careerSource ? pass("Valutazione Didattica registrata") : missing("Completa carriera e valutazione Didattica")) },
  "APP-04": { phase: "approval", version: 1, section: "Anagrafica", owner: "Segreteria", evidence: "Riconciliazione anagrafica e assenza di conflitti",
    evaluate: ({ draft }) => draft.identity === "conflitto" ? block("Risolvi il possibile duplicato prima di approvare")
      : draft.identity === "risolta" ? pass("Identità risolta nello scenario demo") : missing("Completa la verifica dell’identità") },
  "APP-05": { phase: "approval", version: 1, section: "Genitori e tutori", owner: "Segreteria", evidence: "Referente e verifica di rappresentanza sulla revisione",
    evaluate: ({ app, draft, minor, reference, profile }) => required(profile?.representation === "minor_or_representative"
      ? minor || draft.signer === "referente" ? "required" : "not_required" : profile?.representation,
      "Rappresentanza", () => app.review.representativeInvalid ? block("La rappresentanza risulta incompatibile o revocata")
        : !reference ? missing("Indica il rappresentante e completa i suoi dati")
        : app.review.representative ? pass("Rappresentanza verificata nello scenario") : missing("Verifica la rappresentanza per questa pratica", "Verifica e approvazione")) },
  "APP-06": { phase: "approval", version: 1, section: "Documenti", owner: "Segreteria e Didattica", evidence: "Facsimile verificato, informativa e dichiarazione",
    evaluate: c => required(c.profile?.documents, "Evidenze essenziali", () => c.app.review.documentInvalid || c.draft.document === "sostituire"
      ? block("Il facsimile deve essere sostituito") : c.draft.document !== "ricevuto" ? missing("Acquisisci il facsimile essenziale")
        : !c.app.review.document ? missing("Verifica il facsimile essenziale", "Verifica e approvazione")
          : declarationValid(c) ? pass("Evidenze e dichiarazioni essenziali verificate")
            : missing("Registra informativa, dichiarazione e firmatario", "Privacy e dichiarazioni")) },
  "ATT-01": { phase: "activation", version: 1, section: "Verifica e approvazione", owner: "Segreteria, Admin o Supervisore delegato", evidence: "Decisione sulla revisione corrente, non revocata",
    evaluate: (c: Context): Outcome => {
      const { app, options, revision } = c;
      const stamp = app.revisions.at(-1)?.validation;
      if (!allowed(options.actors.office, "activate", "Segreteria")) return block("Attivazione non autorizzata");
      if (!stamp || !app.decision || revision !== app.approvedRevision || app.decision.revision !== revision ||
          app.status !== "approvata" || app.activation.approvalRevoked || app.decision.kind !== "approved" ||
          (options.expectedRevision !== undefined && options.expectedRevision !== revision)) return block("Serve una decisione valida sulla revisione corrente");
      const evidence = [rules["APP-05"].evaluate(c), rules["APP-06"].evaluate(c)];
      if (evidence.some(outcome => outcome.status !== "superato" && outcome.status !== "non_applicabile"))
        return block("Rivaluta le evidenze di rappresentanza o documentali prima dell’attivazione");
      if (app.decision.minor !== c.minor) {
        const representationRequired = c.profile?.representation === "required" ||
          (c.profile?.representation === "minor_or_representative" && (c.minor || c.draft.signer === "referente"));
        if (!declarationValid(c) || (representationRequired && !app.review.representative)) {
          return block("La fascia d’età è cambiata. Rivaluta rappresentanza e dichiarazioni prima dell’attivazione");
        }
      }
      return pass("Decisione valida sulla revisione corrente");
    } },
  "ATT-02": { phase: "activation", version: 1, section: "Anagrafica", owner: "Segreteria", evidence: "Identità riconciliata e conferma corrente",
    evaluate: ({ app, draft }) => draft.identity === "risolta" && app.activation.identityConfirmed !== false
      ? pass("Identità risolta e assenza di conflitti") : block("Risolvi o riconferma l’identità prima dell’attivazione", "Attivazione") },
  "ATT-03": { phase: "activation", version: 1, section: "Attivazione", owner: "Amministrazione", evidence: "Stato del contratto e delle firme nel caso sintetico",
    evaluate: ({ app, profile }) => required(profile?.contract, "Contratto", () => app.activation.contract === "invalid"
      ? block("Il contratto o il firmatario è incompatibile") : app.activation.contract === "verified" ? pass("Contratto demo completo") : missing("Completa il contratto richiesto")) },
  "ATT-04": { phase: "activation", version: 1, section: "Attivazione", owner: "Amministrazione", evidence: "Riscontro sintetico del pagamento esigibile",
    evaluate: ({ app, profile, options }) => !profile || profile.payment === "unconfigured" ? unconfigured("Condizione economica da confermare")
      : profile.payment === "not_required" || (profile.payment === "deferred" && validDeferral(app, options.date))
        ? skip("Nessun pagamento anticipato dovuto nel caso sintetico")
        : app.activation.economy === "verificata" ? pass("Pagamento demo verificato") : missing("Il pagamento richiesto è in attesa di verifica") },
  "ATT-05": { phase: "activation", version: 1, section: "Attivazione", owner: "Amministrazione", evidence: "Accordo sintetico di dilazione e scadenza",
    evaluate: ({ app, options, profile }) => !profile || profile.payment === "unconfigured" ? unconfigured("Procedura di dilazione da confermare")
      : profile.payment !== "deferred" ? skip("Dilazione assente dal profilo sintetico")
        : app.activation.deferral === "invalid" || (app.activation.deferralExpires && options.date > app.activation.deferralExpires)
          ? block("L’accordo di dilazione è invalido o scaduto")
          : validDeferral(app, options.date) ? pass("Dilazione demo verificata. Nessun incasso registrato")
            : profile.syntheticDeferralException
              ? derogable("Serve un’autorizzazione alla dilazione eccezionale. Concessione non configurata")
              : missing("Acquisisci l’accordo di dilazione e la sua scadenza") },
  "ATT-06": { phase: "activation", version: 1, section: "Percorso JANUS", owner: "Segreteria e Didattica", evidence: "Iscrizioni concorrenti e matrice sintetica",
    evaluate: c => {
      if (!c.profile || c.profile.compatibility === "unconfigured") return unconfigured("Matrice delle compatibilità da confermare");
      const active = duplicates(c);
      const matrix = c.profile.compatibility;
      const outcomes = active.map(other => {
        const revision = other.revisions.at(-1);
        return revision?.validation ? matrix[revision.snapshot.requested] : undefined;
      });
      if (outcomes.includes("incompatible")) return block("È presente un’iscrizione contemporanea incompatibile");
      if (outcomes.includes(undefined)) return block("Verifica la compatibilità delle iscrizioni contemporanee");
      return active.length ? pass("Iscrizioni contemporanee compatibili nel catalogo demo") : skip("Nessuna iscrizione contemporanea nel caso demo");
    } },
  "ATT-07": { phase: "activation", version: 1, section: "Attivazione", owner: "Motore locale", evidence: "Coerenza tra domanda, revisione, decisione e riferimento",
    evaluate: ({ app, revision }) => !app.id || (app.activation.reference && (app.activation.reference !== "ATT-" + app.id ||
      app.activation.revision !== revision)) ? block("Aggiorna lo stato della pratica. Il riferimento è incoerente")
      : pass(app.activation.reference ? "Riferimento unico già registrato" : "Nessuna attivazione duplicata") },
  "ATT-08": { phase: "activation", version: 1, section: "Carriera scolastica", owner: "Didattica", evidence: "Prerequisito didattico sintetico",
    evaluate: ({ app, profile }) => required(profile?.prerequisite, "Prerequisito didattico", () => app.activation.prerequisite === "invalid"
      ? block("Il prerequisito didattico risulta incompatibile") : app.activation.prerequisite === "verified"
        ? pass("Prerequisito didattico verificato") : missing("Completa il prerequisito didattico", "Attivazione")) },
} satisfies Record<RuleId, Rule>;

const entries = Object.entries(rules) as [RuleId, Rule][];
function versions(): RuleVersions {
  return Object.fromEntries(entries.map(([id, rule]) => [id, rule.version])) as RuleVersions;
}

export function validationStamp(app: Application, draft: Draft, options: ValidationOptions): ValidationStamp | undefined {
  const profile = context(app, draft, options).profile;
  if (profile?.published) return { profileId: profile.id, profileVersion: profile.version, versions: versions(), date: options.date };
}

export function evaluateChecklists(app: Application, draft: Draft, options: ValidationOptions): Record<Phase, Check[]> {
  const ctx = context(app, draft, options);
  const result: Record<Phase, Check[]> = { presentation: [], approval: [], activation: [] };
  const frozen = app.status === "bozza" || app.status === "integrazione" ? undefined : app.revisions.at(-1)?.validation;
  for (const [id, rule] of entries) {
    const version = frozen?.versions[id] ?? rule.version;
    const outcome = frozen && (!ctx.profile || version !== rule.version)
      ? unconfigured("Profilo o versione della regola archiviata non disponibile")
      : rule.evaluate(ctx);
    result[rule.phase].push({
      ...outcome, id, version, phase: rule.phase, section: outcome.section ?? rule.section,
      owner: rule.owner, evidence: rule.evidence, derogable: id === "ATT-05" && ctx.profile?.syntheticDeferralException === true,
      applicability: outcome.status === "non_applicabile" ? "no" : outcome.status === "non_configurato" ? "da_determinare" : "si",
      passed: outcome.status === "superato" || outcome.status === "non_applicabile",
    });
  }
  return result;
}

export function phasePassed(checks: Check[]) {
  return checks.every(check => check.passed);
}

export function isMinor(app: Application, draft: Draft, options: ValidationOptions) {
  return context(app, draft, options).minor;
}
