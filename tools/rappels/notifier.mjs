// Envoie les notifications Moka (Web Push) selon les réglages de chaque appareil. Lancé chaque heure par .github/workflows/rappels.yml.
// Secrets (jamais affichés) : VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION (un abonnement ou une liste ; chacun peut porter un champ « prefs »).
// Options : --test[=type] notification d'essai · --force[=type] envoie maintenant (ignore horaires, silence, plafond) · --dry n'envoie rien · --now=ISO
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import webpush from "web-push";
import { planifier, valider, etatVide, TYPES } from "./moteur.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const arg = (n) => process.argv.slice(2).find((a) => a === `--${n}` || a.startsWith(`--${n}=`));
const val = (n) => { const a = arg(n); return a && a.includes("=") ? a.split("=")[1] : a ? true : null; };
const TEST = val("test"), FORCE = val("force"), DRY = !!arg("dry");
const NOW = val("now") && val("now") !== true ? new Date(val("now")) : new Date();
const STATE_DIR = process.env.RAPPELS_STATE_DIR || path.join(ROOT, ".rappels-etat");
const STATE_FILE = path.join(STATE_DIR, "etat.json");
const log = (m) => console.log(`[notifications] ${m}`);

// --verifier : contrôle que la clé privée enregistrée correspond à la clé publique de Moka (data/rappels.json). N'affiche JAMAIS la clé.
if (arg("verifier")) {
  const pub = JSON.parse(fs.readFileSync(path.join(ROOT, "data/rappels.json"), "utf8")).cle_publique, k = process.env.VAPID_PRIVATE_KEY;
  if (!k) { log("::error::Secret VAPID_PRIVATE_KEY absent ou vide."); process.exit(1); }
  try {
    const e = crypto.createECDH("prime256v1"); e.setPrivateKey(Buffer.from(k.trim(), "base64url"));
    if (e.getPublicKey().toString("base64url") === pub) { log("✓ La clé privée correspond à la clé publique de Moka. Vous pouvez tester l'envoi."); process.exit(0); }
    log("::error::✗ Cette clé privée NE correspond PAS à la clé publique de Moka (aucune clé n'est affichée). Cherchez l'autre clé, ou voir docs/NOTIFICATIONS.md pour en créer une nouvelle."); process.exit(1);
  } catch { log("::error::✗ Format invalide : la clé privée VAPID est une chaîne de 43 caractères (lettres, chiffres, - et _), sans espace ni guillemet."); process.exit(1); }
}
if (process.env.RAPPELS_ACTIFS === "false") { log("Notifications désactivées (variable RAPPELS_ACTIFS=false)."); process.exit(0); }
const priv = process.env.VAPID_PRIVATE_KEY, subRaw = process.env.PUSH_SUBSCRIPTION;
const REDIS_URL = (process.env.MOKA_REDIS_URL || "").replace(/\/+$/, ""), REDIS_TOKEN = process.env.MOKA_REDIS_TOKEN || "";

// Appareils : la base de synchronisation (gérée depuis Moka › Notifications) fait foi dès qu'elle contient un appareil actif ;
// sinon (base non configurée, injoignable ou vide), repli sur le secret PUSH_SUBSCRIPTION comme avant.
async function redis(...a) {
  const r = await fetch(REDIS_URL, { method: "POST", headers: { Authorization: "Bearer " + REDIS_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(a) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`redis ${r.status}`);
  return j.result;
}
async function appareilsSynchronises() {
  const out = { subs: [], comptes: 0, inactifs: 0 };
  const ids = (await redis("SMEMBERS", "moka:index")) || [];
  for (const id of ids) {
    const l = (await redis("HGETALL", "moka:s:" + id)) || []; const h = {}; for (let i = 0; i + 1 < l.length; i += 2) h[l[i]] = l[i + 1];
    let prefs; try { prefs = h.prefs ? JSON.parse(h.prefs) : undefined; } catch { prefs = undefined; }
    out.comptes++;
    for (const [k, v] of Object.entries(h)) if (k.startsWith("d:")) {
      try { const d = JSON.parse(v); if (!d.sub || !d.sub.endpoint) continue; if (d.actif === false) { out.inactifs++; continue; }
        out.subs.push({ endpoint: d.sub.endpoint, keys: d.sub.keys, prefs, _label: d.label }); } catch {}
    }
  }
  return out;
}
let subs = [], source = "secret";
if (REDIS_URL && REDIS_TOKEN) {
  try {
    const r = await appareilsSynchronises();
    if (r.subs.length) { subs = r.subs; source = "synchronisation"; log(`Appareils : ${r.subs.length} actif(s) dans la synchronisation (${r.comptes} compte(s), ${r.inactifs} désactivé(s)).`); }
    else log(`Synchronisation configurée mais aucun appareil actif (${r.comptes} compte(s), ${r.inactifs} désactivé(s)) : repli sur le secret PUSH_SUBSCRIPTION.`);
  } catch (e) { log(`::warning::Synchronisation injoignable (${e.message}) : repli sur le secret PUSH_SUBSCRIPTION.`); }
}
if (arg("appareils")) {   // diagnostic : n'affiche ni adresse ni clé
  log(`Source des appareils : ${source}.`); for (const s of subs) log(`- ${s._label || "(sans nom)"} · …${s.endpoint.slice(-6)}`); process.exit(0);
}
if (!subs.length) {
  if (!priv || !subRaw) { log("Non activé : aucun appareil (synchronisation vide) et secret PUSH_SUBSCRIPTION absent. Rien à faire."); process.exit(0); }
  try { const v = JSON.parse(subRaw); subs = (Array.isArray(v) ? v : [v]).filter((s) => s && s.endpoint && s.keys && s.keys.p256dh && s.keys.auth); }
  catch { log("::error::PUSH_SUBSCRIPTION n'est pas un JSON valide. Recopiez le code depuis la page Notifications de Moka."); process.exit(1); }
  if (!subs.length) { log("::error::PUSH_SUBSCRIPTION ne contient aucun abonnement complet."); process.exit(1); }
}
if (!priv) { log("Non activé : secret VAPID_PRIVATE_KEY absent. Rien à faire."); process.exit(0); }
{ const vus = new Set(); subs = subs.filter((s) => !vus.has(s.endpoint) && vus.add(s.endpoint)); }

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "data/rappels.json"), "utf8"));
const articles = JSON.parse(fs.readFileSync(process.env.RAPPELS_ARTICLES || path.join(ROOT, "site/data/articles.json"), "utf8"));
const narr = (() => { try { return JSON.parse(fs.readFileSync(process.env.RAPPELS_NARRATIONS || path.join(ROOT, "site/audio/narrations.json"), "utf8")); } catch { return {}; } })();
const etats = (() => { try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return {}; } })();   // un état par abonnement (clé = fin de l'endpoint)
if (etats.proposes) { for (const k of Object.keys(etats)) delete etats[k]; }                                     // ancien format : repart de zéro

webpush.setVapidDetails("https://moka-tef5.vercel.app", cfg.cle_publique, priv);
let ok = 0, gone = 0, fail = 0, rien = 0;
for (const s of subs) {
  const id = s.endpoint.slice(-24);
  const etat = etats[id] || etatVide();
  const envoyer = async (payload) => {
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body) > 3500) throw new Error("charge utile trop grande");
    if (DRY) { log(`[essai à blanc] ${payload.k || "test"} : ${Buffer.byteLength(body)} octets · ${payload.title || (payload.c || []).map((c) => c.id.slice(0, 40)).join(" | ")}`); return true; }
    try { await webpush.sendNotification(s, body, { TTL: payload.k === "alerte" ? 3600 : 21600, urgency: payload.k === "alerte" ? "high" : "normal", topic: `moka-${payload.k || "test"}` }); ok++; return true; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) gone++; else { fail++; log(`Échec d'envoi (code ${e && e.statusCode ? e.statusCode : "réseau"}).`); } return false; }
  };
  if (TEST) {
    const t = TEST === true ? "nouveau" : TEST;
    await envoyer({ v: 2, test: true, k: t, title: "Moka · test des notifications", body: `Notification d'essai (${t}) : elle arrive bien sur cet appareil.`, url: "./#notifications" }); continue;
  }
  const kind = FORCE && FORCE !== true ? FORCE : null;
  if (kind && !TYPES.includes(kind)) { log(`::error::type inconnu « ${kind} » (types : ${TYPES.join(", ")})`); process.exit(1); }
  const plan = planifier({ articles, narr, prefs: s.prefs, etat, now: NOW, force: !!FORCE, kind });
  if (!plan.envois.length) { rien++; log(`Rien à envoyer à ${plan.locale.date} ${plan.locale.h} h (${plan.prefs.fuseau}) : ${plan.notes.join(" · ") || "plafond, silence ou aucun créneau"}.`); continue; }
  let e2 = plan.etat;
  for (const env of plan.envois) {
    if (await envoyer(env.payload)) { e2 = valider(e2, env, NOW, plan.prefs.fuseau); log(`Envoyé : ${env.kind}${env.payload.c?.[0] ? ` · ${env.payload.c.length} candidat(s), premier : ${env.payload.c[0].id.slice(0, 50)}` : ""}.`); }
  }
  if (!DRY) etats[id] = e2;
}
if (!DRY) { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(etats)); }
log(`Terminé : ${ok} envoyé(s) · abonnement expiré : ${gone} · échec : ${fail} · sans envoi : ${rien}.`);
if (gone && !ok) log("::warning::L'abonnement n'est plus valide (notifications désactivées ou appareil réinitialisé). Réactivez-les depuis la page Notifications de Moka puis remplacez le secret PUSH_SUBSCRIPTION.");
process.exit(fail && !ok ? 1 : 0);
