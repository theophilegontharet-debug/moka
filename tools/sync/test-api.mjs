// Tests de l'API de synchronisation contre un vrai Redis (voir redis-rest-shim.mjs). Lancer : bash tools/sync/test.sh
import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.KV_REST_API_URL = "http://127.0.0.1:8799"; process.env.KV_REST_API_TOKEN = "test-token";
const api = require("../../app/api/sync.js");
const b = (n) => Buffer.alloc(32, n).toString("base64url");           // 43 caractères
const ID = b(1), AUTH = b(2), AUTRE = b(3);
const q = async (o) => { const [c, r] = await api.traiter({ id: ID, auth: AUTH, ...o }); return { c, ...r }; };
let n = 0; const t = async (nom, f) => { await f(); n++; console.log("ok -", nom); };

await t("accès refusé sans compte", async () => { assert.equal((await q({ op: "pull" })).c, 403); });
await t("init crée puis reconnaît", async () => { assert.equal((await q({ op: "init" })).cree, true); assert.equal((await q({ op: "init" })).cree, false); });
await t("mauvais jeton refusé", async () => { assert.equal((await q({ op: "pull", auth: AUTRE })).c, 403); assert.equal((await q({ op: "init", auth: AUTRE })).c, 403); });
await t("identifiants invalides", async () => { assert.equal((await q({ op: "pull", id: "court" })).c, 400); });
await t("blob : CAS", async () => {
  let r = await q({ op: "push", baseRev: 0, blob: "AAA" }); assert.equal(r.c, 200); assert.equal(r.rev, 1);
  r = await q({ op: "push", baseRev: 0, blob: "BBB" }); assert.equal(r.c, 409); assert.equal(r.blob, "AAA"); assert.equal(r.rev, 1);
  r = await q({ op: "push", baseRev: 1, blob: "CCC" }); assert.equal(r.rev, 2);
  assert.equal((await q({ op: "pull" })).blob, "CCC");
});
await t("préférences : dernier écrivain", async () => {
  await q({ op: "push", prefs: { max_jour: 3 }, prefsT: 1000 });
  await q({ op: "push", prefs: { max_jour: 9 }, prefsT: 500 });
  let p = await q({ op: "pull" }); assert.equal(p.prefs.max_jour, 3); assert.equal(p.prefsT, 1000);
  await q({ op: "push", prefs: { max_jour: 5 }, prefsT: 2000 }); p = await q({ op: "pull" }); assert.equal(p.prefs.max_jour, 5);
  assert.equal((await q({ op: "push", prefs: [1] })).c, 400);
});
const SUB = { endpoint: "https://push.example/abc", keys: { p256dh: "P", auth: "A" } };
await t("appareils : ajout, mise à jour, désactivation, suppression", async () => {
  let r = await q({ op: "appareil", appareil: { id: "aabbccdd11223344", label: "iPhone", plateforme: "ios", sub: SUB } });
  assert.equal(r.appareils.length, 1); assert.equal(r.appareils[0].abonne, true); assert.equal(r.appareils[0].actif, true);
  assert.ok(!JSON.stringify(r).includes("push.example"), "l'abonnement ne doit pas être renvoyé au client");
  r = await q({ op: "appareil-maj", appareil: "aabbccdd11223344", actif: false, label: "Mon iPhone" });
  assert.equal(r.appareils[0].actif, false); assert.equal(r.appareils[0].label, "Mon iPhone");
  r = await q({ op: "appareil", appareil: { id: "aabbccdd11223344", label: "iPhone", sub: SUB } }); assert.equal(r.appareils[0].actif, false, "réenregistrer ne réactive pas");
  assert.equal((await q({ op: "appareil", appareil: { id: "zz", sub: SUB } })).c, 400);
  assert.equal((await q({ op: "appareil", appareil: { id: "aabbccdd11223355", sub: { endpoint: "http://x", keys: {} } } })).c, 400);
  assert.equal((await q({ op: "appareil-suppr", appareil: "aabbccdd11223344" })).appareils.length, 0);
});
await t("limite d'appareils", async () => {
  for (let i = 0; i < 12; i++) await q({ op: "appareil", appareil: { id: "00000000000000" + String(10 + i), sub: SUB } });
  assert.equal((await q({ op: "appareil", appareil: { id: "0000000000000099", sub: SUB } })).c, 400);
});
await t("limite de comptes", async () => {
  for (let i = 10; i < 30; i++) { const [c] = await api.traiter({ op: "init", id: b(i), auth: b(i + 100) }); if (i < 28) assert.equal(c, 200); }
  const [c] = await api.traiter({ op: "init", id: b(60), auth: b(61) }); assert.equal(c, 403);
});
await t("effacer", async () => { assert.equal((await q({ op: "effacer" })).c, 200); assert.equal((await q({ op: "pull" })).c, 403); });
console.log(n, "tests réussis");
