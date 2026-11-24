import type { Actor, ValidationCatalog, ValidationProfile } from "./enrollmentValidation";

const base = {
  version: 1, published: true, annuality: "2026/27", presentationOpen: true,
  declaration: "not_required", didactics: "required", representation: "minor_or_representative",
  documents: "required", contract: "not_required", payment: "advance", prerequisite: "not_required",
  compatibility: { digitale: "incompatible", assistito: "compatible", differito: "compatible" },
} as const satisfies Omit<ValidationProfile, "id" | "offer">;

export const demoCatalog: ValidationCatalog = {
  profiles: [
    { ...base, id: "DEMO-DIGITALE", offer: "digitale" },
    { ...base, id: "DEMO-ASSISTITO", offer: "assistito", published: false },
    { ...base, id: "DEMO-ASSISTITO", offer: "assistito", version: 2, contract: "required", prerequisite: "required",
      declaration: "required", compatibility: { digitale: "compatible", assistito: "incompatible", differito: "compatible" } },
    { ...base, id: "DEMO-DIFFERITO", offer: "differito", payment: "deferred",
      compatibility: { digitale: "compatible", assistito: "compatible", differito: "incompatible" } },
    { id: "DA-CONFERMARE", version: 1, published: false, offer: "da_confermare",
      declaration: "unconfigured", didactics: "unconfigured", representation: "unconfigured",
      documents: "unconfigured", contract: "unconfigured", payment: "unconfigured",
      prerequisite: "unconfigured", compatibility: "unconfigured" },
  ],
  admissibleOrigins: ["ORI-DEMO-01", "ORI-DEMO-02"],
  birthDates: { adulto: "2000-01-01", minore: "2010-11-23", duplicato: "2000-01-01" },
};

// Fixed scenario date and permissions used only inside the local prototype.
export const demoDate = "2026-11-23";
export const demoActors = {
  office: { role: "Segreteria", active: true, inScope: true, permissions: ["present", "activate"] },
  decision: { role: "Admin", active: true, inScope: true, permissions: ["decide"] },
} satisfies Record<string, Actor>;
