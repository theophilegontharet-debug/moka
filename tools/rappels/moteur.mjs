// Moteur de notifications Moka : choisit QUOI envoyer et QUAND, selon les réglages de l'appareil. Logique pure, testée par test-moteur.mjs.
// Entrées : articles (site/data/articles.json), narrations Patrick (site/audio/narrations.json), réglages, état, heure.
// Sortie : liste de notifications à envoyer { kind, payload, ids } et le nouvel état. Aucune écriture ici.
export const TYPES = ["alerte", "nouveau", "hebdo", "ecoute", "theme", "ancien"];   // ordre de priorité
export const DEFAUTS = {
  fuseau: "Africa/Abidjan", max_jour: 4, silence: { debut: 22, fin: 7 },
  cat: {
    nouveau: { on: true, heures: [8, 13, 19] },
    ancien: { on: true, heures: [11] },
    theme: { on: true, heures: [16], jours: [2, 5] },
    ecoute: { on: true, heures: [12], jours: [1, 3, 5] },
    alerte: { on: true },
    hebdo: { on: true, heures: [18], jours: [7] },
  },
};
const FENETRE_RATTRAPAGE_H = 2;   // un créneau manqué (retard de GitHub) peut encore partir dans les 2 h qui suivent
const JOURS_ALERTE = 2, JOURS_NOUVEAU_PUB = 10, JOURS_NOUVEAU_ADD = 3;
const REPROPOSE_JOURS = { nouveau: 3650, alerte: 3650, ancien: 90, ecoute: 45, theme: 30, hebdo: 0 };   // délai avant de reproposer le même article
const CROISE_JOURS = 7;                                                                            // tout article proposé n'importe comment est mis de côté 7 jours

const num = (v, a, b, d) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.min(b, Math.max(a, Math.round(+v))) : d);
const liste = (v, a, b, d) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((x) => Number.isInteger(x) && x >= a && x <= b))].sort((x, y) => x - y) : d);

export function fusion(p) {   // réglages reçus (non fiables) + valeurs par défaut
  p = p && typeof p === "object" ? p : {};
  const r = { fuseau: DEFAUTS.fuseau, max_jour: num(p.max_jour, 1, 12, DEFAUTS.max_jour), silence: {}, cat: {} };
  try { new Intl.DateTimeFormat("fr", { timeZone: p.fuseau }); if (p.fuseau) r.fuseau = String(p.fuseau); } catch { /* fuseau inconnu : défaut */ }
  r.silence = { debut: num(p.silence?.debut, 0, 23, DEFAUTS.silence.debut), fin: num(p.silence?.fin, 0, 23, DEFAUTS.silence.fin) };
  for (const k of TYPES) {
    const d = DEFAUTS.cat[k], c = p.cat?.[k] || {};
    r.cat[k] = { on: typeof c.on === "boolean" ? c.on : d.on };
    if (d.heures) r.cat[k].heures = liste(c.heures, 0, 23, d.heures).slice(0, 6);
    if (d.jours) r.cat[k].jours = liste(c.jours, 1, 7, d.jours);
  }
  return r;
}

export function local(now, tz) {   // date et heure locales, jour ISO (1 = lundi … 7 = dimanche)
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, h: Number(o.hour), dow: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(o.weekday) + 1 };
}
const jours = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5);
const ajoute = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const lundi = (d) => ajoute(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
const fr = (d, o) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { timeZone: "UTC", ...o });
const coupe = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const silencieux = (h, s) => (s.debut === s.fin ? false : s.debut < s.fin ? h >= s.debut && h < s.fin : h >= s.debut || h < s.fin);

export function etatVide() { return { proposes: {}, envoyes: {}, creneaux: {}, hebdo: [] }; }

function cand(a, narr) {
  const n = narr?.[a.id] && Object.values(narr[a.id])[0]?.comprendre;
  return { id: a.id, t: coupe(a.title, 110), k: a.category, d: a.pdate || a.published_date || "", p: a.published_date || a.pdate || "", s: a.score || 0,
    g: (a.tags || []).slice(0, 2).map((x) => coupe(x, 24)), ...(n ? { m: Math.max(1, Math.round((n.seconds || 60) / 60)) } : {}) };
}
function diversifie(list, n, parCat = 2) {   // garde l'ordre, au plus `parCat` par rubrique
  const out = [], cnt = {};
  for (const a of list) { if ((cnt[a.category] = (cnt[a.category] || 0) + 1) <= parCat) out.push(a); if (out.length >= n) break; }
  return out;
}

export function planifier({ articles, narr = {}, prefs, etat, now = new Date(), force = false, kind = null }) {
  const P = fusion(prefs), L = local(now, P.fuseau), E = structuredClone(etat || etatVide());
  const dedoublonnes = []; const vu = new Set();
  for (const a of articles) if (a && a.id && a.title && !vu.has(a.id) && vu.add(a.id)) dedoublonnes.push(a);
  const A = dedoublonnes;
  const joursDepuis = (id) => { const p = E.proposes[id]; return p ? jours(L.date, p.d) : Infinity; };
  const libre = (a, t) => joursDepuis(a.id) > Math.max(CROISE_JOURS, E.proposes[a.id]?.k === t ? REPROPOSE_JOURS[t] : 0) || (!E.proposes[a.id]);
  // purge de l'état
  for (const [id, p] of Object.entries(E.proposes)) if (jours(L.date, p.d) > 400) delete E.proposes[id];
  for (const d of Object.keys(E.envoyes)) if (jours(L.date, d) > 14) delete E.envoyes[d];
  for (const k of Object.keys(E.creneaux)) if (jours(L.date, k.slice(0, 10)) > 3) delete E.creneaux[k];

  const recentPub = (a) => jours(L.date, a.pdate || a.published_date || "1970-01-01") <= JOURS_NOUVEAU_PUB;
  const recentAdd = (a) => jours(L.date, a.added || "1970-01-01") <= JOURS_NOUVEAU_ADD;
  const trie = (l) => l.sort((x, y) => (y.score || 0) - (x.score || 0) || String(y.pdate).localeCompare(String(x.pdate)));
  const construire = {
    // « nouveau » = publié récemment ET intégré récemment : un article de backfill (vieux) n'est jamais présenté comme une actualité
    nouveau: () => { const c = diversifie(trie(A.filter((a) => recentPub(a) && recentAdd(a) && libre(a, "nouveau"))), 6); return c.length ? { v: 2, k: "nouveau", c: c.map((a) => cand(a, narr)) } : null; },
    // « ancien » = archive non lue, pas une actualité : on tourne selon le jour pour varier
    ancien: () => {
      const pool = A.filter((a) => !recentPub(a) && (a.score || 0) >= 55 && libre(a, "ancien")).map((a) => [(a.score || 0) + (hash(a.id + L.date) % 25), a]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
      const c = diversifie(pool, 6); return c.length ? { v: 2, k: "ancien", c: c.map((a) => cand(a, narr)) } : null; },
    theme: () => {
      const pool = A.filter((a) => libre(a, "theme") && (a.score || 0) >= 55); const par = {};
      for (const a of trie([...pool])) (par[a.category] ||= []).push(a);
      const cats = Object.keys(par).sort((x, y) => (E.themes?.[x] || "").localeCompare(E.themes?.[y] || ""));   // la rubrique mise en avant il y a le plus longtemps d'abord
      const c = cats.slice(0, 3).flatMap((k) => par[k].slice(0, 2)); return c.length ? { v: 2, k: "theme", c: c.map((a) => cand(a, narr)) } : null; },
    ecoute: () => { const pool = trie(A.filter((a) => narr?.[a.id] && libre(a, "ecoute"))); const c = diversifie(pool, 6); return c.length ? { v: 2, k: "ecoute", c: c.map((a) => cand(a, narr)) } : null; },
    hebdo: () => {
      const lun = lundi(L.date), fin = ajoute(lun, 6);
      if (E.hebdo.includes(lun)) return null;
      const sem = trie(A.filter((a) => (a.published_date || a.pdate || "") >= lun && (a.published_date || a.pdate || "") <= fin));
      if (!sem.length) return null;
      const cats = new Set(sem.map((a) => a.category)).size;
      return { v: 2, k: "hebdo", title: `Votre semaine du ${fr(lun, { day: "numeric" })} au ${fr(fin, { day: "numeric", month: "long" })}`,
        body: coupe(`${sem.length} actualité${sem.length > 1 ? "s" : ""}, ${cats} rubrique${cats > 1 ? "s" : ""}. À la une : ${sem[0].title}`, 170), url: `./#semaine-${lun}`, w: lun, c: sem.slice(0, 1).map((a) => cand(a, narr)) };
    },
    alerte: () => {
      const important = (a) => (a.score || 0) >= (["monde", "energie-industrie", "economie-afrique"].includes(a.category) ? 80 : 90);
      const c = trie(A.filter((a) => important(a) && jours(L.date, a.pdate || a.published_date || "1970-01-01") <= JOURS_ALERTE && recentAdd(a) && libre(a, "alerte") && a.kind !== "analyse"))[0];
      return c ? { v: 2, k: "alerte", b: coupe(c.brief || c.dek || "", 150), c: [cand(c, narr)] } : null; },
  };

  const envois = [], note = [];
  const total = () => E.envoyes[L.date] || 0;
  const calme = silencieux(L.h, P.silence);
  const peut = (t) => force || (P.cat[t].on && !calme && total() < P.max_jour);
  const echeance = (t) => {   // créneau dû : renvoie la clé du créneau
    const c = P.cat[t]; if (force) return `${L.date}|${t}|force`;
    if (c.jours && !c.jours.includes(L.dow)) return null;
    for (const h of c.heures || []) { const k = `${L.date}|${t}|${h}`; if (!E.creneaux[k] && L.h >= h && L.h - h <= FENETRE_RATTRAPAGE_H) return k; }
    return null;
  };
  const ordre = kind ? [kind] : TYPES;
  let ordinaire = false;
  for (const t of ordre) {
    if (!P.cat[t] || !peut(t)) continue;
    if (t !== "alerte" && ordinaire) continue;                       // une seule notification ordinaire par passage (espacement naturel)
    if (!force && total() >= P.max_jour) break;
    const cle = t === "alerte" ? `${L.date}|alerte|${now.getUTCHours()}` : echeance(t);
    if (!cle) { note.push(`${t} : pas de créneau`); continue; }
    if (t === "alerte" && E.creneaux[cle]) continue;                // au plus une alerte par heure
    const payload = construire[t](); if (!payload) { note.push(`${t} : rien de pertinent à proposer`); continue; }
    envois.push({ kind: t, payload, cle });
    E.creneaux[cle] = 1; E.envoyes[L.date] = total() + 1;
    const ids = (payload.c || []).map((x) => x.id);
    if (t === "alerte") E.proposes[ids[0]] = { k: "alerte", d: L.date };
    if (t === "hebdo") E.hebdo = [...E.hebdo.slice(-8), payload.w];
    if (t !== "alerte") ordinaire = true;
    if (kind || force) break;
  }
  return { envois, etat: E, notes: note, locale: L, prefs: P };
}

// À appeler quand l'envoi a réussi : les articles proposés ne le seront plus avant le délai prévu pour ce type.
export function valider(etat, envoi, now = new Date(), tz = DEFAUTS.fuseau) {
  const d = local(now, tz).date, e = structuredClone(etat), c = envoi.payload.c || [];
  if (["nouveau", "ancien", "theme", "ecoute"].includes(envoi.kind)) {
    // le téléphone choisira parmi les candidats : on marque tous ceux qui ont été offerts pour 7 jours (croisé), et on retient la rubrique
    for (const x of c) e.proposes[x.id] = { k: envoi.kind, d };
    if (envoi.kind === "theme") { e.themes ||= {}; for (const x of c) e.themes[x.k] = d; }
  }
  return e;
}
