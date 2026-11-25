import { configuration, synthId } from "../m2/fixture.mjs";

export const adminId = 101;
export const officeId = 102;
export const recorderId = 107;
export const verifierId = 112;
export { synthId };

export function businessFixtures(day) {
  const catalog = configuration(day);
  const offers = [
    { gold: "gold_digital", codice: "SINT-DIGITALE", indirizzo: "CF-01", offset: 35 },
    { gold: "gold_digital", codice: "SINT-AFMRIM", indirizzo: "CF-09", articolazione: "ART-AFM-RIM", offset: 70 },
    { gold: "gold_experience", codice: "SINT-EXPERIENCE", indirizzo: "CF-04", offset: 105 },
    { gold: "gold_academy_live", codice: "SINT-ACADEMY", indirizzo: "CF-11", offset: 140 },
  ];
  const plan = (amount, paidInInstallments = false) => ({
    piano: paidInInstallments ? "rateale" : "unica",
    mezzo: "bonifico",
    contratto: "SINT-CONTRATTO-V1",
    rate: paidInInstallments
      ? [{ numero: 1, importo: 20000, scadenza: day(-4) },
        { numero: 2, importo: amount - 20000, scadenza: day(-1) }]
      : [{ numero: 1, importo: amount, scadenza: day(3) }],
  });
  return { catalog, offers, plan };
}
