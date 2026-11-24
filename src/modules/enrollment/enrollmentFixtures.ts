import { createApplication, emptyDraft, transition, type Draft, type Review } from "./enrollmentModel";

export const people = {
  adulto: "Caso Adulto 01",
  minore: "Caso Minore 02",
  duplicato: "Caso Anagrafica Duplicata 03",
};

export const references = { referente1: "Referente sintetico A", referente2: "Referente sintetico B", tutore: "Tutore sintetico C" };
export const offers = { digitale: "2026/27 · Percorso digitale demo", assistito: "2026/27 · Percorso assistito demo", differito: "2026/27 · Percorso con dilazione demo", da_confermare: "Tipologia istituzionale da confermare" };
export const careers = { biennio: "Biennio · Istituto Esempio A", triennio: "Terzo anno · Istituto Esempio B" };
export const reasons = ["Aggiornare le evidenze della pratica", "Chiarire il percorso richiesto", "Requisito del caso di prova non soddisfatto"];

export const completeDraft: Draft = {
  ...emptyDraft, person: "adulto", identity: "risolta", address: "residenza1", contact: "raggiungibile",
  career: ["biennio"], careerSource: "documentata", requested: "digitale", proposed: "assistito",
  document: "ricevuto", notice: "consegnata", declaration: "acquisita", signer: "studente",
};

export const orientationRequests = [
  { id: "ORI-DEMO-01", title: "Caso Minore 02", suitable: true, draft: {
    ...emptyDraft, person: "minore", address: "residenza2", references: { referente1: "raggiungibile" }, requested: "digitale",
  } },
  { id: "ORI-DEMO-02", title: "Caso Adulto 01", suitable: true, draft: completeDraft },
  { id: "ORI-DEMO-03", title: "Richiesta dimostrativa incompleta", suitable: false, draft: emptyDraft },
] satisfies { id: string; title: string; suitable: boolean; draft: Draft }[];

export function seededApplications() {
  const adult = createApplication("demo-001", completeDraft);
  const converted = createApplication("demo-002", orientationRequests[1].draft, orientationRequests[1].id);
  const presented = transition(adult, { type: "present", draft: completeDraft }).application!;
  let reviewed = transition(presented, { type: "review" }).application!;
  for (const check of ["office", "education", "document"] satisfies (keyof Review)[]) {
    reviewed = transition(reviewed, { type: "check", check, passed: true }).application!;
  }
  const suspended = transition(reviewed, { type: "approve" }).application!;
  const rejected = transition({ ...reviewed, id: "demo-003" }, { type: "reject", reason: reasons[2] }).application!;
  const duplicate = createApplication("demo-004", { ...completeDraft, person: "duplicato", identity: "conflitto" });
  const readyForDecision = { ...reviewed, id: "demo-005" };
  return [suspended, converted, rejected, duplicate, readyForDecision];
}
