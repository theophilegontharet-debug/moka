// Envoie UN rappel de lecture Moka par Web Push. Lancé par .github/workflows/rappels.yml.
// Secrets attendus (jamais affichés) : VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTION (un objet ou une liste d'objets JSON).
// Réglages publics : data/rappels.json. Articles : site/data/articles.json (déjà public).
// Options : --test (envoie une notification d'essai, ignore l'horaire) · --force (ignore l'horaire) · --dry (n'envoie rien)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import webpush from "web-push";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = new Set(process.argv.slice(2));
const TEST = args.has("--test"), FORCE = args.has("--force") || TEST, DRY = args.has("--dry");
const STATE_DIR = process.env.RAPPELS_STATE_DIR || path.join(ROOT, ".rappels-etat");
const STATE_FILE = path.join(STATE_DIR, "proposes.json");
const log = (m) => console.log(`[rappels] ${m}`);

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "data/rappels.json"), "utf8"));
const ARTICLES = process.env.RAPPELS_ARTICLES || path.join(ROOT, "site/data/articles.json");

// 1. Désactivé ou pas encore configuré : sortie propre, sans erreur.
if (process.env.RAPPELS_ACTIFS === "false") { log("Rappels désactivés (variable RAPPELS_ACTIFS=false). Rien à faire."); process.exit(0); }
const priv = process.env.VAPID_PRIVATE_KEY, subRaw = process.env.PUSH_SUBSCRIPTION;
if (!priv || !subRaw) { log("Rappels non activés : secret VAPID_PRIVATE_KEY ou PUSH_SUBSCRIPTION absent. Rien à faire."); process.exit(0); }
let subs;
try { const v = JSON.parse(subRaw); subs = (Array.isArray(v) ? v : [v]).filter((s) => s && s.endpoint && s.keys && s.keys.p256dh && s.keys.auth); }
catch { log("::error::PUSH_SUBSCRIPTION n'est pas un JSON valide. Recopiez-le depuis la page Rappels de Moka."); process.exit(1); }
if (!subs.length) { log("::error::PUSH_SUBSCRIPTION ne contient aucun abonnement complet."); process.exit(1); }

// 2. Horaire : seulement dans la plage [début, fin] à l'heure d'Abidjan, toutes les `pas_heures` heures.
const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: cfg.fuseau, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
if (!FORCE) {
  const inWindow = hour >= cfg.debut && hour <= cfg.fin && (hour - cfg.debut) % cfg.pas_heures === 0;
  if (!inWindow) { log(`Hors plage (${hour} h à ${cfg.fuseau}, plage ${cfg.debut}-${cfg.fin} h toutes les ${cfg.pas_heures} h). Rien à envoyer.`); process.exit(0); }
}

// 3. Choix des candidats : jamais proposés d'abord, du plus récent au plus ancien ; plus rien quand tout a été proposé.
function readState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return { proposes: [] }; } }
const state = readState();
const arts = JSON.parse(fs.readFileSync(ARTICLES, "utf8"));
const seen = new Set();
const list = arts.filter((a) => a && a.id && a.title && !seen.has(a.id) && seen.add(a.id))
  .sort((a, b) => (b.pdate || "").localeCompare(a.pdate || "") || (b.score || 0) - (a.score || 0));
const byId = new Map(list.map((a) => [a.id, a]));
const done = new Set(state.proposes.filter((id) => byId.has(id)));   // un article supprimé sort de l'état
const todo = list.filter((a) => !done.has(a.id));

const cut = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
let payload, first = null;
if (TEST) {
  payload = { v: 1, test: true, title: "Moka · test des rappels", body: "Si vous lisez ceci, les rappels arrivent bien sur ce téléphone.", url: "./#rappels" };
} else {
  if (!todo.length) { log(`Les ${list.length} actualités ont toutes été proposées : plus de rappel (aucune répétition). Ajoutez des articles pour relancer.`); process.exit(0); }
  const cands = todo.slice(0, Math.max(1, cfg.candidats || 8));
  first = cands[0];
  payload = { v: 1, c: cands.map((a) => ({ id: a.id, t: cut(a.title, 110), k: a.category, d: a.pdate || "", i: (a.image && a.image.src) || "" })) };
}

// 4. Envoi.
webpush.setVapidDetails("https://moka-tef5.vercel.app", cfg.cle_publique, priv);
const body = JSON.stringify(payload);
if (Buffer.byteLength(body) > 3500) { log("::error::Charge utile trop grande."); process.exit(1); }
if (DRY) { log(`Essai à blanc : ${TEST ? "notification de test" : `candidats ${payload.c.map((c) => c.id).join(", ")}`} (${Buffer.byteLength(body)} octets), ${subs.length} abonnement(s).`); process.exit(0); }

let ok = 0, gone = 0, fail = 0;
for (const s of subs) {
  try { await webpush.sendNotification(s, body, { TTL: 7200, urgency: "normal", topic: "moka-rappel" }); ok++; }
  catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) gone++; else { fail++; log(`Échec d'envoi (code ${e && e.statusCode ? e.statusCode : "réseau"}).`); } }
}
if (ok && first) { state.proposes = [...done, first.id]; fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(state)); }
log(`Envoyé : ${ok} · abonnement expiré : ${gone} · échec : ${fail}${first ? ` · premier candidat : ${first.id} (reste ${todo.length - (ok ? 1 : 0)} à proposer)` : ""}.`);
if (gone && !ok) log("::warning::L'abonnement n'est plus valide (rappels désactivés ou téléphone réinitialisé). Réactivez-les depuis la page Rappels de Moka puis remplacez le secret PUSH_SUBSCRIPTION.");
process.exit(fail && !ok ? 1 : 0);
