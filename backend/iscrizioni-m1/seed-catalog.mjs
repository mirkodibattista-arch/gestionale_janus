export async function seedCatalog(db, a, sid) {
  const m2 = async (op, p) => (await db`select janus_catalogo.esegui(${a}::uuid,${sid}::uuid,${op},${db.json(p)}::jsonb) item`)[0].item;
  const m3 = async (op, p) => (await db`select janus_economia.esegui(${a}::uuid,${sid}::uuid,${op},${db.json(p)}::jsonb) item`)[0].item;
  const [clock] = await db`select janus_economia.oggi()::text today`;
  const day = offset => {
    const d=new Date(clock.today+"T00:00:00Z");
    d.setUTCDate(d.getUTCDate()+offset);
    return d.toISOString().slice(0,10);
  };
  const dates={servizio_dal:day(30),servizio_al:day(60),iscrizioni_dal:day(-3),iscrizioni_al:day(15)};
  const year=await m2("annualita",{codice:"SINT-ANNO-M5",...dates,durante_servizio:false,riferimento:"SINT-CALENDARIO"});
  const profile=await m2("profilo",{codice:"SINT-PROFILO-M5",dichiarazione:"richiesto",didattica:"non_richiesto",
    documenti:"richiesto",rappresentanza:"minore_o_rappresentante",requisiti:[
      {codice:"DIC",tipo:"dichiarazione",fase:"PRE",condizione:"tutti",obbligatorio:true,versione_testo:"SINT-V1"},
      {codice:"ID",tipo:"documento",fase:"APP",condizione:"tutti",obbligatorio:true,versione_testo:"SINT-V1"},
    ]});
  const off=await m2("offerta",{codice:"SINT-OFFERTA-M5",...dates,indirizzo:"CF-01",gold:"gold_digital",
    annualita_id:year.id,profilo_id:profile.id,massimo:1,conferma_didattica:"SINT-DIDATTICA",
    conferma_amministrativa:"SINT-AMMINISTRAZIONE",criterio_compatibilita:"SINT-COMPATIBILITA",classi:[1,2,3,4,5]});
  for (const op of ["autorizza","pubblica"]) {
    const result=await m2(op,{offerta_id:off.id,...(op==="autorizza"?{riferimento:"SINT-AUTORIZZA"}:{})});
    if (result.id!==off.id) throw Error("L'offerta sintetica è bloccata.");
  }
  await db`select janus_attivazione.esegui(${a}::uuid,${sid}::uuid,'configuraprerequisito',
    ${db.json({offerta:off.id,richiesto:true,fonte:"SINT-PREREQUISITO"})}::jsonb)`;
  const tariff=await m3("tariffa",{gold:"gold_digital",base:50000,dal:day(-3),riferimento:"SINT-LISTINO"});
  await m3("pubblicatariffa",{id:tariff.id});
  await m3("politica",{gold:"gold_digital",dal:day(-3),al:day(60),contratto:"richiesto",anticipo:"soglia",minimo:20000,riferimento:"SINT-POLITICA"});
}
