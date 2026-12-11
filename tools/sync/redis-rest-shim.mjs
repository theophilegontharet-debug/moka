// Outil de test : simule l'API REST d'Upstash devant un vrai serveur Redis local (POST d'une commande en tableau JSON).
// Usage : node redis-rest-shim.mjs <port-http> <port-redis>
import net from "node:net"; import http from "node:http";
const [,, hp = "8799", rp = "6399"] = process.argv;
function resp(args) { return `*${args.length}\r\n` + args.map((a) => { const s = String(a); return `$${Buffer.byteLength(s)}\r\n${s}\r\n`; }).join(""); }
function parse(buf, i = 0) {
  const t = buf[i], fin = buf.indexOf("\r\n", i); if (fin < 0) return null; const ligne = buf.slice(i + 1, fin).toString(); i = fin + 2;
  if (t === 43) return [ligne, i]; if (t === 45) return [{ err: ligne }, i]; if (t === 58) return [Number(ligne), i];
  if (t === 36) { const n = Number(ligne); if (n < 0) return [null, i]; if (buf.length < i + n + 2) return null; return [buf.slice(i, i + n).toString(), i + n + 2]; }
  if (t === 42) { const n = Number(ligne); if (n < 0) return [null, i]; const o = []; for (let k = 0; k < n; k++) { const r = parse(buf, i); if (!r) return null; o.push(r[0]); i = r[1]; } return [o, i]; }
}
const file = [];
const sock = net.connect(+rp, "127.0.0.1"); let tampon = Buffer.alloc(0);
sock.on("data", (d) => { tampon = Buffer.concat([tampon, d]); for (;;) { const r = parse(tampon); if (!r) break; tampon = tampon.slice(r[1]); file.shift()(r[0]); } });
const exec = (args) => new Promise((ok) => { file.push(ok); sock.write(resp(args)); });
http.createServer((q, s) => { const c = []; q.on("data", (d) => c.push(d)); q.on("end", async () => {
  if (q.headers.authorization !== "Bearer test-token" && q.headers.authorization !== "Bearer test-ro") { s.statusCode = 401; return s.end('{"error":"unauthorized"}'); }
  try { const a = JSON.parse(Buffer.concat(c).toString()); if (q.headers.authorization === "Bearer test-ro" && !/^(GET|HGET|HGETALL|SMEMBERS|EXISTS)$/i.test(a[0])) { s.statusCode = 403; return s.end('{"error":"NOPERM read-only"}'); }
    const r = await exec(a); s.setHeader("content-type", "application/json"); s.end(JSON.stringify(r && r.err ? { error: r.err } : { result: r })); } catch (e) { s.statusCode = 400; s.end(JSON.stringify({ error: String(e) })); } }); }).listen(+hp, "127.0.0.1", () => console.log("shim prêt", hp));
