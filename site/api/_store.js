// Accès à la base Redis (Upstash, gratuite, connectée depuis Vercel › Storage). Aucune dépendance.
// Variables lues (injectées par l'intégration Vercel) : KV_REST_API_URL + KV_REST_API_TOKEN, ou UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN.
function conf() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}
async function cmd(...args) {
  const c = conf();
  if (!c) throw Object.assign(new Error("stockage non configuré"), { code: "NO_STORE" });
  const r = await fetch(c.url, { method: "POST", headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error("redis: " + (j.error || r.status));
  return j.result;
}
// hgetall renvoie une liste plate [champ, valeur, …] → objet
function objet(l) { const o = {}; if (Array.isArray(l)) for (let i = 0; i + 1 < l.length; i += 2) o[l[i]] = l[i + 1]; return o; }
module.exports = { conf, cmd, objet };
