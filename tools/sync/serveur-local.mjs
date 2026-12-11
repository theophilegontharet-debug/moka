// Serveur de développement : sert site/ et branche les fonctions api/*.js (comme Vercel). Usage : node serveur-local.mjs [port]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url); const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../site");
const port = +process.argv[2] || 8788;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".mp3": "audio/mpeg" };
http.createServer((q, s) => {
  const u = new URL(q.url, "http://x"); const m = u.pathname.match(/^\/api\/(sync|tick)$/);
  if (m) { const c = []; q.on("data", (d) => c.push(d)); q.on("end", () => { const t = Buffer.concat(c).toString(); try { q.body = t ? JSON.parse(t) : undefined; } catch { q.body = undefined; } require(`../../site/api/${m[1]}.js`)(q, s); }); return; }
  let f = path.join(ROOT, decodeURIComponent(u.pathname)); if (u.pathname.endsWith("/")) f = path.join(f, "index.html");
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.statusCode = 404; return s.end("404"); }
  s.setHeader("Content-Type", MIME[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(s);
}).listen(port, "127.0.0.1", () => console.log("serveur local", port));
