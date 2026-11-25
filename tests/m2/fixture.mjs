export const synthId = number => "00000000-0000-4000-8000-000000000" + String(number).padStart(3, "0");

export function configuration(day) {
  const calendar = {
    servizio_dal: day(-2), servizio_al: day(30),
    iscrizioni_dal: day(-5), iscrizioni_al: day(2),
  };
  const requirement = (codice, tipo, fase, condizione) => ({
    codice, tipo, fase, condizione, obbligatorio: true, versione_testo: "SINT-V1",
  });
  return {
    annuality: { ...calendar, codice: "SINT-ANNO", durante_servizio: true, riferimento: "SINT-CALENDARIO" },
    profile: {
      codice: "SINT-PROFILO", dichiarazione: "richiesto", didattica: "richiesto",
      documenti: "richiesto", rappresentanza: "minore_o_rappresentante",
      requisiti: [
        requirement("DIC", "dichiarazione", "PRE", "tutti"),
        requirement("ID", "documento", "APP", "tutti"),
        requirement("MIN", "documento", "APP", "minore"),
      ],
    },
    offer: {
      ...calendar, codice: "SINT-OFFERTA", indirizzo: "CF-09", articolazione: "ART-AFM-RIM",
      gold: "gold_digital", massimo: 2, conferma_didattica: "SINT-DID",
      conferma_amministrativa: "SINT-AMM", criterio_compatibilita: "SINT-COMP", classi: [1, 2, 3, 4],
      coppie_classi: [
        { a: 1, b: 2, ammessa: true, riferimento: "SINT-PAIR" },
        { a: 2, b: 3, ammessa: false, riferimento: "SINT-PAIR" },
      ],
    },
  };
}
