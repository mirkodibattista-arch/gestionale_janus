export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const actions = new Set(["crea", "converti", "elenco", "dettaglio", "salva", "congela",
  "revisioni", "revisione", "assegna", "collega", "audit"]);
const m2Actions = new Set(["annualita", "variante", "profilo", "offerta", "compatibilita",
  "autorizza", "pubblica", "ritira", "offertastato", "stato", "proponi", "presenta", "avviaverifica",
  "integra", "assegnadidattica", "approva", "respingi", "evidenza", "auditm2"]);
const m3Actions = new Set(["tariffa", "pubblicatariffa", "cessatariffa", "tariffario", "politica", "incarica",
  "prepara", "autorizzasconto", "conferma", "incasso", "storno", "rettifica", "verifica", "evidenza", "sollecito",
  "riscontro", "storico", "storicoeffettivo", "audit", "auditconfig"]);
const m4Actions = new Set(["stato", "decisione", "attiva", "audit", "riconcilia", "revoca", "revocaprova",
  "configuraprerequisito", "riscontrodidattico", "valida"]);
export const m5Actions = new Set(["profilo", "esci", "operatori", "catalogo", "orientamento", "studenti", "elenco", "scheda"]);
const errors = new Map([
  ["28000", [401, "sessione_non_valida"]], ["42501", [403, "accesso_negato"]],
  ["P0002", [404, "pratica_non_disponibile"]], ["40001", [409, "conflitto"]],
  ["40P01", [409, "conflitto"]], ["22023", [422, "input_non_valido"]],
  ["22P02", [422, "input_non_valido"]], ["22003", [422, "input_non_valido"]],
  ["23505", [409, "conflitto"]], ["22007", [422, "input_non_valido"]],
  ["22008", [422, "input_non_valido"]], ["23502", [422, "input_non_valido"]], ["23503", [422, "riferimento_non_valido"]],
  ["23514", [422, "input_non_valido"]], ["57014", [503, "servizio_indisponibile"]],
]);

export async function readInput(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
    throw new HttpError(415, "formato_non_valido");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 10_240) throw new HttpError(413, "richiesta_troppo_grande");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, "json_non_valido");
  }
}
export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function respond(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(data));
}


export function routeCommand(request, { local, m2, m3, m4, campusActions = m5Actions }) {
  const route = /^\/v1\/(pratiche|iscrizioni-m2|iscrizioni-m3|iscrizioni-m4|campus-locale)\/([a-z0-9]+)$/.exec(request.url);
  const [, namespace, action] = route ?? [];
  const allowed = namespace === "campus-locale" ? (local && action === "accedi") || campusActions?.has(action)
    : namespace === "iscrizioni-m4" ? m4 && m4Actions.has(action)
    : namespace === "iscrizioni-m3" ? m3 && m3Actions.has(action)
    : namespace === "iscrizioni-m2" ? m2 && m2Actions.has(action) : actions.has(action);
  if (!allowed) throw new HttpError(404, "rotta_non_disponibile");
  if (request.method !== "POST") throw new HttpError(405, "metodo_non_consentito");
  return { namespace, action };
}

export async function runCommand(db, namespace, action, claims, input) {
  const command = namespace === "campus-locale" ? db`janus_campus_locale.leggi`
    : namespace === "iscrizioni-m4" ? db`janus_attivazione.esegui`
    : namespace === "iscrizioni-m3" ? db`janus_economia.esegui`
    : namespace === "iscrizioni-m2" ? db`janus_catalogo.esegui` : db`janus_iscrizioni.esegui`;
  const [result] = await db`select ${command}(
    ${claims.sub}::uuid, ${claims.session_id}::uuid, ${action}, ${db.json(input)}::jsonb
  ) as dato`;
  return result.dato;
}

export function respondError(error, request, response, onError) {
  if (!request.complete) response.setHeader("Connection", "close");
  if (error instanceof HttpError) {
    respond(response, error.status, { errore: error.message });
    return;
  }
  const expected = errors.get(error.code);
  if (!expected) onError(error.code ?? "errore_interno");
  const [status, code] = expected ?? [503, "servizio_indisponibile"];
  respond(response, status, { errore: code });
}
