// Service worker de Moka : cache réseau-d'abord + rappels de lecture (Web Push). Modèle : tools/build_site.py remplace d637b7ff0d.
const C = "moka-d637b7ff0d";
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(["./", "data/articles.json?v=d637b7ff0d"]))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/api/")) return;   // synchronisation : jamais en cache
  if (u.pathname.includes("/audio/")) return;   // MP3 : requêtes partielles (Range) laissées au navigateur
  if (/\/(photos|icons)\//.test(u.pathname)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const cp = res.clone(); caches.open(C).then(c => c.put(e.request, cp)); return res; })));
  } else {
    e.respondWith(fetch(e.request).then(res => { const cp = res.clone(); caches.open(C).then(c => c.put(e.request, cp)); return res; }).catch(() => caches.match(e.request)));
  }
});

/* ---------- Notifications Moka ----------
   Le serveur (GitHub Actions) applique les réglages de l'appareil (types, horaires, plafond, silence) et envoie une liste de candidats.
   Ici, sur l'appareil, on choisit selon l'historique (lus, déjà montrés, écoutés) pour proposer un article non lu, dans une rubrique
   appréciée mais en variant. Types : nouveau, ancien (archive), theme, ecoute (Patrick), alerte, hebdo. Chaque notification ouvre son contenu.
   Historique : IndexedDB « moka-rappels » (v2), partagée avec la page. */
const CATS = { "afrique-vc": "VC Afrique", "capital": "Private Equity", "economie-afrique": "Économie Afrique", "energie-industrie": "Énergie", "tech": "Tech", "monde": "Monde" };
const STORES = ["lus", "montres", "ecoutes"];
function idb() { return new Promise((ok, ko) => { const r = indexedDB.open("moka-rappels", 2);
  r.onupgradeneeded = () => { const d = r.result; for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }); }
async function entrees(store) {   // Map id → date d'ajout (ms)
  try { const d = await idb(); return await new Promise((ok, ko) => { const m = new Map(), q = d.transaction(store).objectStore(store).openCursor();
    q.onsuccess = () => { const c = q.result; if (c) { m.set(c.key, c.value); c.continue(); } else ok(m); }; q.onerror = () => ko(q.error); }); } catch (e) { return new Map(); } }
async function noter(store, id) { try { const d = await idb(); await new Promise((ok, ko) => { const t = d.transaction(store, "readwrite"); t.objectStore(store).put(Date.now(), id); t.oncomplete = ok; t.onerror = () => ko(t.error); }); } catch (e) {} }
async function articlesExistants() {   // null = impossible de vérifier (hors ligne) : on fait confiance au serveur
  const get = async () => { const r = await fetch("data/articles.json", { cache: "no-cache" }); if (!r.ok) throw 0; return r.json(); };
  try { const l = await Promise.race([get(), new Promise((_, ko) => setTimeout(() => ko(0), 4000))]); return new Map(l.map(a => [a.id, a])); }
  catch (e) { try { const r = await caches.match("data/articles.json"); if (r) return new Map((await r.json()).map(a => [a.id, a])); } catch (e2) {} return null; }
}
// Goûts : part des lectures (récentes plus pesantes) et écoutes par rubrique et par thème, calculée sur l'historique local.
function gouts(lus, ecoutes, existants) {
  const cat = {}, tag = {}; let tot = 0; const now = Date.now();
  const add = (m, w) => { for (const [id, t] of m) { const a = existants && existants.get(id); if (!a) continue; const p = w * Math.pow(0.5, (now - t) / (30 * 864e5)); cat[a.category] = (cat[a.category] || 0) + p; for (const g of (a.tags || [])) tag[g] = (tag[g] || 0) + p; tot += p; } };
  add(lus, 1); add(ecoutes, 1.5);
  return { cat, tag, tot };
}
// Classe les candidats : non lus d'abord ; goût (rubrique + thèmes) ; importance ; variété (on évite la rubrique de la dernière notification) ; ordre du serveur en dernier.
function classer(cands, ctx) {
  const { lus, montres, existants, g, derniere } = ctx;
  const ok = cands.filter(c => c && c.id && c.t && (!existants || existants.has(c.id)));
  const note = (c, i) => {
    const rang = (!lus.has(c.id) && !montres.has(c.id)) ? 0 : !montres.has(c.id) ? 1 : !lus.has(c.id) ? 2 : 3;
    const goutCat = g.tot ? (g.cat[c.k] || 0) / g.tot : 0, goutTag = g.tot ? Math.max(0, ...(c.g || []).map(x => (g.tag[x] || 0) / g.tot)) : 0;
    const variete = derniere && derniere === c.k ? -0.25 : 0;
    return [rang, -(goutCat * 0.6 + goutTag * 0.4 + (c.s || 0) / 100 * 0.5 + variete), i];
  };
  return ok.map((c, i) => [note(c, i), c]).sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || a[0][2] - b[0][2]).map(x => x[1]);
}
const choisir = (cands, lus, montres, existants) => classer(cands, { lus, montres, existants, g: { cat: {}, tag: {}, tot: 0 }, derniere: null })[0] || null;   // exposé pour les tests
function jour(d, long) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", long ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } : { day: "numeric", month: "long", timeZone: "UTC" }); } catch (e) { return ""; } }
function rubrique(k) { return CATS[k] || ""; }
// Texte par type. Jamais « nouveau » pour une archive ; la date indiquée est toujours celle de PUBLICATION.
function texte(kind, c, n) {
  const pub = c.p || c.d, dpub = pub ? jour(pub, kind === "ancien") : "";
  const sous = (x) => [rubrique(c.k), x].filter(Boolean).join(" · ");
  if (kind === "ancien") return { title: c.t, body: "Dans les archives · " + sous(dpub ? "publié le " + dpub : "") };
  if (kind === "ecoute") return { title: "Écoutez Patrick : " + c.t, body: sous((c.m ? c.m + " min d'écoute" : "") ) };
  if (kind === "theme") return { title: rubrique(c.k) + " : à lire", body: c.t + (n > 1 ? " · et " + (n - 1) + " autre" + (n > 2 ? "s" : "") + " dans cette rubrique" : "") };
  if (kind === "alerte") return { title: "Alerte éco · " + c.t, body: "" };
  return { title: c.t, body: "Nouveau · " + sous(dpub ? "publié le " + dpub : "") };
}
async function afficher(p, existants) {
  const kind = p.k || "nouveau", cands = p.c || [];
  const [lus, montres, ecoutes] = await Promise.all([entrees("lus"), entrees("montres"), entrees("ecoutes")]);
  existants = existants === undefined ? await articlesExistants() : existants;
  if (kind === "hebdo") return self.registration.showNotification(p.title || "Votre semaine sur Moka", { body: p.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-hebdo", data: { url: p.url || "./" }, lang: "fr" });
  const derniere = (() => { let best = null, t0 = 0; for (const [id, t] of montres) if (t > t0 && existants && existants.get(id)) { t0 = t; best = existants.get(id).category; } return best; })();
  const g = gouts(lus, ecoutes, existants);
  let rang = classer(cands, { lus, montres, existants, g, derniere });
  if (kind === "theme" && rang.length) {   // rubrique la plus appréciée parmi les candidats, mais pas celle de la dernière notification si possible
    const par = {}; for (const c of rang) (par[c.k] ||= []).push(c);
    const ks = Object.keys(par).sort((a, b) => (a === derniere) - (b === derniere));
    rang = par[ks[0]];
  }
  const c = rang[0];
  if (!c) return self.registration.showNotification("Moka", { body: "De nouvelles lectures vous attendent.", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-rappel", data: { url: "./" }, lang: "fr" });
  await noter("montres", c.id);
  const t = texte(kind, c, rang.length), body = kind === "alerte" ? (p.b || "Actualité économique majeure.") : t.body;
  return self.registration.showNotification(t.title, { body, icon: c.i || (existants && existants.get(c.id)?.image?.src) || "icons/icon-192.png", badge: "icons/icon-192.png",
    tag: "moka-" + kind, data: { url: "./#a-" + c.id, id: c.id, kind }, lang: "fr", renotify: kind === "alerte" });
}
async function surPush(data) {
  let p = null; try { p = data ? data.json() : null; } catch (e) {}
  if (p && p.test) return self.registration.showNotification(p.title || "Moka · test des notifications", { body: p.body || "Les notifications arrivent bien sur cet appareil.", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-test", data: { url: p.url || "./#notifications" }, lang: "fr" });
  if (p && Array.isArray(p.c) && p.c.length) return afficher(p);          // v1 (sans type) = « nouveau »
  if (p && p.k === "hebdo") return afficher(p);
  return afficher({ k: "nouveau", c: [] }, null);   // charge utile absente ou illisible : message neutre plutôt qu'une notification vide
}
async function ouvrir(url) {
  const u = new URL(url || "./", self.registration.scope).href;
  const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of cs) if (c.url.startsWith(self.registration.scope)) {
    try { await c.focus(); } catch (e) {}   // refusé hors d'un vrai toucher (cas des essais) : on navigue quand même
    try { c.postMessage({ type: "moka-aller", url: u }); } catch (e) {}
    try { if ("navigate" in c) await c.navigate(u); } catch (e) {}
    return;
  }
  return self.clients.openWindow(u);
}
self.mokaSurPush = surPush; self.mokaOuvrir = ouvrir; self.mokaChoisir = choisir; self.mokaClasser = classer;   // exposés pour les tests
self.addEventListener("push", e => e.waitUntil(surPush(e.data)));
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(ouvrir(e.notification.data && e.notification.data.url)); });
self.addEventListener("message", e => {   // test local depuis la page Notifications : même chemin d'affichage, sans serveur ; un type au choix
  if (!e.data || e.data.type !== "moka-simuler") return;
  const kind = e.data.kind || "nouveau";
  e.waitUntil(articlesExistants().then(m => { if (!m) return;
    const tous = [...m.values()], cd = a => ({ id: a.id, t: a.title, k: a.category, d: a.pdate || "", p: a.published_date || a.pdate || "", s: a.score || 0, g: (a.tags || []).slice(0, 2), i: (a.image && a.image.src) || "", m: 1 });
    const rec = tous.sort((a, b) => (b.pdate || "").localeCompare(a.pdate || ""));
    if (kind === "hebdo") { const top = rec.slice(0, 5); return afficher({ k: "hebdo", title: "Votre semaine sur Moka", body: top.length + " actualités récentes. À la une : " + top[0].title, url: "./#semaine-" + (() => { const d = new Date((top[0].published_date || top[0].pdate) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })(), c: [] }, m); }
    if (kind === "alerte") { const a = [...tous].sort((x, y) => (y.score || 0) - (x.score || 0))[0]; return afficher({ k: "alerte", b: (a.brief || a.dek || "").slice(0, 150), c: [cd(a)] }, m); }
    const pool = kind === "ancien" ? rec.slice(10) : rec.slice(0, 20);
    return afficher({ k: kind, c: pool.slice(0, 8).map(cd) }, m); }));
});
