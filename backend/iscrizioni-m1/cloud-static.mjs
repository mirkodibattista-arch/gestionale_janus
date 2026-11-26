import { readFile } from "node:fs/promises";
import { join } from "node:path";

const types = new Map([
  ["html", "text/html; charset=utf-8"], ["css", "text/css; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"], ["svg", "image/svg+xml"], ["png", "image/png"],
  ["jpg", "image/jpeg"], ["webp", "image/webp"], ["ico", "image/x-icon"], ["woff2", "font/woff2"],
]);
export function serveCampus(directory) {
  return async (request, response) => {
    const path = new URL(request.url, "http://campus.invalid").pathname;
    const spa = path === "/" || path === "/login" || path === "/orientamento" || /^\/campus(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(path);
    const asset = /^\/assets\/[a-zA-Z0-9._-]+\.(css|js|svg|png|jpg|webp|ico|woff2)$/.exec(path);
    if (!["GET", "HEAD"].includes(request.method) || (!spa && !asset)) return false;

    const body = await readFile(join(directory, spa ? "index.html" : path.slice(1)))
      .catch(error => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
    if (body === null) return false;
    response.writeHead(200, {
      "Content-Type": types.get(spa ? "html" : asset[1]),
      "Content-Length": body.length,
      "Cache-Control": spa ? "no-store" : "public, max-age=31536000, immutable",
      "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    response.end(request.method === "HEAD" ? undefined : body);
    return true;
  };
}
