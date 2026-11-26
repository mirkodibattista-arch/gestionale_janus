const maxBytes = 10_240;

function error(status, errore) {
  return Response.json({ errore }, {
    status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (url.origin !== env.JANUS_CAMPUS_ORIGIN) return error(403, "accesso_negato");
  if (request.headers.get("Origin") !== url.origin) return error(403, "accesso_negato");
  if (request.method !== "POST") return error(405, "metodo_non_consentito");
  if (url.search || !/^\/api-janus\/v1\/[a-z0-9-]+\/[a-z0-9]+$/.test(url.pathname)) {
    return error(404, "rotta_non_disponibile");
  }
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return error(415, "formato_non_valido");
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(env.JANUS_CAMPUS_BACKEND ?? "") ||
      !/^[A-Za-z0-9_-]{43,128}$/.test(env.JANUS_CAMPUS_PROXY_KEY ?? "")) {
    return error(503, "servizio_indisponibile");
  }
  if (Number(request.headers.get("Content-Length")) > maxBytes) return error(413, "richiesta_troppo_grande");

  // Read at most one extra chunk and reject before sending oversized bodies upstream.
  const reader = request.body?.getReader();
  if (!reader) return error(400, "json_non_valido");
  const body = new Uint8Array(maxBytes);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      await reader.cancel();
      return error(413, "richiesta_troppo_grande");
    }
    body.set(value, size);
    size += value.length;
  }
  const headers = {
    "Content-Type": contentType, Origin: url.origin,
    "X-Janus-Proxy": env.JANUS_CAMPUS_PROXY_KEY,
    "X-Janus-Client": request.headers.get("CF-Connecting-IP") ?? "",
    Cookie: request.headers.get("Cookie") ?? "",
  };
  try {
    const upstream = await fetch(env.JANUS_CAMPUS_BACKEND + url.pathname.slice("/api-janus".length), {
      method: "POST", headers, body: body.subarray(0, size), redirect: "manual",
      signal: AbortSignal.timeout(85000),
    });
    if (!upstream.headers.get("Content-Type")?.startsWith("application/json") ||
        (upstream.status >= 300 && upstream.status < 400)) return error(503, "servizio_indisponibile");
    const forwarded = new Headers({
      "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    for (const value of upstream.headers.getSetCookie()) forwarded.append("Set-Cookie", value);
    return new Response(upstream.body, { status: upstream.status, headers: forwarded });
  } catch {
    return error(503, "servizio_indisponibile");
  }
}
