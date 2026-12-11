"""Génération des narrations Moka avec la voix Patrick, unique voix de Moka (GitHub Actions uniquement).

Commande : audio/commande.json
  {"mode": "estimer"|"generer", "demande": n, "modele": "eleven_v4", "articles": [...plus récents d'abord...],
   "formats": [...], "scripts": [...]}
  - estimer : gratuit, aucun appel de synthèse ; affiche le coût prévisionnel et ce qui tient dans le budget.
  - generer : payant ; une même « demande » n'est jamais exécutée deux fois.

Budget (audio/budget.json) : solde RÉEL du compte lu avant chaque requête, moins une réserve conservée pour les
publications à venir jusqu'au prochain renouvellement. Dans l'ordre de la commande, un fichier qui ne tient pas dans
le budget n'est pas généré (pas d'audio plutôt qu'une autre voix). Un MP3 déjà produit pour le même texte, la même voix
et le même modèle est réutilisé : rien n'est régénéré ni payé. Le solde exact n'est jamais affiché (journaux publics).
"""
import hashlib, json, os, pathlib, re, shutil, subprocess, sys, tempfile
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from engines import APOS, EngineError, el_models, el_subscription, el_tts

root = pathlib.Path(__file__).resolve().parents[2]
CMD = json.loads((root / "audio/commande.json").read_text())
MODE = os.environ.get("MODE") or CMD["mode"]
PHASE_F = root / "audio/phase.json"
NARR_F = root / "site/audio/narrations.json"
CAT = json.loads((root / "site/audio/voix.json").read_text())
BUDGET = json.loads((root / "audio/budget.json").read_text())
MARGE = BUDGET.get("marge", 500)
RESERVE = BUDGET["reserve"]
VOIX_ID = BUDGET["voix"]

PAUSE_F = root / "audio/pause.json"
PAUSE = json.loads(PAUSE_F.read_text()) if PAUSE_F.exists() else {}
if MODE == "generer" and PAUSE.get("patrick"):
    sys.exit("Patrick est en pause (audio/pause.json) : aucune génération lancée, aucun crédit dépensé. "
             "Pour reprendre : mettre \"patrick\" à false dans audio/pause.json, avec l'accord explicite du propriétaire.")

phase = json.loads(PHASE_F.read_text()) if PHASE_F.exists() else {"demandes": [], "fichiers": []}
narr = json.loads(NARR_F.read_text()) if NARR_F.exists() else {}
# solde réel du compte (lecture seule, gratuit) ; le budget exclut la réserve
try:
    SUB = el_subscription()
except EngineError as e:
    sys.exit(f"Lecture du solde impossible : {e}")
phase["cycle"] = {"utilises": SUB["used"], "limite": SUB["limit"], "renouvellement_unix": SUB["reset"]}
def dispo():
    b = el_subscription(); return (b["limit"] or 0) - (b["used"] or 0)
BUD0 = (SUB["limit"] or 0) - (SUB["used"] or 0) - RESERVE

voix = next((v for v in CAT["voix"] if v["id"] == VOIX_ID), None)
if not voix:
    sys.exit(f"Voix inconnue du catalogue : {VOIX_ID} (relancer le mode voix)")
if CMD.get("voix") not in (None, VOIX_ID):
    sys.exit("Patrick est l'unique voix de Moka : commande refusée.")
eng = "elevenlabs"
modele = CMD.get("modele", "eleven_v4")
if voix.get("v4") is False and modele == "eleven_v4":
    print("Voix non optimisée pour Eleven v4 : bascule sur Multilingual v2"); modele = "eleven_multilingual_v2"

# ---------- texte : règles communes + ajustements par moteur ----------
TAG = re.compile(r"\[[a-zA-Zéèàù' -]{2,30}\]")

def adapter(t):
    t = APOS(t.strip())
    t = re.sub(r"\[pause short\]\s*", "", t)            # pauses → ponctuation
    t = re.sub(r"\s*\[pause(?: long)?\]\s*", "… ", t)
    if modele != "eleven_v4":                              # balises d'expression : Eleven v4 seulement
        t = TAG.sub("", t)
    return re.sub(r"[ \t]+", " ", t).strip()

def source(art, fmt):
    dirs = CMD.get("scripts", "audio/scripts")
    for base in ([dirs] if isinstance(dirs, str) else dirs):     # premier dossier qui a le script
        d = root / base / art
        for name in (f"{fmt}.{eng}.txt", f"{fmt}.txt"):
            if (d / name).exists(): return d / name
    return None

def chunks(text, limit):
    out, cur = [], ""
    for par in text.split("\n\n"):
        if cur and len(cur) + len(par) + 2 > limit: out.append(cur); cur = par
        else: cur = f"{cur}\n\n{par}" if cur else par
    return out + ([cur] if cur else [])

def joindre(parts):
    """Assemble les MP3 de plusieurs requêtes en un seul fichier propre (en-têtes d'origine retirés)."""
    if len(parts) == 1 or not shutil.which("ffmpeg"): return b"".join(parts)
    with tempfile.TemporaryDirectory() as d:
        names = []
        for i, b in enumerate(parts):
            n = f"{d}/p{i}.mp3"; open(n, "wb").write(b); names.append(n)
        open(f"{d}/l.txt", "w").write("".join(f"file '{n}'\n" for n in names))
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", f"{d}/l.txt", "-c", "copy", f"{d}/o.mp3"], check=True)
        return open(f"{d}/o.mp3", "rb").read()

mult = (CAT.get("modeles") or {}).get(modele) if eng == "elevenlabs" else 0
if eng == "elevenlabs" and mult is None:
    try: mult = next(((m.get("model_rates") or {}).get("character_cost_multiplier") for m in el_models() if m["model_id"] == modele), None)
    except EngineError as e: print("modèles :", e)
tarif = voix.get("rate") if eng == "elevenlabs" else 0

# coût réellement observé par caractère (registre) ; pire cas = multiplicateur × tarif annoncés
obs = [f["credits"] / f["chars"] for f in phase["fichiers"] if f.get("chars") and f.get("voix") == voix["id"] and f.get("modele") == modele]
pire = (mult or 0) * (tarif or 0)
ratio = min(pire, max(obs) * 1.02) if (obs and pire) else pire

def decoupe(text, reste):
    """Requêtes successives : jusqu'à CHUNK caractères, mais chacune doit tenir dans le reste du plafond
    même au tarif annoncé (pire cas). Renvoie la liste des requêtes, ou None si le fichier ne tient pas
    en supposant le coût observé."""
    pars, out = text.split("\n\n"), []
    while pars:
        cur = ""
        while pars and len(cur) + len(pars[0]) + 2 <= CHUNK and (len(cur) + len(pars[0]) + 2) * pire <= reste:
            cur = f"{cur}\n\n{pars.pop(0)}" if cur else pars.pop(0)
        if not cur: return None
        out.append(cur); reste -= len(cur) * ratio
    return out
CHUNK = 2500

plan = []
for fmt in CMD["formats"]:            # ordre : formats d'abord (Approfondir, Comprendre, Express)
    for art in CMD["articles"]:
        p = source(art, fmt)
        if not p: print(f"  {art}/{fmt} : pas de script, ignoré"); continue
        text = adapter(p.read_text())
        h = hashlib.sha256(f"{voix['id']}|{modele}\n{text}".encode()).hexdigest()[:10]
        prev = narr.get(art, {}).get(voix["id"], {}).get(fmt)
        reuse = bool(prev and prev.get("hash") == h and (root / "site/audio" / art / prev["file"]).exists())
        est = 0 if reuse else (round(len(text) * ratio) if ratio else None)
        plan.append({"art": art, "fmt": fmt, "src": str(p.relative_to(root)), "text": text, "hash": h, "reuse": reuse, "est": est})

total = sum(x["est"] or 0 for x in plan)
print(f"Voix {voix['label']} ({voix['id']}) · modèle {modele} · multiplicateur {mult} · tarif voix ×{tarif}")
budget = BUD0; tient = []
for x in plan:
    if x["reuse"]: etat = "déjà généré, réutilisé"
    elif x["est"] is not None and x["est"] <= budget: etat = f"≈ {x['est']} crédits"; budget -= x["est"]; tient.append(x)
    else: etat = f"≈ {x['est']} crédits : HORS BUDGET (réserve de {RESERVE} préservée), pas d'audio pour l'instant"
    print(f"  {x['art']}/{x['fmt']:11} {len(x['text']):5} caractères  {etat}  [{x['src']}]")
print(f"Prévisionnel retenu : {sum(x['est'] for x in tient)} crédits · budget disponible hors réserve : {max(BUD0,0)} · réserve : {RESERVE}")

if any(x["est"] is None for x in plan):
    sys.exit("Coût prévisionnel inconnu (tarif ou multiplicateur absent) : arrêt.")

if MODE != "generer":
    print("Mode estimer : aucune synthèse lancée."); sys.exit(0)

dem = CMD.get("demande")
if dem in phase["demandes"]:
    sys.exit(f"La demande {dem} a déjà été exécutée : rien n'est relancé.")
phase["demandes"].append(dem)

def save():
    PHASE_F.write_text(json.dumps(phase, ensure_ascii=False, indent=1))
    NARR_F.write_text(json.dumps(narr, ensure_ascii=False, indent=1, sort_keys=True))

restants = []
SET = {"stability": 0.5, "similarity_boost": 0.75, "style": 0.15, "use_speaker_boost": True, "speed": 1.0}
SET.update(CMD.get("reglages") or {})
try:
    for x in plan:
        if x["reuse"]: continue
        # le budget est recalculé sur le solde réel avant chaque fichier : la réserve n'est jamais entamée
        reste = dispo() - RESERVE
        cs = decoupe(x["text"], reste)
        if cs is None or sum(len(c) for c in cs) * ratio > reste:
            print(f"  — {x['art']}/{x['fmt']} : hors budget (réserve de {RESERVE} préservée), non généré"); restants.append(x); continue
        parts, cost = [], 0
        for c in cs:
            if dispo() - RESERVE < len(c) * ratio + MARGE: raise EngineError("réserve atteinte")
            b = el_subscription()
            mp3, annonce = el_tts(c, voix["voice_id"], modele, SET, "fr")
            a = el_subscription(); delta = (a["used"] or 0) - (b["used"] or 0)
            reel = annonce if annonce is not None else (delta if delta > 0 else None)
            if reel is None: raise EngineError("coût réel inconnu : arrêt par prudence")
            cost += reel; parts.append(mp3)
            if reel > len(c) * ratio * 1.1 + 5: raise EngineError(f"coût réel anormal ({reel})")
        mp3 = joindre(parts); name = f"{x['fmt']}-{x['hash']}.mp3"
        (root / "site/audio" / x["art"]).mkdir(parents=True, exist_ok=True)
        (root / "site/audio" / x["art"] / name).write_bytes(mp3)
        narr.setdefault(x["art"], {}).setdefault(voix["id"], {})[x["fmt"]] = {
            "file": name, "hash": x["hash"], "voice": "Patrick", "engine": eng, "model": modele,
            "chars": len(x["text"]), "bytes": len(mp3), "seconds": round(len(mp3) * 8 / 128000), "credits": cost}
        phase["fichiers"].append({"demande": dem, "voix": voix["id"], "modele": modele, "fichier": f"{x['art']}/{name}", "chars": len(x["text"]), "credits": cost})
        save()
        print(f"  ✓ {x['art']}/{name} · {cost} crédits")
except EngineError as e:
    save(); print(f"Arrêt : {e}")
    for x in plan:
        if not x["reuse"] and not (root / "site/audio" / x["art"] / f"{x['fmt']}-{x['hash']}.mp3").exists(): print(f"  reste à faire : {x['art']}/{x['fmt']}")
    sys.exit(1)
fin = el_subscription(); phase["cycle"]["utilises"] = fin["used"]
(root / "audio/solde.json").write_text(json.dumps({**fin, "reste": (fin["limit"] or 0) - (fin["used"] or 0),
    "releve_le": __import__("time").strftime("%Y-%m-%dT%H:%M:%SZ", __import__("time").gmtime())}, indent=1))
save()
print("Terminé : réserve préservée.")
for x in restants: print(f"  reste à faire : {x['art']}/{x['fmt']}")
