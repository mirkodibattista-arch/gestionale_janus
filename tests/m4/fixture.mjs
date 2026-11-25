import { configuration, synthId } from "../m2/fixture.mjs";

export { synthId };
export const A=101, S=102, S2=103, D=106, R=107, V=112;
export const rep = {
  referente_codice: "SINTREP000000001",
  referente_nome: "SINT-TUTORE",
  referente_cognome: "SINT-FAMIGLIA",
  relazione: "tutore_legale",
};
export const identifier = n => "SINT-" + String(n).padStart(12,"0");
export function person(n, minor = false) {
  return {
    nome: "SINT-NOME-" + n, cognome: "SINT-COGNOME-" + n, comune_residenza: "SINT-COMUNE",
    provincia_residenza: "RM", email: "m4@example.test", data_nascita: minor ? "2015-01-01" : "1990-01-01",
  };
}

export function setup(day) {
  const { offer, profile } = configuration(day);
  profile.didattica = "non_richiesto";
  const offers = [
    ["UNO","CF-01","gold_digital",30,60],
    ["DUE","CF-04","gold_digital",45,75],
    ["TRE","CF-05","gold_digital",48,77],
    ["DOPO","CF-03","gold_digital",90,120],
    ["SENZA","CF-06","gold_experience",130,150],
    ["DILAZIONE","CF-07","gold_academy_live",160,180],
  ].map(([name, indirizzo, gold, from, to]) => ({
    key: name, from, to,
    config: { ...offer, codice:"SINT-OFFERTA-"+name, indirizzo, articolazione:null, gold,
      servizio_dal:day(from), servizio_al:day(to), iscrizioni_dal:day(-5), iscrizioni_al:day(3) },
  }));
  return {profile,offers};
}
