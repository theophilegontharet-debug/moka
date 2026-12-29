"""Construit la version web indépendante de Moka dans site/ (déployée sur Vercel).

    python3 tools/build_site.py

Entrées :
  app/index.html                          l'application (la même que sur Claude Artifacts)
  data/articles.json + data/formats.json  les 16 articles d'origine et leurs formats
  data/patch-originaux-2026-11-07.json    suivis et sources ajoutés par les relèves
  data/auto-2026-11-07.json               les 16 articles de la relève du 7 novembre
  data/photos.json + photos/*.jpg         les photos et leurs crédits
  app/brand/symbol.svg                    le symbole (icônes générées à part : tools/make_icons.py)

Sortie : site/ (statique : index.html, data/articles.json, photos/, icons/, manifest, service worker).
Aucun lien Gmail ni adresse email n'est copié dans site/.
"""
import json, pathlib, re, shutil, hashlib

root = pathlib.Path(__file__).resolve().parent.parent
site = root / "site"
D = root / "data"

# ---------- Articles ----------
arts = json.loads((D / "articles.json").read_text())
formats = json.loads((D / "formats.json").read_text())
patch = json.loads((D / "patch-originaux-2026-11-07.json").read_text())
for a in arts:
    a["formats"] = formats.get(a["id"])
    if a["id"] in patch["timeline"]:
        a["timeline"] = patch["timeline"][a["id"]]
    a["sources"] = a["sources"] + patch["add_sources"].get(a["id"], [])
# relèves automatiques : un fichier par jour, data/auto-AAAA-MM-JJ.json (les précédents ne sont jamais réécrits)
for f in sorted(D.glob("auto-*.json")):
    arts += json.loads(f.read_text())

photos = json.loads((D / "photos.json").read_text())
by_id = {a["id"]: a for a in arts}
for aid, im in photos.items():
    by_id[aid]["image"] = {k: v for k, v in im.items() if k != "asset"}

def clean_sources(srcs):
    out, seen = [], set()
    for s in srcs:
        s = {k: v for k, v in s.items() if k != "gmail"}
        key = (s.get("name"), s.get("date"), s.get("web"))
        # une source sans lien public est fusionnée avec la même source qui en a un
        if not s.get("web") and any(o.get("name") == s.get("name") and o.get("date") == s.get("date") for o in out):
            continue
        if key in seen: continue
        seen.add(key); out.append(s)
    return out
for a in arts:
    a["sources"] = clean_sources(a.get("sources", []))
    a.setdefault("image", None)

blob = json.dumps(arts, ensure_ascii=False, separators=(",", ":"))
assert "mail.google.com" not in blob and "@gmail" not in blob, "lien Gmail ou email dans les données"
import re as _re, unicodedata as _ud
from datetime import datetime as _dt, timezone as _tz
try:
    from zoneinfo import ZoneInfo as _ZI
    _ABJ = _ZI("Africa/Abidjan")
except Exception:
    _ABJ = _tz.utc          # Abidjan = UTC+0, sans heure d'été
ids = [a["id"] for a in arts]
assert len(ids) == len(set(ids)), "identifiants en double"
norm = lambda t: _re.sub(r"[^a-z0-9]+", " ", _ud.normalize("NFD", t.lower()).encode("ascii", "ignore").decode()).strip()
tt = [norm(a["title"]) for a in arts]
assert len(tt) == len(set(tt)), "titres en double"
assert len(arts) >= 32, len(arts)
# jour d'ajout dans Moka (fuseau Africa/Abidjan). Date seule : prise telle quelle.
for a in arts:
    c = a.get("collected_at") or ""
    if len(c) <= 10:
        a["added"] = c
    else:
        d = _dt.fromisoformat(c.replace("Z", "+00:00"))
        if d.tzinfo is None: d = d.replace(tzinfo=_tz.utc)
        a["added"] = d.astimezone(_ABJ).date().isoformat()
    assert a["added"], a["id"]
# date de classement : publication de la source ; synthèse Moka multi-sources => date de rédaction
synth = set(json.loads((D / "dates.json").read_text())["syntheses"])
assert synth <= set(ids), synth - set(ids)
def _day(v):
    if not v: return None
    if len(v) <= 10: return v
    d = _dt.fromisoformat(v.replace("Z", "+00:00"))
    if d.tzinfo is None: d = d.replace(tzinfo=_tz.utc)
    return d.astimezone(_ABJ).date().isoformat()
for a in arts:
    if a["id"] in synth:
        a["synth"] = True; a["pdate"] = a["added"]
    else:
        a["pdate"] = _day(a.get("published_date"))   # None => « Date non confirmée »
blob = json.dumps(arts, ensure_ascii=False, separators=(",", ":"))
assert sum(1 for a in arts if a.get("image")) == len(photos)

# ---------- Fichiers ----------
# on reconstruit tout sauf site/audio (fichiers audio générés une seule fois, à conserver)
if site.exists():
    for x in site.iterdir():
        if x.name == "audio": continue
        shutil.rmtree(x) if x.is_dir() else x.unlink()
(site / "data").mkdir(parents=True)
(site / "data/articles.json").write_text(blob)

# ---------- Banque de questions du quiz (data/quiz/*.json) ----------
import subprocess, sys as _sys
_v = subprocess.run([_sys.executable, str(root / "tools/quiz/valider.py")], capture_output=True, text=True)
if _v.returncode: print(_v.stdout + _v.stderr); raise SystemExit("banque de questions invalide : corriger data/quiz/*.json")
_ids = {a["id"] for a in arts}; quiz = {}
for f in sorted((D / "quiz").glob("*.json")):
    for aid, qs in json.loads(f.read_text()).items():
        for q in qs: quiz.setdefault(aid, []).append({"i": hashlib.sha1((aid + q["q"]).encode()).hexdigest()[:8], "q": q["q"], "o": q["o"], "e": q["e"], "d": q["d"]})
assert set(quiz) <= _ids, "question rattachée à un article inconnu"
_sans = sorted(_ids - set(quiz))
if _sans: print(f"ATTENTION : {len(_sans)} article(s) sans question de quiz :", ", ".join(x[:40] for x in _sans[:8]))
(site / "data/quiz.json").write_text(json.dumps(quiz, ensure_ascii=False, separators=(",", ":")))
print("quiz :", sum(len(v) for v in quiz.values()), "questions sur", len(quiz), "articles")

# ---------- Hot : éditions NBS (data/hot/*.json) -> site/data/hot/index.json + un fichier par mois ----------
_v = subprocess.run([_sys.executable, str(root / "tools/hot/valider.py")], capture_output=True, text=True)
if _v.returncode: print(_v.stdout + _v.stderr); raise SystemExit("éditions Hot invalides : corriger data/hot/*.json")
_eds = sorted((json.loads(f.read_text()) for f in (D / "hot").glob("nbs-*.json")), key=lambda e: e["date"], reverse=True)
_hot = site / "data/hot"; _hot.mkdir(parents=True, exist_ok=True)
for f in _hot.glob("*.json"): f.unlink()
_mois = {}
for e in _eds: _mois.setdefault(e["date"][:7], []).append(e)
for m, es in _mois.items(): (_hot / f"{m}.json").write_text(json.dumps({e["id"]: e for e in es}, ensure_ascii=False, separators=(",", ":")))
(_hot / "index.json").write_text(json.dumps({"editions": [{"id": e["id"], "date": e["date"], "objet": e["objet"], "emoji": e.get("emoji", ""), "special": e.get("special"),
    "sujets": [s["titre"] for s in e["sujets"]], "breves": len(e.get("breves", [])), "pepites": len(e.get("pepites", []))} for e in _eds],
    "mois": [{"m": m, "n": len(es)} for m, es in _mois.items()]}, ensure_ascii=False, separators=(",", ":")))
print("hot :", len(_eds), "éditions,", len(_mois), "mois")
shutil.copytree(root / "photos", site / "photos")
shutil.copytree(root / "icons", site / "icons")
version = hashlib.sha1((blob + "".join(f.read_text() for f in sorted((root / "data/quiz").glob("*.json"))) + "".join(f.read_text() for f in sorted((root / "data/hot").glob("*.json"))) + (root / "app/index.html").read_text() + (root / "app/sw.js").read_text() + (root / "app/sync.js").read_text()).encode()).hexdigest()[:10]

adapter = """<script>
/* Moka autonome : remplace window.claude (Claude Artifacts) par une lecture de fichiers statiques. */
window.MOKA_STANDALONE = true; window.MOKA_V = "__V__";
window.claude = { use: async (name) => {
  if (name !== "db") return null;            // pas d'utilisateur, de Gmail, de rédaction ni d'upload
  const load = fetch("data/articles.json?v=__V__").then(r => { if (!r.ok) throw {code: "http_" + r.status}; return r.json(); });
  const none = { exists: false, data: () => undefined };
  return {
    collection: () => ({ onSnapshot: (ok, ko) => { load.then(list => ok({ docs: list.map(a => ({ id: a.id, exists: true, data: () => a })), metadata: { fromCache: false } })).catch(e => ko && ko(e)); return () => {}; } }),
    doc: () => ({ onSnapshot: (ok) => { setTimeout(() => ok(none), 0); return () => {}; }, get: async () => none, set: async () => {}, update: async () => {} })
  };
}};
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
</script>""".replace("__V__", version)

head = """<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/favicon.svg" type="image/svg+xml">
<link rel="icon" href="icons/icon-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Moka">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="theme-color" content="#FDF9F4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1A120D" media="(prefers-color-scheme: dark)">
<meta name="description" content="Moka, votre brief quotidien : startups africaines, private equity, énergie et tech.">
<link rel="preload" href="data/articles.json?v=__V__" as="fetch" crossorigin>""".replace("__V__", version)

html = (root / "app/index.html").read_text()
html = html.replace('<meta name="theme-color" content="#FDF9F4">\n', "", 1)
html = html.replace("<title>Moka</title>", "<title>Moka</title>\n" + head, 1)
marker = "<script>\n/* ============ Moka"
assert marker in html
html = html.replace(marker, adapter + "\n" + marker, 1)
(site / "index.html").write_text(html)

(site / "manifest.webmanifest").write_text(json.dumps({
    "name": "Moka", "short_name": "Moka", "lang": "fr",
    "description": "Votre brief quotidien : startups africaines, private equity, énergie et tech.",
    "start_url": "./", "scope": "./", "display": "standalone",
    "background_color": "#FDF9F4", "theme_color": "#FDF9F4",
    "icons": [
        {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png"},
        {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
        {"src": "icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]
}, ensure_ascii=False, indent=1))

# Service worker : page et données d'abord depuis le réseau (pour voir les mises à jour),
# photos et icônes depuis le cache (rapides, elles ne changent pas).
(site / "sw.js").write_text((root / "app/sw.js").read_text().replace("__V__", version))

# Synchronisation entre appareils : script client + fonctions serverless Vercel (site/api/*.js, voir docs/SYNCHRO.md)
(site / "sync.js").write_text((root / "app/sync.js").read_text())
shutil.copytree(root / "app/api", site / "api")

# Réglages publics des rappels de lecture (clé publique VAPID + horaires) : aucun secret.
_r = json.loads((D / "rappels.json").read_text())
(site / "rappels-config.json").write_text(json.dumps({k: _r[k] for k in ("cle_publique", "fuseau", "debut", "fin", "pas_heures")}, ensure_ascii=False))


(site / "vercel.json").write_text(json.dumps({
    "headers": [
        {"source": "/photos/(.*)", "headers": [{"key": "Cache-Control", "value": "public, max-age=31536000, immutable"}]},
        {"source": "/icons/(.*)", "headers": [{"key": "Cache-Control", "value": "public, max-age=604800"}]},
        {"source": "/sw.js", "headers": [{"key": "Cache-Control", "value": "no-cache"}]},
        {"source": "/audio/(.*).mp3", "headers": [{"key": "Cache-Control", "value": "public, max-age=31536000, immutable"}]},
        {"source": "/audio/(index|voix|narrations).json", "headers": [{"key": "Cache-Control", "value": "no-cache"}]},
        {"source": "/(.*)", "headers": [{"key": "X-Content-Type-Options", "value": "nosniff"}, {"key": "Referrer-Policy", "value": "strict-origin-when-cross-origin"}]}]
    ,
    # Déclencheur horaire des notifications (Vercel Schedules, gratuit sur Hobby : au plus toutes les 15 min). Voir docs/SYNCHRO.md.
    "schedules": {"notifications": {"schedule": "17 * * * *", "path": "/api/tick", "requestMethod": "GET"}}
}, indent=1))

print(f"site/ prêt : {len(arts)} articles, {len(photos)} photos, version {version}")
