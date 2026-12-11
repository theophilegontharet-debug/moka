// Déclencheur fiable des notifications : appelé par la programmation Vercel (toutes les heures environ),
// il lance le workflow GitHub « Notifications Moka » (le planificateur de GitHub, lui, saute la plupart des exécutions).
// Variables Vercel : CRON_SECRET (envoyé par Vercel), GH_DISPATCH_TOKEN (jeton GitHub limité à ce dépôt, permission Actions : écriture).
const { conf, cmd } = require("./_store");
const crypto = require("crypto");
const REPO = process.env.MOKA_DEPOT || "theophilegontharet-debug/moka";

function ok(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Type", "application/json; charset=utf-8");
  const fin = (c, o) => { res.statusCode = c; res.end(JSON.stringify(o)); };
  const secret = process.env.CRON_SECRET;
  if (req.method === "GET" && !req.headers.authorization && !req.headers["x-vercel-cron-schedule"]) {
    return fin(200, { moka: "tick", cron_secret: !!secret, jeton_github: !!process.env.GH_DISPATCH_TOKEN, stockage: !!conf() });   // diagnostic public sans secret
  }
  if (!secret || !ok(req.headers.authorization || "", "Bearer " + secret)) return fin(401, { erreur: "non autorisé" });
  const jeton = process.env.GH_DISPATCH_TOKEN;
  if (!jeton) return fin(200, { declenche: false, raison: "GH_DISPATCH_TOKEN absent" });
  try {
    if (conf()) { const p = await cmd("SET", "moka:tick", String(Date.now()), "NX", "EX", "600"); if (p === null) return fin(200, { declenche: false, raison: "déjà déclenché il y a moins de 10 min" }); }
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/rappels.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: "Bearer " + jeton, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "moka-tick" },
      body: JSON.stringify({ ref: "main", inputs: { mode: "normal" } }) });
    return fin(200, { declenche: r.status === 204 || r.status === 200, statut_github: r.status });
  } catch (e) { return fin(200, { declenche: false, raison: "erreur réseau" }); }
};
