/**
 * Serve o dist/ como a Vercel: cabeçalhos do vercel.json (inclusive a CSP), índice de pasta, 404.html com status 404
 * e /api desconhecida em JSON. Usado pelo E2E, porque o `vite preview` não aplica o vercel.json.
 * A CSP cita https://nasck.vercel.app nos caminhos liberados das demos; aqui ele vira a origem local.
 * Uso: tsx scripts/serve-dist.ts [porta]
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { headersFor, readVercelConfig, ROOT } from "./csp.ts";

const SITE = "https://nasck.vercel.app";
const DIST = resolve(ROOT, "dist");
const port = Number(process.argv[2] ?? process.env.PORT ?? 5181);
const origin = `http://localhost:${port}`;
const config = readVercelConfig();

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".m4a": "audio/mp4",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

function fileFor(pathname: string): string | null {
  const target = normalize(join(DIST, pathname));
  if (target !== DIST && !target.startsWith(DIST + sep)) return null;
  if (existsSync(target) && statSync(target).isFile()) return target;
  const index = join(target, "index.html");
  return existsSync(index) ? index : null;
}

const server = createServer((request, response) => {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", origin).pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  for (const [key, value] of Object.entries(headersFor(config, pathname))) {
    response.setHeader(key, key === "content-security-policy" ? value.replaceAll(SITE, origin) : value);
  }
  if (pathname.startsWith("/api/")) {
    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end('{"error":"not_found"}');
    return;
  }
  const file = fileFor(pathname);
  const status = file ? 200 : 404;
  const served = file ?? join(DIST, "404.html");
  response.writeHead(status, { "Content-Type": TYPES[extname(served).toLowerCase()] ?? "application/octet-stream" });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(served).pipe(response);
});

server.listen(port, () => console.log(`serve-dist: ${origin} (dist/ com os cabeçalhos do vercel.json)`));
