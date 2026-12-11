// Tests du moteur sur les vraies données de Moka : node tools/rappels/test-moteur.mjs
import fs from "node:fs";
import assert from "node:assert/strict";
import { planifier, valider, etatVide, fusion, DEFAUTS } from "./moteur.mjs";
const arts = JSON.parse(fs.readFileSync(new URL("../../site/data/articles.json", import.meta.url)));
const narr = JSON.parse(fs.readFileSync(new URL("../../site/audio/narrations.json", import.meta.url)));
const SANS = { cat: { alerte: { on: false } } };   // isole les types ordinaires des alertes
const T = (iso) => new Date(iso);
let n = 0; const ok = (nom, f) => { f(); n++; console.log("✓", nom); };

ok("réglages invalides → valeurs par défaut", () => {
  const p = fusion({ max_jour: "abc", fuseau: "Nulle/Part", cat: { nouveau: { heures: [99, "x", 8] } }, silence: { debut: -4 } });
  assert.equal(p.max_jour, DEFAUTS.max_jour); assert.equal(p.fuseau, "Africa/Abidjan"); assert.deepEqual(p.cat.nouveau.heures, [8]); assert.equal(p.silence.debut, 0);
});
ok("créneau 'nouveau' de 13 h : une notification, articles récents et récemment intégrés seulement", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T13:10:00Z") });
  assert.equal(r.envois.length, 1); const e = r.envois[0]; assert.equal(e.kind, "nouveau");
  for (const c of e.payload.c) assert.ok(c.d >= "2026-12-01", `${c.id} publié le ${c.d} ne doit pas être présenté comme nouveau`);
});
ok("le backfill (publié il y a plus de 10 jours) n'est jamais 'nouveau'", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T13:10:00Z"), force: true, kind: "nouveau" });
  assert.ok(r.envois[0].payload.c.every((c) => c.d >= "2026-12-01"));
});
ok("'ancien' ne propose que des archives (pas d'actualité récente)", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T11:05:00Z") });
  assert.equal(r.envois[0].kind, "ancien"); assert.ok(r.envois[0].payload.c.length >= 3);
  assert.ok(r.envois[0].payload.c.every((c) => c.d < "2026-12-01"));
});
ok("silence nocturne : rien la nuit, même si un créneau est réglé", () => {
  const r = planifier({ articles: arts, narr, prefs: { cat: { alerte: { on: false }, nouveau: { heures: [3] } } }, etat: etatVide(), now: T("2026-12-11T03:05:00Z") });
  assert.equal(r.envois.length, 0);
});
ok("plafond quotidien respecté", () => {
  let etat = etatVide(); let envoyes = 0;
  for (const h of [8, 11, 12, 13, 16, 18, 19, 20]) {
    const r = planifier({ articles: arts, narr, prefs: { max_jour: 2, cat: { alerte: { on: false }, ancien: { heures: [11] }, nouveau: { heures: [8, 13, 19] } } }, etat, now: T(`2026-12-11T${String(h).padStart(2, "0")}:05:00Z`) });
    for (const e of r.envois) { envoyes++; etat = valider(r.etat, e, T("2026-12-11T12:00:00Z")); } if (!r.envois.length) etat = r.etat;
  }
  assert.equal(envoyes, 2);
});
ok("pas de répétition : un article offert n'est pas reproposé avant le délai", () => {
  let etat = etatVide(); const vus = new Set();
  for (let j = 11; j <= 20; j++) {
    const r = planifier({ articles: arts, narr, prefs: SANS, etat, now: T(`2026-12-${j}T11:05:00Z`), kind: "ancien", force: true });
    if (!r.envois.length) continue; const e = r.envois[0];
    for (const c of e.payload.c) { assert.ok(!vus.has(c.id), `${c.id} reproposé`); vus.add(c.id); }
    etat = valider(r.etat, e, T(`2026-12-${j}T11:05:00Z`));
  }
  assert.ok(vus.size >= 6);
});
ok("écoute : uniquement des articles avec un MP3 de Patrick, durée indiquée", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T12:05:00Z") });   // vendredi 12 h
  assert.equal(r.envois[0].kind, "ecoute"); assert.ok(r.envois[0].payload.c.every((c) => narr[c.id] && c.m >= 1));
});
ok("thème : candidats de plusieurs rubriques", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T16:05:00Z") });   // vendredi 16 h
  assert.equal(r.envois[0].kind, "theme"); assert.ok(new Set(r.envois[0].payload.c.map((c) => c.k)).size >= 2);
});
ok("récapitulatif hebdomadaire : dimanche 18 h, ouvre la bonne semaine, une seule fois", () => {
  const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-13T18:05:00Z") });
  assert.equal(r.envois[0].kind, "hebdo"); assert.equal(r.envois[0].payload.url, "./#semaine-2026-12-07");
  assert.match(r.envois[0].payload.title, /7 au 13 décembre/);
  const r2 = planifier({ articles: arts, narr, prefs: SANS, etat: valider(r.etat, r.envois[0], T("2026-12-13T18:05:00Z")), now: T("2026-12-13T19:05:00Z"), kind: "hebdo" });
  assert.equal(r2.envois.length, 0);
});
ok("alerte : actualité majeure récente, hors créneau, une seule fois", () => {
  const a = { id: "x-alerte-20261211", title: "La Fed relève ses taux", brief: "Hausse de 25 points de base.", category: "monde", score: 92, pdate: "2026-12-11", published_date: "2026-12-11", added: "2026-12-11", kind: "actu", tags: [] };
  const r = planifier({ articles: [...arts, a], narr, prefs: { cat: { nouveau: { on: false } } }, etat: etatVide(), now: T("2026-12-11T10:20:00Z") });
  assert.equal(r.envois[0].kind, "alerte"); assert.equal(r.envois[0].payload.c[0].id, a.id);
  const r2 = planifier({ articles: [...arts, a], narr, prefs: SANS, etat: r.etat, now: T("2026-12-11T15:20:00Z") });
  assert.ok(!r2.envois.some((e) => e.kind === "alerte"));
});
ok("catégorie désactivée : jamais envoyée", () => {
  const r = planifier({ articles: arts, narr, prefs: { cat: { alerte: { on: false }, nouveau: { on: false } } }, etat: etatVide(), now: T("2026-12-11T13:10:00Z") });
  assert.ok(!r.envois.some((e) => e.kind === "nouveau"));
});
ok("créneau manqué rattrapé dans les 2 h, pas après", () => {
  const a = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T14:50:00Z") }); assert.equal(a.envois[0]?.kind, "nouveau");
  const b = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-11T16:50:00Z") }); assert.ok(!b.envois.some((e) => e.kind === "nouveau"));
});
ok("charge utile < 3,5 Ko pour tous les types", () => {
  for (const kind of ["nouveau", "ancien", "theme", "ecoute", "hebdo"]) {
    const r = planifier({ articles: arts, narr, prefs: SANS, etat: etatVide(), now: T("2026-12-13T18:05:00Z"), force: true, kind });
    if (r.envois[0]) assert.ok(Buffer.byteLength(JSON.stringify(r.envois[0].payload)) < 3500, kind);
  }
});
console.log(`${n} tests réussis`);
