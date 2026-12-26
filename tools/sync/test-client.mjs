// Tests de bout en bout du client de synchronisation (app/sync.js) contre l'API réelle + Redis local. Lancer : bash tools/sync/test.sh
import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.KV_REST_API_URL = "http://127.0.0.1:8799"; process.env.KV_REST_API_TOKEN = "test-token";
const api = require("../../app/api/sync.js");
const S = require("../../app/sync.js"); const U = S.utils;
let avant = null;                                                    // crochet : exécuté avant un appel d'API donné
globalThis.fetch ||= undefined; const vraiFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => { if (String(url).endsWith("/api/sync")) { const b = JSON.parse(o.body); if (avant && avant.op === b.op) { const f = avant.f; avant = null; await f(); } const [c, j] = await api.traiter(b); return { status: c, json: async () => j }; } return vraiFetch(url, o); };

function appareil(nom) {
  const ls = new Map(); const st = { lus: {}, ecoutes: {}, montres: {}, saved: {} }; const p = { prefs: null, t: 0 }; let sub = null;
  return { nom, ls, st, p, setSub(s) { sub = s; },
    adapter: { lire: async () => JSON.parse(JSON.stringify(st)), ecrire: async (s) => { Object.assign(st, JSON.parse(JSON.stringify(s))); }, prefsLire: async () => ({ ...p }), prefsEcrire: async (x, t) => { p.prefs = x; p.t = t; }, sub: async () => sub } };
}
const sur = async (d, f) => { globalThis.localStorage = { getItem: (k) => d.ls.has(k) ? d.ls.get(k) : null, setItem: (k, v) => d.ls.set(k, String(v)), removeItem: (k) => d.ls.delete(k) }; S._k = null; S.adapter = d.adapter; S.etat.appareils = []; return f(); };
let n = 0; const t = async (nom, f) => { await f(); n++; console.log("ok -", nom); };

await t("code : aller-retour et tolérance de saisie", async () => {
  const m = crypto.getRandomValues(new Uint8Array(32)); const c = U.versCode(m); assert.match(c, /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
  assert.deepEqual(U.depuisCode(c), m); assert.deepEqual(U.depuisCode(c.toLowerCase().replace(/-/g, " ")), m); assert.equal(U.depuisCode("abc"), null);
});
await t("chiffrement : aller-retour, clé fausse refusée", async () => {
  const k1 = await U.deriver(Uint8Array.alloc ? new Uint8Array(32).fill(1) : new Uint8Array(32).fill(1)), k2 = await U.deriver(new Uint8Array(32).fill(2));
  const blob = await U.chiffrer({ a: 1 }, k1.cle); assert.deepEqual(await U.dechiffrer(blob, k1.cle), { a: 1 }); await assert.rejects(U.dechiffrer(blob, k2.cle));
  assert.notEqual(k1.id, k2.id);
});
await t("fusion : union, plus récent gagne, retrait d'un favori", async () => {
  const f = U.fusion({ lus: { a: 5 }, ecoutes: {}, montres: {}, saved: { x: [1, 1], y: [3, 1] } }, { lus: { a: 9, b: 2 }, ecoutes: {}, montres: {}, saved: { x: [4, 0], y: [2, 0] } });
  assert.deepEqual(f.lus, { a: 9, b: 2 }); assert.deepEqual(f.saved, { x: [4, 0], y: [3, 1] });
});

const A = appareil("A"), B = appareil("B"); let code;
await t("A crée la synchronisation, B la rejoint avec le code", async () => {
  A.st.lus = { "art-secret-1": 10 }; A.st.saved = { "art-secret-1": [10, 1] }; A.p.prefs = { max_jour: 3 }; A.p.t = 100;
  code = await sur(A, () => S.creer()); assert.ok(code);
  await sur(B, () => S.rejoindre(code.toLowerCase()));
  assert.deepEqual(B.st.lus, { "art-secret-1": 10 }); assert.deepEqual(B.st.saved["art-secret-1"], [10, 1]); assert.equal(B.p.prefs.max_jour, 3);
});
await t("le serveur ne voit pas l'historique en clair", async () => {
  const r = await fetch("http://127.0.0.1:8799", { method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" }, body: JSON.stringify(["KEYS", "moka:s:*"]) });
  const cles = (await r.json()).result; assert.equal(cles.length, 1);
  const h = await (await fetch("http://127.0.0.1:8799", { method: "POST", headers: { Authorization: "Bearer test-token" }, body: JSON.stringify(["HGETALL", cles[0]]) })).json();
  const txt = JSON.stringify(h.result); assert.ok(!txt.includes("art-secret-1"), "identifiants d'articles lisibles côté serveur"); assert.ok(!txt.includes(code.replace(/-/g, "")));
});
await t("B lit et retire un favori ; A le reçoit", async () => {
  B.st.lus["art-2"] = 20; B.st.saved["art-secret-1"] = [30, 0]; await sur(B, () => S.sync());
  await sur(A, () => S.sync()); assert.equal(A.st.lus["art-2"], 20); assert.deepEqual(A.st.saved["art-secret-1"], [30, 0]);
});
await t("fusion : la mémoire du quiz garde la réponse la plus récente de chaque question", async () => {
  const f = U.fusion({ lus: {}, ecoutes: {}, montres: {}, saved: {}, quiz: { q1: [5, 2, 3, 1], q2: [9, 0, 1, 1] } }, { lus: {}, ecoutes: {}, montres: {}, saved: {}, quiz: { q1: [8, 3, 4, 1], q3: [2, 1, 1, 0] } });
  assert.deepEqual(f.quiz, { q1: [8, 3, 4, 1], q2: [9, 0, 1, 1], q3: [2, 1, 1, 0] });
  assert.deepEqual(U.fusion({ lus: { a: 1 } }, undefined).quiz, {});   // anciens appareils sans quiz
});
await t("écriture simultanée : conflit résolu par fusion, rien de perdu", async () => {
  A.st.ecoutes["art-A"] = 40; B.st.ecoutes["art-B"] = 41;
  // A est sur le point d'envoyer ; entre-temps B envoie : A reçoit un conflit (409), refusionne et réessaie
  avant = { op: "push", f: async () => { await sur(B, () => S.sync()); } };
  await sur(A, () => S.sync()); await sur(B, () => S.sync()); await sur(A, () => S.sync());
  assert.deepEqual(Object.keys(A.st.ecoutes).sort(), ["art-A", "art-B"]); assert.deepEqual(Object.keys(B.st.ecoutes).sort(), ["art-A", "art-B"]);
});
await t("préférences : la plus récente gagne dans les deux sens", async () => {
  B.p.prefs = { max_jour: 7 }; B.p.t = 500; await sur(B, () => S.sync()); await sur(A, () => S.sync()); assert.equal(A.p.prefs.max_jour, 7);
  A.p.prefs = { max_jour: 2 }; A.p.t = 400; await sur(A, () => S.sync()); assert.equal(A.p.prefs.max_jour, 7, "une modification plus ancienne ne l'emporte pas");
});
await t("appareils : enregistrés, visibles par les deux, désactivables, supprimables", async () => {
  A.setSub({ endpoint: "https://push.example/A", keys: { p256dh: "p", auth: "a" } }); B.setSub({ endpoint: "https://push.example/B", keys: { p256dh: "p", auth: "a" } });
  await sur(A, () => S.sync()); await sur(B, () => S.sync());
  let liste; await sur(A, async () => { await S.sync(); liste = S.etat.appareils; });
  assert.equal(liste.length, 2); const idB = await S.idAppareil({ endpoint: "https://push.example/B" });
  await sur(A, async () => { await S.sync(); await S.majAppareil(idB, { actif: false }); liste = S.etat.appareils; });
  assert.equal(liste.find((d) => d.id === idB).actif, false);
  await sur(B, async () => { await S.sync(); assert.equal(S.etat.appareils.find((d) => d.id === idB).actif, false, "B voit sa désactivation"); await S.supprimerAppareil(idB); assert.equal(S.etat.appareils.length, 1); });
});
await t("mauvais code : aucun compte créé par erreur", async () => {
  const C = appareil("C"); let err = null;
  await sur(C, async () => { try { await S.rejoindre(U.versCode(crypto.getRandomValues(new Uint8Array(32)))); } catch (e) { err = e; } });
  assert.ok(err && /ne correspond/.test(err.message)); assert.equal(C.ls.get("moka.sync.cle") ?? null, null, "la clé erronée doit être oubliée");
  const r = await (await fetch("http://127.0.0.1:8799", { method: "POST", headers: { Authorization: "Bearer test-token" }, body: JSON.stringify(["SCARD", "moka:index"]) })).json(); assert.equal(r.result, 1);
});
console.log(n, "tests réussis");
