// Service worker de Moka : cache réseau-d'abord + rappels de lecture (Web Push). Modèle : tools/build_site.py remplace 1496ee6dc3.
const C = "moka-1496ee6dc3";
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(["./", "data/articles.json?v=1496ee6dc3"]))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.includes("/audio/")) return;   // MP3 : requêtes partielles (Range) laissées au navigateur
  if (/\/(photos|icons)\//.test(u.pathname)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const cp = res.clone(); caches.open(C).then(c => c.put(e.request, cp)); return res; })));
  } else {
    e.respondWith(fetch(e.request).then(res => { const cp = res.clone(); caches.open(C).then(c => c.put(e.request, cp)); return res; }).catch(() => caches.match(e.request)));
  }
});

/* ---------- Rappels de lecture ----------
   Le serveur (GitHub Actions) envoie jusqu'à 8 candidats, du plus récent au plus ancien, jamais proposés.
   Ici, sur le téléphone, on choisit le premier qui n'est ni lu, ni déjà affiché, et qui existe encore.
   Lus / affichés : IndexedDB « moka-rappels », partagée avec la page. */
const CATS = { "afrique-vc": "VC Afrique", "capital": "Private Equity", "economie-afrique": "Économie Afrique", "energie-industrie": "Énergie", "tech": "Tech", "monde": "Monde" };
function idb() { return new Promise((ok, ko) => { const r = indexedDB.open("moka-rappels", 1);
  r.onupgradeneeded = () => { const d = r.result; for (const s of ["lus", "montres"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); }); }
async function cles(store) { try { const d = await idb(); return await new Promise((ok, ko) => { const q = d.transaction(store).objectStore(store).getAllKeys(); q.onsuccess = () => ok(new Set(q.result)); q.onerror = () => ko(q.error); }); } catch (e) { return new Set(); } }
async function noter(store, id) { try { const d = await idb(); await new Promise((ok, ko) => { const t = d.transaction(store, "readwrite"); t.objectStore(store).put(Date.now(), id); t.oncomplete = ok; t.onerror = () => ko(t.error); }); } catch (e) {} }
async function articlesExistants() {   // null = impossible de vérifier (hors ligne) : on fait confiance au serveur
  const get = async () => { const r = await fetch("data/articles.json", { cache: "no-cache" }); if (!r.ok) throw 0; return r.json(); };
  try { const l = await Promise.race([get(), new Promise((_, ko) => setTimeout(() => ko(0), 4000))]); return new Map(l.map(a => [a.id, a])); }
  catch (e) { try { const r = await caches.match("data/articles.json"); if (r) return new Map((await r.json()).map(a => [a.id, a])); } catch (e2) {} return null; }
}
function choisir(cands, lus, montres, existants) {
  const ok = cands.filter(c => c && c.id && c.t && (!existants || existants.has(c.id)));
  const rang = c => (!lus.has(c.id) && !montres.has(c.id)) ? 0 : !montres.has(c.id) ? 1 : !lus.has(c.id) ? 2 : 3;
  return ok.map((c, i) => [rang(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2])[0] || null;
}
function jour(d) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }); } catch (e) { return ""; } }
async function afficher(cands, existants) {
  const [lus, montres] = await Promise.all([cles("lus"), cles("montres")]);
  const c = choisir(cands, lus, montres, existants === undefined ? await articlesExistants() : existants);
  if (!c) return self.registration.showNotification("Moka", { body: "De nouvelles lectures vous attendent.", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-rappel", data: { url: "./" }, lang: "fr" });
  await noter("montres", c.id);
  const sous = [CATS[c.k] || "", c.d ? jour(c.d) : ""].filter(Boolean).join(" · ");
  return self.registration.showNotification(c.t, { body: sous ? "Moka · " + sous : "Moka", icon: c.i || "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-rappel", data: { url: "./#a-" + c.id, id: c.id }, lang: "fr" });
}
async function surPush(data) {
  let p = null; try { p = data ? data.json() : null; } catch (e) {}
  if (p && p.test) return self.registration.showNotification(p.title || "Moka · test des rappels", { body: p.body || "Les rappels arrivent bien sur ce téléphone.", icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "moka-test", data: { url: p.url || "./#rappels" }, lang: "fr" });
  if (p && Array.isArray(p.c) && p.c.length) return afficher(p.c);
  return afficher([], null);   // charge utile absente ou illisible : message neutre plutôt qu'une notification vide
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
self.mokaSurPush = surPush; self.mokaOuvrir = ouvrir; self.mokaChoisir = choisir;   // exposés pour les tests
self.addEventListener("push", e => e.waitUntil(surPush(e.data)));
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(ouvrir(e.notification.data && e.notification.data.url)); });
self.addEventListener("message", e => {   // test local depuis la page Rappels : même chemin d'affichage, sans serveur
  if (!e.data || e.data.type !== "moka-simuler") return;
  e.waitUntil(articlesExistants().then(m => { if (!m) return; const c = [...m.values()].sort((a, b) => (b.pdate || "").localeCompare(a.pdate || "")).slice(0, 8).map(a => ({ id: a.id, t: a.title, k: a.category, d: a.pdate || "", i: (a.image && a.image.src) || "" })); return afficher(c, m); }));
});
