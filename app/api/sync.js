// Synchronisation Moka : appareils, préférences de notification, historique chiffré de bout en bout.
// Le serveur ne voit jamais la clé de synchronisation : le navigateur en dérive un identifiant, un jeton d'accès et une clé de chiffrement.
// Il stocke : un identifiant, l'empreinte du jeton, les appareils (abonnements push), les préférences (lisibles : l'envoi des notifications en a besoin),
// et un blob d'historique chiffré (articles lus, écoutes, sauvegardés) qu'il ne peut pas lire.
const crypto = require("crypto");
const { conf, cmd, objet } = require("./_store");

const RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_COMPTES = 20, MAX_APPAREILS = 12, MAX_BLOB = 400000, MAX_PREFS = 8000, MAX_SUB = 4000;
const CAS = "local r=redis.call('HGET',KEYS[1],'rev') if not r then return -1 end if r~=ARGV[1] then return 0 end redis.call('HSET',KEYS[1],'blob',ARGV[2]) return redis.call('HINCRBY',KEYS[1],'rev',1)";

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const egal = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cle = (id) => "moka:s:" + id;
const propre = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);

function lireCorps(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (_) { return null; } }
  return null;
}
function vue(h) {
  const appareils = [];
  for (const [k, v] of Object.entries(h)) if (k.startsWith("d:")) { try { const d = JSON.parse(v); appareils.push({ id: k.slice(2), label: d.label, plateforme: d.plateforme, ajoute: d.ajoute, vu: d.vu, actif: d.actif !== false, abonne: !!d.sub }); } catch (_) {} }
  appareils.sort((a, b) => (a.ajoute || 0) - (b.ajoute || 0));
  let prefs = null; try { prefs = h.prefs ? JSON.parse(h.prefs) : null; } catch (_) {}
  return { rev: +h.rev || 0, prefs, prefsT: +h.prefsT || 0, appareils, blob: h.blob || null };
}

async function traiter(b) {
  if (!b || typeof b !== "object") return [400, { erreur: "requête invalide" }];
  const { op, id, auth } = b;
  if (!RE.test(id || "") || !RE.test(auth || "")) return [400, { erreur: "identifiants invalides" }];
  const K = cle(id), empreinte = sha(auth);

  if (op === "init") {
    if (b.rejoindre && !(await cmd("EXISTS", K))) return [404, { erreur: "aucune synchronisation ne correspond à ce code : vérifiez-le" }];
    const cree = await cmd("HSETNX", K, "a", empreinte);
    if (cree === 1) {
      const n = await cmd("INCR", "moka:n");
      if (n > MAX_COMPTES) { await cmd("DEL", K); await cmd("DECR", "moka:n"); return [403, { erreur: "nombre maximal de comptes atteint" }]; }
      await cmd("HSET", K, "rev", "0", "cree", String(Date.now()));
      await cmd("SADD", "moka:index", id);
      return [200, { ok: true, cree: true }];
    }
  }
  const h = objet(await cmd("HGETALL", K));
  if (!h.a || !egal(h.a, empreinte)) return [403, { erreur: "accès refusé" }];

  switch (op) {
    case "init": return [200, { ok: true, cree: false }];
    case "pull": return [200, vue(h)];
    case "push": {
      const sortie = {};
      if (b.prefs != null) {
        const s = JSON.stringify(b.prefs);
        if (s.length > MAX_PREFS || typeof b.prefs !== "object" || Array.isArray(b.prefs)) return [400, { erreur: "préférences invalides" }];
        const t = Number(b.prefsT) || 0;
        if (t > (+h.prefsT || 0)) await cmd("HSET", K, "prefs", s, "prefsT", String(Math.min(t, Date.now() + 86400000)));
      }
      if (typeof b.blob === "string") {
        if (b.blob.length > MAX_BLOB) return [413, { erreur: "historique trop volumineux" }];
        const r = await cmd("EVAL", CAS, 1, K, String(+b.baseRev || 0), b.blob);
        if (r === 0) { const v = vue(objet(await cmd("HGETALL", K))); return [409, { conflit: true, ...v }]; }
        sortie.rev = r;
      }
      return [200, { ok: true, ...vue(objet(await cmd("HGETALL", K))), ...sortie }];
    }
    case "appareil": {
      const d = b.appareil || {};
      const did = propre(d.id, 40);
      if (!/^[a-f0-9]{8,40}$/.test(did)) return [400, { erreur: "appareil invalide" }];
      const nb = Object.keys(h).filter((k) => k.startsWith("d:")).length;
      const ex = h["d:" + did] ? JSON.parse(h["d:" + did]) : null;
      if (!ex && nb >= MAX_APPAREILS) return [400, { erreur: "nombre maximal d'appareils atteint : supprimez-en un" }];
      let sub = ex && ex.sub;
      if (d.sub) {
        const s = JSON.stringify(d.sub);
        if (s.length > MAX_SUB || !d.sub.endpoint || !/^https:\/\//.test(d.sub.endpoint) || !d.sub.keys || !d.sub.keys.p256dh || !d.sub.keys.auth) return [400, { erreur: "abonnement invalide" }];
        sub = { endpoint: d.sub.endpoint, keys: { p256dh: d.sub.keys.p256dh, auth: d.sub.keys.auth } };
      }
      if (d.sans_abonnement) sub = null;
      const nouveau = { label: propre(d.label, 40) || (ex && ex.label) || "Appareil", plateforme: propre(d.plateforme, 20) || (ex && ex.plateforme) || "", ajoute: (ex && ex.ajoute) || Date.now(), vu: Date.now(), actif: ex ? ex.actif !== false : true, sub: sub || null };
      await cmd("HSET", K, "d:" + did, JSON.stringify(nouveau));
      return [200, { ok: true, ...vue(objet(await cmd("HGETALL", K))) }];
    }
    case "appareil-maj": {
      const did = propre(b.appareil, 40), cur = h["d:" + did];
      if (!cur) return [404, { erreur: "appareil introuvable" }];
      const d = JSON.parse(cur);
      if (typeof b.actif === "boolean") d.actif = b.actif;
      if (typeof b.label === "string" && propre(b.label, 40)) d.label = propre(b.label, 40);
      await cmd("HSET", K, "d:" + did, JSON.stringify(d));
      return [200, { ok: true, ...vue(objet(await cmd("HGETALL", K))) }];
    }
    case "appareil-suppr": {
      await cmd("HDEL", K, "d:" + propre(b.appareil, 40));
      return [200, { ok: true, ...vue(objet(await cmd("HGETALL", K))) }];
    }
    case "effacer": {
      await cmd("DEL", K); await cmd("SREM", "moka:index", id); await cmd("DECR", "moka:n");
      return [200, { ok: true }];
    }
    default: return [400, { erreur: "opération inconnue" }];
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const fin = (c, o) => { res.statusCode = c; res.end(JSON.stringify(o)); };
  if (req.method === "GET") return fin(200, { moka: "sync", stockage: !!conf() });   // diagnostic : aucune donnée, aucun secret
  if (req.method !== "POST") return fin(405, { erreur: "méthode non autorisée" });
  if (!conf()) return fin(503, { erreur: "stockage non configuré", code: "NO_STORE" });
  try {
    const [c, o] = await traiter(lireCorps(req));
    return fin(c, o);
  } catch (e) { return fin(500, { erreur: "erreur serveur" }); }
};
module.exports.traiter = traiter;
