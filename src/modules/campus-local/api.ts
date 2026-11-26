export type LocalRole = "Admin" | "Segreteria" | "Didattica" | "Amministrazione";
export type MfaChallenge = { mfa: true; factorId: string; setupKey?: string };
export type LocalProfile = { id: string; email: string; ruolo: LocalRole; scade: number };
export type Draft = Partial<Record<"nome" | "cognome" | "data_nascita" | "email" | "telefono" | "comune_residenza" |
  "provincia_residenza" | "indirizzo_interesse" | "modalita_interesse", string>>;
export type State = "bozza" | "presentata" | "verifica" | "integrazione" | "approvata" | "respinta" | "attivata";
export type Rule = { esito: string; bloccante: boolean; versione: number };
export type Rules = Record<string, Rule>;
export type Requirement = { codice: string; fase: "PRE" | "APP"; tipo: "dichiarazione" | "documento"; condizione: string; versione_testo: string };
export type Offer = { id: string; codice: string; indirizzo: string; articolazione: string | null;
  gold: string; annualita: string; classi: number[]; requisiti: Requirement[] };
export type Outcome = { esito?: string; stato?: State; regole?: Rules; riferimento?: string; studente?: string; iscrizione?: string };
export type Enrollment = { id: string; codice: number; stato: State; origine: string; nome?: string; cognome?: string;
  assegnata_a: string | null; gold?: string; annualita?: string };
export type Listing = { righe: Enrollment[]; totale: number; contatori: Partial<Record<State, number>>; annualita: string[] };
export type Filters = { q?: string; stato?: string; ordine?: string; origine?: string; gold?: string; annualita?: string; pagina?: number };
export type Rate = { numero: number; importo: number; scadenza: string; verificato?: number; residuo?: number; stato?: string };
export type Detail = { id: string; codice: string; stato: State; versione: number; revisione: number | null; origine: string;
  congelata_corrente: boolean; assegnata_a: string | null; dati?: Draft;
  proposta: { offerta: string; classi: number[]; firma: string; rappresentante: string | null } | null;
  requisiti: Requirement[]; prerequisito: boolean | null; decisione: number | null; checklist: Record<string, Rules>;
  prove?: { id: number; tipo: string; requisito?: string; esito: string; identificatore?: string }[];
  revisioni?: { numero: number; versione_bozza: number; congelata_il: string }[];
  storico?: { operazione: string; data: string; revisione: number | null }[];
  economia?: { stato: string; regole: Rules }; attivazione: Outcome | null;
  tariffa?: { base: number; versione: number } | null;
  condizione?: { id: string; totale: number; sconto_tipo: string; sconto: number; contratto: string | null } | null;
  rate?: Rate[]; movimenti?: { id: string; riferimento: string; importo: number; attore: string; esito: string | null }[];
};
export type Student = { id: string; codice: string; nome: string; cognome: string; stato: string;
  iscrizioni: { id: string; riferimento: string; stato: string; data: string; classi: number[]; gold: string; indirizzo: string; domanda: string }[] };
export type Orientation = { id: string; nome: string; cognome: string; indirizzo_interesse: string; stato: string; pratica: string | null };
export type Operator = Pick<LocalProfile,"id"|"email"|"ruolo">;
type Key = { domanda: string; revisione: number };
type Version = { id: string; versione: number };
type Revision = Version & { revisione: number };
type Condition = Key & { condizione: string };
type ProofDetails = Record<string, string | number | boolean | number[] | null>;
type Domain = "campus-locale" | "pratiche" | "iscrizioni-m2" | "iscrizioni-m3" | "iscrizioni-m4";
type Request<R,P> = { response: R; request: P };
type WithOutcome<P> = Request<Outcome,P>;

export interface Contracts {
  "campus-locale": {
    profilo: Request<LocalProfile, object>; accedi: Request<LocalProfile | MfaChallenge, { email: string; password: string }>;
    verificamfa: Request<LocalProfile, { factorId: string; code: string }>;
    esci: Request<object,object>; elenco: Request<Listing,Filters>; catalogo: Request<Offer[],object>;
    scheda: Request<Detail,{ id: string }>; operatori: Request<Operator[],object>;
    studenti: Request<Student[],{q: string}>; orientamento: Request<Orientation[],{q: string}>;
  };
  pratiche: {
    crea: Request<{id:string},{dati:Draft}>; converti: Request<{id:string},{richiesta_id:string}>;
    salva: Request<Version,Version & {dati:Draft}>; congela: Request<Revision,Version>;
    assegna: Request<Version,Version & {assegnata_a:string|null}>;
    revisione: Request<{numero:number; dati:Draft},{id:string;numero:number}>;
  };
  "iscrizioni-m2": {
    proponi: WithOutcome<Revision & {offerta_id:string;classi:number[];firma:string;rappresentante?:string}>;
    presenta: WithOutcome<Revision>; avviaverifica: WithOutcome<Revision>; approva: WithOutcome<Revision>;
    respingi: WithOutcome<Revision & {motivo:string}>; integra: WithOutcome<Revision & {motivo:string}>;
    assegnadidattica: WithOutcome<Revision & {utente_id:string}>;
    evidenza: WithOutcome<Revision & {tipo:string; esito:"confermata"; fonte:string; dettagli:ProofDetails; requisito?:string; valida_fino?:string}>;
  };
  "iscrizioni-m3": {
    incarica: WithOutcome<Key & {utente:string;assegnato:boolean}>;
    prepara: WithOutcome<Key & {piano:string;mezzo:string;contratto:string;rate:Rate[];sconto_tipo:string;sconto_valore:number;motivo_sconto?:string}>;
    conferma: WithOutcome<Condition>;
    autorizzasconto: WithOutcome<Condition & {riferimento:string}>;
    incasso: WithOutcome<Condition & {importo:number;riferimento:string;mezzo:string;allocazioni:{rata:number;importo:number}[]}>;
    verifica: WithOutcome<Condition & {movimento:string;esito:string;fonte:string}>;
    evidenza: WithOutcome<Condition & {tipo:string;esito:string;versione_testo:string;firmatari_verificati:boolean;fonte:string;valida_fino?:string}>;
  };
  "iscrizioni-m4": {
    valida: WithOutcome<Key & {decisione:number}>;
    attiva: WithOutcome<Key & {decisione:number;chiave:string}>;
    riconcilia: WithOutcome<Key & {esito:string;atteso?:string;fonte:string;referente_codice?:string;referente_nome?:string;
      referente_cognome?:string;relazione?:string}>;
    riscontrodidattico: WithOutcome<Key & {esito:string;valida_fino:string;fonte:string}>;
    revoca: WithOutcome<Key & {fonte:string}>;
  };
}

export class LocalApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code === "credenziali_non_valide" ? "Credenziali non valide." :
      code === "codice_mfa_non_valido" ? "Codice di verifica non valido. Riprova." :
      code === "troppi_tentativi" ? "Troppi tentativi. Attendi qualche minuto prima di riprovare." :
      status === 401 ? "Sessione scaduta. Accedi di nuovo." :
      status === 403 ? "Operazione non autorizzata per questo ruolo o perimetro." :
      status === 404 ? "Pratica o risorsa non accessibile." :
      status === 409 ? "Conflitto o revisione obsoleta. Rileggi la pratica prima di riprovare." :
      status === 422 ? "Dati non validi o requisiti mancanti. Controlla i campi." :
      code === "timeout" ? "Tempo scaduto. Verifica lo stato sul server prima di ripetere l’operazione." :
      cloudMode ? "Campus staging non disponibile. Attendi qualche istante e riprova." :
      "Backend locale non disponibile. Controlla il gateway e riprova.");
  }
}

type Input<T> = T extends {request:infer P} ? P : never;
type Output<T> = T extends {response:infer R} ? R : never;
export const localMode = import.meta.env?.VITE_AUTH_MODE === "local";
export const cloudMode = import.meta.env?.VITE_AUTH_MODE === "campus-staging";
export const persistentMode = localMode || cloudMode;

export const persistentAdapter = {
  async call<D extends Domain, A extends keyof Contracts[D] & string>(domain: D, action: A, input: Input<Contracts[D][A]>) {
    if (import.meta.env?.VITE_AUTH_MODE === "demo-online") throw new LocalApiError(403, "accesso_negato");
    let response: Response;
    try {
      response = await fetch(`/api-janus/v1/${domain}/${action}`, {
        method:"POST", credentials:"same-origin", signal:AbortSignal.timeout(cloudMode ? 90000 : 12000),
        headers:{"Content-Type":"application/json"}, body:JSON.stringify(input),
      });
    } catch (error) {
      throw new LocalApiError(503, error instanceof Error && error.name==="TimeoutError" ? "timeout" : "rete");
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || typeof payload !== "object" || !("dato" in payload)) {
      if (response.status===401 && action!=="accedi" && action!=="verificamfa") window.dispatchEvent(new Event("janus-local-expired"));
      throw new LocalApiError(response.ok ? 503 : response.status,payload?.errore ?? "risposta_non_valida");
    }
    return payload.dato as Output<Contracts[D][A]>;
  },
};
export async function activationKey(domanda: string, revisione: number, decisione: number) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(`janus-m5:${domanda}:${revisione}:${decisione}`)));
  digest[6] = (digest[6] & 15) | 64;
  digest[8] = (digest[8] & 63) | 128;
  const text = Array.from(digest.slice(0,16), byte=>byte.toString(16).padStart(2,"0")).join("");
  return [text.slice(0,8),text.slice(8,12),text.slice(12,16),text.slice(16,20),text.slice(20)].join("-");
}
