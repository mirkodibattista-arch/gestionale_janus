import { useEffect, useRef, useState, type ReactNode } from "react";
import { DashboardLayout } from "../../layouts/DashboardLayout";
import { navigate } from "../../routing/routes";
import type { AuthSession } from "../auth/types";
import { sections } from "../enrollment/enrollmentModel";
import { activationKey, LocalApiError, persistentAdapter as api, type Detail, type Draft, type Filters, type Listing,
  type Offer, type Operator, type Orientation, type Outcome, type Rules, type State, type Student } from "./api";
import "./local-campus.css";

const index = "/campus/iscrizioni";
const detailPath = (id:string) => index+"/"+id;
const labels: Record<State,string> = {bozza:"Bozza",presentata:"Presentata",verifica:"In verifica",
  integrazione:"Integrazione richiesta",approvata:"Approvata",respinta:"Respinta",attivata:"Attivata"};
const euros = (c:number) => new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"}).format(c/100);
const when = (iso:string) => new Date(iso).toLocaleString("it-IT");
const str = (f:FormData,k:string)=>String(f.get(k)??"").trim();
const err = (e:unknown)=>e instanceof Error?e.message:"Operazione non riuscita.";
const timestamp = (value:string)=>new Date(value).toISOString();

function Status({state}:{state:State}) {
  return <span className="en-status" data-status={state}>{labels[state]}</span>;
}
function RulesView({title,rules}:{title:string;rules?:Rules}) {
  return <section className="local-rules" aria-label={title}><h3>{title}</h3>
    {rules && Object.keys(rules).length ? <ul>{Object.entries(rules).sort(([a],[b])=>a.localeCompare(b)).map(([id,rule])=>
      <li key={id} data-rule={id} data-blocked={rule.bloccante}><strong>{id}</strong>
        <span>{rule.esito.replaceAll("_"," ")}</span></li>)}</ul> : <p>Valutazione del server ancora assente.</p>}
  </section>;
}

function useCommand(refresh:()=>void) {
  const executing=useRef(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState<{text:string;error:boolean}|null>(null);
  const [result,setResult]=useState<Outcome|null>(null);
  async function run(command:()=>Promise<unknown>, success="Operazione confermata dal server.") {
    if (executing.current) return;
    executing.current=true;setBusy(true);setNotice(null);setResult(null);
    try {
      const value=await command();
      if (value && typeof value==="object" && "regole" in value) {
        const outcome=value as Outcome;
        setResult(outcome);
        setNotice(outcome.esito==="bloccata"
          ? {text:"Operazione bloccata. Controlla le regole e i riscontri della revisione.",error:true}
          : {text:success,error:false});
      } else { setNotice({text:success,error:false}); }
      refresh();
    } catch (error) { setNotice({text:err(error),error:true}); }
    finally { executing.current=false;setBusy(false); }
  }
  const clear=()=>{setNotice(null);setResult(null);};
  return {busy,notice,result,run,clear};
}

function Form({title,action,submit,busy,children}:{title:string;action:string;submit:(f:FormData)=>void;busy:boolean;children?:ReactNode}) {
  return <form className="local-form" aria-label={title} onSubmit={e=>{e.preventDefault();submit(new FormData(e.currentTarget));}}>
    <h3>{title}</h3><div className="local-fields">{children}</div><button className="cp-button" disabled={busy}>{action}</button>
  </form>;
}
function Text({name,label,type="text",initial,required=true}:{name:string;label:string;type?:string;initial?:string;required?:boolean}) {
  return <label>{label}<input name={name} type={type} defaultValue={initial} required={required} /></label>;
}
function Select({name,label,options,initial,required=true}:{name:string;label:string;options:[string,string][];initial?:string;required?:boolean}) {
  return <label>{label}<select name={name} defaultValue={initial??""} required={required}>
    <option value="">Seleziona</option>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}
  </select></label>;
}
function OperatorSelect({operators,role,label}:{operators:Operator[];role:string;label:string}) {
  return <Select name="utente" label={label} options={operators.filter(x=>x.ruolo===role).map(x=>[x.id,x.email])} />;
}
function Notice({notice}:{notice:{text:string;error:boolean}|null}) {
  return notice && <p className={notice.error?"local-error":"local-success"} role={notice.error?"alert":"status"}>{notice.text}</p>;
}

function Index({session,dashboard=false}:{session:AuthSession;dashboard?:boolean}) {
  const [filters,setFilters]=useState<Filters>({pagina:0});
  const [listing,setListing]=useState<Listing|null>(null);
  const [error,setError]=useState("");
  const [tick,reload]=useState(0);
  const [orientation,setOrientation]=useState(false);
  const [sources,setSources]=useState<Orientation[]>([]);
  const [sourceQuery,setSourceQuery]=useState("");
  const command=useCommand(()=>reload(n=>n+1));
  const office=session.role==="Segreteria", admin=session.role==="Admin";
  useEffect(()=>{
    let active=true;
    setError("");
    api.call("campus-locale","elenco",filters).then(data=>{if(active)setListing(data);}).catch(e=>{
      if(active){setListing(null);setError(err(e));}
    });
    return ()=>{active=false;};
  },[filters,tick]);
  useEffect(()=>{
    if(!orientation)return;
    let active=true;
    api.call("campus-locale","orientamento",{q:sourceQuery}).then(data=>{if(active)setSources(data);})
      .catch(e=>{if(active){setSources([]);setError(err(e));}});
    return ()=>{active=false;};
  },[orientation,sourceQuery,tick]);
  const set=(key:keyof Filters,value:string)=>setFilters(old=>({...old,[key]:value,pagina:0}));
  const open=(id:string)=>navigate(detailPath(id));
  const create=(source?:string)=>void command.run(async()=>{
    const row=source?await api.call("pratiche","converti",{richiesta_id:source}):await api.call("pratiche","crea",{dati:{}});
    open(row.id);
  });
  return <div className="en-root local-campus">
    <Notice notice={command.notice}/>{error && <p role="alert" className="local-error">{error}</p>}
    <div className="local-actions">
      {office && <button className="cp-button" disabled={command.busy} onClick={()=>create()}>Nuova pratica</button>}
      {(office||admin) && <button className="cp-button" aria-expanded={orientation} onClick={()=>setOrientation(x=>!x)}>Richieste di Orientamento</button>}
      <button className="cp-button" onClick={()=>reload(n=>n+1)}>Aggiorna elenco</button>
    </div>
    {orientation && <section className="en-panel local-panel"><h2>Richieste di Orientamento sintetiche</h2>
      <label>Cerca in Orientamento <input value={sourceQuery} onChange={e=>setSourceQuery(e.target.value)}/></label>
      <ul className="local-list">{sources.map(s=><li key={s.id}><span>{s.nome} {s.cognome} · {s.indirizzo_interesse} · {s.stato}</span>
        {s.pratica ? <a href={detailPath(s.pratica)}>Apri pratica</a> : office &&
          <button className="cp-button" disabled={command.busy} onClick={()=>create(s.id)}>Converti richiesta</button>}</li>)}</ul>
      {!sources.length && <p>Nessuna richiesta nel tuo perimetro.</p>}
    </section>}
    <section className="en-panel local-panel" aria-label="Elenco pratiche">
      <h2>{dashboard?"Pratiche nel tuo perimetro":"Elenco pratiche"}</h2>
      {listing && <div className="local-counts">{Object.entries(labels).map(([code,label])=>
        <span key={code}><b>{listing.contatori[code as State]??0}</b> {label}</span>)}</div>}
      <div className="local-fields">
        <label>Cerca pratiche<input value={filters.q??""} onChange={e=>set("q",e.target.value)} /></label>
        <label>Stato<select value={filters.stato??""} onChange={e=>set("stato",e.target.value)}>
          <option value="">Tutti gli stati</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Origine<select value={filters.origine??""} onChange={e=>set("origine",e.target.value)}><option value="">Tutte</option>
          <option value="manuale">Manuale</option><option value="orientamento">Orientamento</option></select></label>
        <label>Modalità Gold<select value={filters.gold??""} onChange={e=>set("gold",e.target.value)}><option value="">Tutte</option>
          <option value="gold_digital">Gold Digital</option><option value="gold_academy_live">Gold Academy Live</option>
          <option value="gold_experience">Gold Experience</option></select></label>
        <label>Annualità<select value={filters.annualita??""} onChange={e=>set("annualita",e.target.value)}><option value="">Tutte</option>
          {listing?.annualita.map(year=><option key={year}>{year}</option>)}</select></label>
        <label>Ordinamento<select value={filters.ordine??"recente"} onChange={e=>set("ordine",e.target.value)}><option value="recente">Più recenti</option>
          <option value="meno-recente">Meno recenti</option><option value="nome">Cognome</option></select></label>
      </div>
      <button className="cp-button" onClick={()=>setFilters({pagina:0})}>Azzera filtri</button>
      {listing ? <><p role="status">{listing.totale} pratiche corrispondenti</p><ul className="local-list">{listing.righe.map(row=><li key={row.id}>
        <span><strong>M1-{row.codice}</strong> · {[row.nome,row.cognome].filter(Boolean).join(" ") || (row.assegnata_a?"Pratica":"Da assegnare")}</span>
        <Status state={row.stato}/>
        {(!office || row.assegnata_a===session.user.id) && <a href={detailPath(row.id)}>Apri M1-{row.codice}</a>}</li>)}</ul>
        <div className="local-actions">
          <button className="cp-button" disabled={!filters.pagina} onClick={()=>setFilters(x=>({...x,pagina:(x.pagina??0)-1}))}>Pagina precedente</button>
          <button className="cp-button" disabled={listing.totale<=((filters.pagina??0)+1)*25} onClick={()=>setFilters(x=>({...x,pagina:(x.pagina??0)+1}))}>Pagina successiva</button>
        </div></> : !error && <p role="status">Caricamento dal server…</p>}
    </section>
  </div>;
}

const draftFields: [keyof Draft,string,string?][] = [
  ["nome","Nome"],["cognome","Cognome"],["data_nascita","Data di nascita","date"],["email","Email studente","email"],
  ["telefono","Telefono"],["comune_residenza","Comune di residenza"],["provincia_residenza","Provincia di residenza"],
];
function EditDraft({dati,submit,busy}:{dati:Draft;submit:(draft:Draft)=>void;busy:boolean}) {
  return <Form title="Dati della bozza" action="Salva bozza" busy={busy} submit={data=>{
    const draft={...dati};
    for(const [key] of draftFields) {const value=str(data,key);if(value)draft[key]=value;else delete draft[key];}
    submit(draft);
  }}>
    {draftFields.map(([key,label,type])=><Text key={key} name={key} label={label} type={type} initial={dati[key]} required={false}/>)}
  </Form>;
}
function OfferForm({offers,busy,submit}:{offers:Offer[];busy:boolean;submit:(o:Offer,classes:number[],rep:string)=>void}) {
  const [offerId,setOffer]=useState("");
  const offer=offers.find(x=>x.id===offerId);
  return <Form title="Offerta e classi" action="Collega offerta" busy={busy||!offer} submit={f=>{
    if(offer)submit(offer,f.getAll("classe").map(Number),str(f,"rappresentante"));
  }}>
    <label>Offerta formativa<select value={offerId} onChange={e=>setOffer(e.target.value)} required>
      <option value="">Seleziona</option>{offers.map(o=><option key={o.id} value={o.id}>{o.indirizzo}{o.articolazione?" · "+o.articolazione:""} · {o.gold} · {o.annualita}</option>)}
    </select></label>
    {offer && <fieldset key={offer.id}><legend>Classi curricolari</legend>{offer.classi.map(n=><label className="local-check" key={n}>
      <input type="checkbox" name="classe" value={n}/> Classe {n}</label>)}</fieldset>}
    <Text name="rappresentante" label="UUID rappresentante sintetico, se firma" required={false}/>
  </Form>;
}

type Control = ReturnType<typeof useCommand>;
function EvidenceEditor({d,control}:{d:Detail;control:Control}) {
  const [kind,setKind]=useState("recapito");
  const version={id:d.id,versione:d.versione,revisione:d.revisione!};
  const p=d.proposta!;
  const required=d.requisiti.filter(r=>r.tipo===kind);
  const submit=(f:FormData)=>{
    const ref=str(f,"requisito"), raw=str(f,"riferimento");
    const req=d.requisiti.find(r=>r.codice===ref);
    const rep=p.rappresentante;
    const details = {
      recapito:{soggetto:rep?"rappresentante":"proprio",...(rep?{soggetto_id:rep}:{})},
      dichiarazione:{testo:req?.versione_testo??"",informativa:raw,firmatario:p.firma,...(rep?{soggetto_id:rep}:{})},
      segreteria:{verifica_completa:true},
      identita:{identificatore:raw,conflitti:false},
      rappresentanza:{soggetto_id:rep,titolo:raw,potere_dichiarare:true},
      documento:{facsimile:raw,testo:req?.versione_testo??"",finalizzato:true},
    } as const;
    const tipo=kind as keyof typeof details;
    void control.run(()=>api.call("iscrizioni-m2","evidenza",{...version,tipo,esito:"confermata",
      fonte:str(f,"fonte"),dettagli:details[tipo],...(ref?{requisito:ref}:{}),
      ...(str(f,"valida_fino")?{valida_fino:timestamp(str(f,"valida_fino"))}:{})}),"Evidenza registrata.");
  };
  return <Form title="Evidenze della revisione" action="Registra evidenza" submit={submit} busy={control.busy}>
    <label>Tipo evidenza <select value={kind} onChange={e=>setKind(e.target.value)}>
      <option value="recapito">Recapito verificato</option><option value="dichiarazione">Dichiarazione</option>
      {d.stato==="verifica" && <><option value="segreteria">Verifica Segreteria</option>
        <option value="identita">Identità senza conflitti</option><option value="documento">Documento finalizzato</option>
        {p.rappresentante && <option value="rappresentanza">Rappresentanza verificata</option>}</>}
    </select></label>
    {required.length>0 && <Select key={kind} name="requisito" label="Requisito" options={required.map(r=>[r.codice,r.codice+" · "+r.condizione])}/>}
    {["dichiarazione","identita","rappresentanza","documento"].includes(kind) &&
      <Text key={kind} name="riferimento" label={kind==="identita"?"Identificativo forte sintetico":"Riferimento evidenza"} />}
    {kind==="rappresentanza" && <Text name="valida_fino" label="Valida fino al" type="datetime-local"/>}
    <Text name="fonte" label="Fonte sintetica" initial="SINT-VERIFICA"/>
  </Form>;
}

function AdminCommands({d,operators,c}:{d:Detail;operators:Operator[];c:Control}) {
  const [mode,setMode]=useState("nuovo");
  const rev={id:d.id,versione:d.versione,revisione:d.revisione!};
  const key={domanda:d.id,revisione:d.revisione!};
  const assigned=d.stato==="approvata" || d.stato==="verifica";
  return <>
    {["bozza","integrazione"].includes(d.stato) && <Form title="Assegnazione pratica" action="Assegna pratica" busy={c.busy} submit={f=>
      void c.run(()=>api.call("pratiche","assegna",{id:d.id,versione:d.versione,assegnata_a:str(f,"utente")||null}))}>
      <OperatorSelect operators={operators} role="Segreteria" label="Assegnatario di Segreteria"/>
    </Form>}
    {d.stato==="verifica" && <>
      <Form title="Incarico Didattica" action="Assegna Didattica" busy={c.busy} submit={f=>
        void c.run(()=>api.call("iscrizioni-m2","assegnadidattica",{...rev,utente_id:str(f,"utente")}))}>
        <OperatorSelect operators={operators} role="Didattica" label="Operatore Didattica"/>
      </Form>
      <div className="local-actions"><button className="cp-button" disabled={c.busy} onClick={()=>
        void c.run(()=>api.call("iscrizioni-m2","approva",rev),"Pratica approvata dal server.")}>Approva pratica</button></div>
      <Form title="Rifiuto della pratica" action="Rifiuta pratica" busy={c.busy} submit={f=>
        void c.run(()=>api.call("iscrizioni-m2","respingi",{...rev,motivo:str(f,"motivo")}))}>
        <Text name="motivo" label="Motivo del rifiuto"/>
      </Form>
    </>}
    {assigned && <Form title="Incarichi economici" action="Assegna Amministrazione" busy={c.busy} submit={f=>
      void c.run(()=>api.call("iscrizioni-m3","incarica",{...key,utente:str(f,"utente"),assegnato:true}))}>
      <OperatorSelect operators={operators} role="Amministrazione" label="Operatore economico"/>
    </Form>}
    {d.stato==="approvata" && <>
      <Form title="Riconciliazione anagrafica" action="Registra riconciliazione" busy={c.busy} submit={f=>{
        const rep=str(f,"referente_codice");
        void c.run(()=>api.call("iscrizioni-m4","riconcilia",{...key,esito:mode,fonte:str(f,"fonte"),
          ...(mode==="esistente"?{atteso:str(f,"atteso")}:{}) ,...(rep?{
            referente_codice:rep,referente_nome:str(f,"referente_nome"),referente_cognome:str(f,"referente_cognome"),relazione:str(f,"relazione"),
          }:{})}));
      }}>
        <label>Esito riconciliazione<select value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="nuovo">Nuovo studente</option><option value="esistente">Studente esistente</option>
          <option value="ambiguo">Identità ambigua</option><option value="incompatibile">Dati incompatibili</option></select></label>
        {mode==="esistente" && <Text name="atteso" label="UUID studente atteso"/>}
        <Text name="fonte" label="Fonte riconciliazione" initial="SINT-RICONCILIAZIONE" />
        {d.proposta?.rappresentante && ["nuovo","esistente"].includes(mode) && <>
          <Text name="referente_codice" label="Codice sintetico referente"/><Text name="referente_nome" label="Nome referente"/>
          <Text name="referente_cognome" label="Cognome referente"/>
          <Select name="relazione" label="Relazione" options={[["madre","Madre"],["padre","Padre"],["tutore_legale","Tutore legale"]]}/>
        </>}
      </Form>
      <Form title="Riapertura in integrazione" action="Revoca approvazione" busy={c.busy} submit={f=>
        void c.run(()=>api.call("iscrizioni-m4","revoca",{...key,fonte:str(f,"fonte")}))}>
        <Text name="fonte" label="Motivo sintetico della riapertura"/>
      </Form>
    </>}
  </>;
}

function Economy({d,session,c}:{d:Detail;session:AuthSession;c:Control}) {
  const [plan,setPlan]=useState("unica");
  const [discount,setDiscount]=useState("nessuno");
  const office=session.role==="Segreteria", admin=session.role==="Admin", finance=session.role==="Amministrazione";
  const key={domanda:d.id,revisione:d.revisione!};
  const condition=d.condizione;
  const confirmed=d.economia?.stato==="confermata";
  const mayConfirm=d.stato==="approvata";
  const active=mayConfirm||d.stato==="attivata";
  return <div className="local-stack"><h3>Situazione economica</h3><p>{d.economia?.stato??"Riscontro assente"}</p>
    <RulesView title="Riscontri economici ATT" rules={d.economia?.regole}/>
    {!office && d.tariffa && <p>Tariffa Gold v{d.tariffa.versione} · {euros(d.tariffa.base)}</p>}
    {condition && <p>Totale concordato {euros(condition.totale)} · Sconto {euros(condition.sconto)}</p>}
    {admin && condition && !confirmed && condition.sconto_tipo!=="nessuno" && <Form title="Autorizzazione sconto" action="Autorizza sconto" busy={c.busy}
      submit={f=>void c.run(()=>api.call("iscrizioni-m3","autorizzasconto",{...key,condizione:condition.id,riferimento:str(f,"fonte")}))}>
      <Text name="fonte" label="Riferimento autorizzazione" initial="SINT-AUTORIZZAZIONE"/>
    </Form>}
    {finance && mayConfirm && !confirmed && <Form title="Condizioni economiche" action="Prepara condizioni" busy={c.busy} submit={f=>{
      const rate=[{numero:1,importo:Number(str(f,"rata1")),scadenza:str(f,"scadenza1")}];
      if(plan==="rateale")rate.push({numero:2,importo:Number(str(f,"rata2")),scadenza:str(f,"scadenza2")});
      const extra=discount==="nessuno"?{}:{motivo_sconto:str(f,"motivo")};
      void c.run(()=>api.call("iscrizioni-m3","prepara",{...key,piano:plan,mezzo:str(f,"mezzo"),contratto:str(f,"contratto"),rate,
        sconto_tipo:discount,sconto_valore:discount==="nessuno"?0:Number(str(f,"sconto")),...extra}));
    }}>
      <label>Tipo piano<select value={plan} onChange={e=>setPlan(e.target.value)}><option value="unica">Unica soluzione</option><option value="rateale">Due rate</option></select></label>
      <Select name="mezzo" label="Mezzo di pagamento" initial="bonifico" options={[["bonifico","Bonifico sintetico"],["carta","Carta sintetica"]]}/>
      <label>Tipo sconto<select value={discount} onChange={e=>setDiscount(e.target.value)}><option value="nessuno">Nessuno</option><option value="fisso">Fisso</option><option value="percentuale">Percentuale</option></select></label>
      {discount!=="nessuno" && <><Text name="sconto" label={discount==="fisso"?"Sconto in centesimi":"Sconto in punti base (100 = 1%)"} type="number"/>
        <Text name="motivo" label="Motivo sintetico dello sconto"/></>}
      <Text name="contratto" label="Riferimento contratto" initial="SINT-CONTRATTO-M5"/>
      <Text name="rata1" label="Rata 1 in centesimi" type="number" initial={String(d.tariffa?.base??"")}/>
      <Text name="scadenza1" label="Scadenza rata 1" type="date"/>
      {plan==="rateale" && <><Text name="rata2" label="Rata 2 in centesimi" type="number"/><Text name="scadenza2" label="Scadenza rata 2" type="date"/></>}
    </Form>}
    {finance && mayConfirm && condition && !confirmed && <button className="cp-button" disabled={c.busy} onClick={()=>
      void c.run(()=>api.call("iscrizioni-m3","conferma",{...key,condizione:condition.id}),"Condizioni confermate dal server.")}>Conferma condizioni</button>}
    {d.rate && d.rate.length>0 && <ul className="local-list" aria-label="Piano rateale">{d.rate.map(r=>
      <li key={r.numero}>Rata {r.numero} · {euros(r.importo)} · {r.scadenza} · Residuo {euros(r.residuo??r.importo)}</li>)}</ul>}
    {finance && confirmed && condition && active && <>
      <Form title="Verifica contrattuale" action="Registra riscontro contratto" busy={c.busy} submit={f=>
        void c.run(()=>api.call("iscrizioni-m3","evidenza",{...key,condizione:condition.id,tipo:"contratto",esito:"verificata",
          versione_testo:str(f,"contratto"),firmatari_verificati:true,fonte:str(f,"fonte")}))}>
        <Text name="contratto" label="Versione del contratto" initial={condition.contratto??""}/>
        <Text name="fonte" label="Fonte verifica firmatari" initial="SINT-FIRMATARI"/>
      </Form>
      <Form title="Incasso sintetico" action="Registra incasso" busy={c.busy} submit={f=>{
        const amount=Number(str(f,"importo"));
        void c.run(()=>api.call("iscrizioni-m3","incasso",{...key,condizione:condition.id,importo:amount,
          mezzo:str(f,"mezzo"),riferimento:str(f,"riferimento"),allocazioni:[{rata:Number(str(f,"rata")),importo:amount}]}));
      }}>
        <Text name="importo" label="Incasso in centesimi" type="number"/>
        <Text name="riferimento" label="Riferimento univoco incasso"/>
        <Select name="rata" label="Rata da imputare" initial="1" options={(d.rate??[]).map(r=>[String(r.numero),"Rata "+r.numero])}/>
        <Select name="mezzo" label="Mezzo dell’incasso" initial="bonifico" options={[["bonifico","Bonifico sintetico"],["carta","Carta sintetica"]]}/>
      </Form>
    </>}
    {condition && !!d.movimenti?.length && <ul className="local-list" aria-label="Movimenti economici">{d.movimenti.map(m=>
      <li key={m.id}><span>{m.riferimento} · {euros(m.importo)} · {m.esito??"In attesa di verifica"}</span>
        {finance && !m.esito && m.attore!==session.user.id && active && <button className="cp-button" disabled={c.busy} onClick={()=>
          void c.run(()=>api.call("iscrizioni-m3","verifica",{...key,condizione:condition.id,movimento:m.id,esito:"verificato",fonte:"SINT-VERIFICA-INCASSO"}),
            "Incasso verificato dal secondo operatore.")}>Verifica incasso {m.riferimento}</button>}</li>)}</ul>}
  </div>;
}

function DetailPage({id,session}:{id:string;session:AuthSession}) {
  const [d,setDetail]=useState<Detail|null>(null);
  const [error,setError]=useState("");
  const [tick,reload]=useState(0);
  const [current,setCurrent]=useState(0);
  const [offers,setOffers]=useState<Offer[]>([]);
  const [operators,setOperators]=useState<Operator[]>([]);
  const [historical,setHistorical]=useState<{numero:number;dati:Draft}|null>(null);
  const c=useCommand(()=>reload(n=>n+1));
  const office=session.role==="Segreteria", admin=session.role==="Admin", educator=session.role==="Didattica";
  useEffect(()=>{
    let active=true;
    setError("");
    api.call("campus-locale","scheda",{id}).then(row=>{if(active)setDetail(row);})
      .catch(e=>{if(active){setDetail(null);setError(err(e));}});
    return ()=>{active=false;};
  },[id,tick]);
  useEffect(()=>{
    let active=true;
    if (admin||office) api.call("campus-locale","catalogo",{}).then(rows=>{if(active)setOffers(rows);})
      .catch(e=>{if(active)setError(err(e));});
    if (admin) api.call("campus-locale","operatori",{}).then(rows=>{if(active)setOperators(rows);})
      .catch(e=>{if(active)setError(err(e));});
    return ()=>{active=false;};
  },[admin,office]);
  if(!d)return <div className="local-campus"><a href={index}>Tutte le pratiche</a>
    {error?<p role="alert" className="local-error">{error}</p>:<p role="status">Caricamento pratica…</p>}
    <button className="cp-button" onClick={()=>reload(n=>n+1)}>Riprova dal server</button></div>;
  const canEdit=office && (d.stato==="bozza"||d.stato==="integrazione");
  const rev=d.revisione;
  const version={id,versione:d.versione,revisione:rev!};
  const key={domanda:id,revisione:rev!};
  const originalOffer=offers.find(x=>x.id===d.proposta?.offerta);
  const canEvidence=office && d.congelata_corrente && d.proposta && (canEdit||d.stato==="verifica");
  const canActivate=office && !!rev && d.decisione!==null && ["approvata","attivata"].includes(d.stato);
  const att=d.attivazione?.regole ?? (c.result?.regole?.["ATT-01"]?c.result.regole:undefined);
  const action=(name:"presenta"|"avviaverifica")=>void c.run(()=>api.call("iscrizioni-m2",name,version));
  function activate(execute:boolean) {
    if(!canActivate || d?.decisione==null)return;
    const decisione=d.decisione;
    void c.run(async()=>{
      if(!execute) return api.call("iscrizioni-m4","valida",{...key,decisione});
      try { return await api.call("iscrizioni-m4","attiva",{...key,decisione,chiave:await activationKey(id,rev!,decisione)}); }
      catch (error) {
        if(error instanceof LocalApiError && error.status>=500)
          throw new Error("Esito di attivazione non ricevuto. Rileggi dal server e ripeti la stessa richiesta per verificare il commit.",{cause:error});
        throw error;
      }
    },execute?"Attivazione confermata dal server.":"Checklist ATT aggiornata dal server.");
  }
  const draft=d.dati;
  return <div className="en-root local-campus">
    <a href={index}>Tutte le pratiche</a>
    <div className="local-title"><h2>{d.codice}{draft?.nome?" · "+draft.nome+" "+(draft.cognome??""):""}</h2><Status state={d.stato}/></div>
    <p>Origine {d.origine} · Versione bozza {d.versione} · {rev?"Revisione "+rev:"Nessuna revisione congelata"}</p>
    {error && <p role="alert" className="local-error">{error}</p>}
    <Notice notice={c.notice}/>
    <div className="local-actions">
      <button className="cp-button" onClick={()=>{c.clear();reload(n=>n+1);}}>Rileggi dal server</button>
      {canEdit && <button className="cp-button" disabled={c.busy||d.congelata_corrente} onClick={()=>
        void c.run(()=>api.call("pratiche","congela",{id,versione:d.versione}),"Revisione congelata dal server.")}>Congela revisione</button>}
      {canEdit && d.congelata_corrente && d.proposta && <button className="cp-button" disabled={c.busy} onClick={()=>action("presenta")}>Presenta pratica</button>}
      {office && d.stato==="presentata" && <button className="cp-button" disabled={c.busy} onClick={()=>action("avviaverifica")}>Avvia verifica</button>}
    </div>
    <div className="local-detail-grid">
      <nav className="en-panel local-sections" aria-label="Dieci sezioni delle iscrizioni">
        {sections.map((section,i)=><button key={section} className="cp-button" aria-current={i===current?"page":undefined}
          onClick={()=>setCurrent(i)}>{section}</button>)}
      </nav>
      <section className="en-panel local-panel" aria-label={sections[current]}>
        <h2>{sections[current]}</h2>
        {[0,1].includes(current) && (canEdit && draft ? <EditDraft key={d.versione+":"+tick} dati={draft} busy={c.busy}
          submit={dati=>void c.run(()=>api.call("pratiche","salva",{id,versione:d.versione,dati}),"Bozza salvata sul server.")}/>
          : draft ? <dl className="local-dl">{draftFields.map(([k,l])=><div key={k}><dt>{l}</dt><dd>{draft[k]||"—"}</dd></div>)}</dl>
          : <p>Dati anagrafici riservati ai ruoli abilitati.</p>)}
        {current===2 && <p>{d.proposta?.rappresentante ? "Firma con rappresentante sintetico "+d.proposta.rappresentante :
          "Se applicabile, associa il rappresentante nel Percorso JANUS e registra la prova in Documenti."}</p>}
        {current===3 && <>
          {d.proposta ? <p>Classi della revisione {d.proposta.classi.join(", ")}.</p> : <p>Classi ancora da associare alla revisione.</p>}
          {educator && d.proposta && d.stato==="verifica" && <Form title="Riscontro didattico APP" action="Registra riscontro APP" busy={c.busy}
            submit={f=>void c.run(()=>api.call("iscrizioni-m2","evidenza",{...version,tipo:"didattica",esito:"confermata",fonte:str(f,"fonte"),
              dettagli:{carriera:str(f,"carriera"),classi:d.proposta!.classi,offerta_id:d.proposta!.offerta,prerequisiti_verificati:true}}))}>
            <Text name="carriera" label="Riferimento carriera sintetica"/><Text name="fonte" label="Fonte"/>
          </Form>}
          {educator && d.stato==="approvata" && d.prerequisito && <Form title="Prerequisito didattico" action="Verifica prerequisito" busy={c.busy}
            submit={f=>void c.run(()=>api.call("iscrizioni-m4","riscontrodidattico",{...key,esito:str(f,"esito"),
              valida_fino:timestamp(str(f,"validita")),fonte:str(f,"fonte")}))}>
            <Select name="esito" label="Esito Didattica" initial="verificato" options={[["verificato","Verificato"],["incompatibile","Incompatibile"],["revocato","Revocato"]]}/>
            <Text name="validita" label="Scadenza riscontro" type="datetime-local"/><Text name="fonte" label="Fonte Didattica" initial="SINT-DIDATTICA"/>
          </Form>}
        </>}
        {current===4 && <>
          {d.proposta && <p>{originalOffer? [originalOffer.indirizzo,originalOffer.articolazione,originalOffer.gold,originalOffer.annualita].filter(Boolean).join(" · ") : d.proposta.offerta}
            {" · Classi "+d.proposta.classi.join(", ")}</p>}
          {canEdit && (!d.congelata_corrente ? <p>Congela la bozza prima di selezionare l’offerta.</p> : !d.proposta &&
            <OfferForm offers={offers} busy={c.busy} submit={(offer,classes,rep)=>void c.run(()=>api.call("iscrizioni-m2","proponi",
              {...version,offerta_id:offer.id,classi:classes,firma:rep?"rappresentante":"propria",...(rep?{rappresentante:rep}:{})}))}/>)}
        </>}
        {[5,6].includes(current) && <>
          <ul className="local-list" aria-label="Requisiti applicabili">{d.requisiti.map(r=><li key={r.codice}>
            {r.codice} · {r.fase} · {r.tipo} · {r.condizione} · {r.versione_testo}</li>)}</ul>
          {canEvidence && <EvidenceEditor key={d.stato+":"+current} d={d} control={c}/>}
          <ul className="local-list" aria-label="Evidenze registrate">{d.prove?.map(proof=><li key={proof.id}>
            {proof.tipo}{proof.requisito?" · "+proof.requisito:""} · {proof.esito} {proof.identificatore??""}</li>)}</ul>
        </>}
        {current===7 && <>
          <RulesView title="Checklist PRE" rules={d.checklist.PRE}/>
          <h3>Revisioni persistenti</h3>
          <ul className="local-list">{d.revisioni?.map(r=><li key={r.numero}><span>Revisione {r.numero} · {when(r.congelata_il)}</span>
            <button className="cp-button" disabled={c.busy} onClick={()=>void c.run(async()=>
              setHistorical(await api.call("pratiche","revisione",{id,numero:r.numero})))}>Leggi revisione {r.numero}</button></li>)}</ul>
          {historical && <dl className="local-dl" aria-label={"Dati revisione "+historical.numero}>{draftFields.map(([k,l])=><div key={k}>
            <dt>{l}</dt><dd>{historical.dati[k]??"—"}</dd></div>)}</dl>}
          <h3>Storico della pratica</h3><ul className="local-list">{d.storico?.map((event,n)=><li key={event.data+":"+n}>
            {event.operazione} · {when(event.data)} {event.revisione?" · Revisione "+event.revisione:""}</li>)}</ul>
        </>}
        {current===8 && <>
          <RulesView title="Checklist APP" rules={d.checklist.APP}/>
          {office && d.stato==="verifica" && <Form title="Richiesta integrazione" action="Richiedi integrazione" busy={c.busy} submit={f=>
            void c.run(()=>api.call("iscrizioni-m2","integra",{...version,motivo:str(f,"motivo")}))}>
            <Text name="motivo" label="Motivo dell’integrazione"/>
          </Form>}
          {admin && <AdminCommands d={d} operators={operators} c={c}/>}
          {session.role!=="Didattica" && <Economy d={d} session={session} c={c}/>}
        </>}
        {current===9 && <>
          <RulesView title="Checklist ATT" rules={att}/>
          {!d.attivazione && <p>Identità e incasso vengono verificati sul server al momento dell’attivazione.</p>}
          {canActivate && <div className="local-actions">
            {d.stato==="approvata" && <button className="cp-button" disabled={c.busy} onClick={()=>activate(false)}>Valuta otto regole ATT</button>}
            <button className="cp-button" disabled={c.busy} onClick={()=>activate(true)}>
              {d.stato==="attivata"?"Verifica esito idempotente":"Attiva studente"}</button>
          </div>}
          {d.attivazione && <div className="local-stack"><strong>Iscrizione {d.attivazione.riferimento}</strong>
            <p>Studente {d.attivazione.studente}</p><p>Iscrizione {d.attivazione.iscrizione}</p>
            <a href={"/campus/studenti?studente="+d.attivazione.studente}>Apri anagrafica studenti</a></div>}
        </>}
      </section>
    </div>
  </div>;
}

function Registry() {
  const [query,setQuery]=useState("");
  const [students,setStudents]=useState<Student[]|null>(null);
  const [error,setError]=useState("");
  const [tick,reload]=useState(0);
  const selected=new URLSearchParams(window.location.search).get("studente");
  useEffect(()=>{
    let active=true;
    setError("");
    api.call("campus-locale","studenti",{q:query}).then(data=>{if(active)setStudents(data);})
      .catch(e=>{if(active){setStudents(null);setError(err(e));}});
    return ()=>{active=false;};
  },[query,tick]);
  return <section className="en-root en-panel local-campus local-panel" aria-label="Anagrafica persistente">
    <h2>Anagrafica studenti</h2><div className="local-actions"><label>Cerca studente<input value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <button className="cp-button" onClick={()=>reload(n=>n+1)}>Aggiorna anagrafica</button></div>
    {error && <p role="alert" className="local-error">{error}</p>}
    {students ? <><p role="status">{students.length} studenti visibili</p>
      {students.map(s=><details key={s.id} open={s.id===selected}><summary>{s.nome} {s.cognome} · {s.codice} · {s.stato}</summary>
        <ul className="local-list" aria-label="Iscrizioni associate">{s.iscrizioni.map(i=><li key={i.id}><strong>{i.riferimento}</strong>
          <span>{i.stato} · {i.gold} · Classi {i.classi.join(", ")} · {when(i.data)}</span>
          <a href={detailPath(i.domanda)}>Apri pratica</a></li>)}</ul></details>)}</> : !error && <p role="status">Caricamento anagrafica…</p>}
  </section>;
}

export function LocalCampus({session,module,applicationId}:{session:AuthSession;module:string;applicationId?:string}) {
  const links= session.role==="Admin"||session.role==="Segreteria" ? ["dashboard","iscrizioni","studenti"] as const : ["dashboard","iscrizioni"] as const;
  if(module!=="dashboard" && module!=="iscrizioni" && (module!=="studenti" || !(session.role==="Admin"||session.role==="Segreteria")))
    return <DashboardLayout session={session} localLinks={links}><p role="alert">Modulo non disponibile nel tuo perimetro locale.</p></DashboardLayout>;
  return <DashboardLayout session={session} activeModule={module} localLinks={links}>
    <div className="cp-page-head">
      <div><span className="cp-eyebrow">PORTALE AZIENDALE / {session.role.toUpperCase()}</span>
        <h1>{module==="dashboard"?"Panoramica":module==="studenti"?"Anagrafica studenti":"Iscrizioni"}</h1>
        <p>Backend locale · Dati sintetici persistenti</p></div><span className="cp-live"><i/> COLLAUDO LOCALE</span>
    </div>
    {module==="studenti"? <Registry/> : applicationId ?
      <DetailPage key={applicationId} id={applicationId} session={session}/> :
      <Index session={session} dashboard={module==="dashboard"}/>}
  </DashboardLayout>;
}
