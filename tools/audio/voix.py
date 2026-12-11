"""Catalogue de Moka Audio (gratuit : aucune génération) : Patrick est l'unique voix de Moka.

Relève dans le compte ElevenLabs la voix Patrick (identifiant dans audio/budget.json) et écrit site/audio/voix.json.
Les autres voix du compte sont ignorées. Relève aussi le solde (audio/solde.json).
"""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from engines import EngineError, el_my_voices, el_find_shared, el_models, el_subscription

root = pathlib.Path(__file__).resolve().parents[2]
OUT = root / "site/audio/voix.json"
PREFERE = "Patrick"          # narrateur initial souhaité

cat = []   # aucune voix Google : seules les voix ElevenLabs du compte sont proposées
models = {}
try:
    models = {m["model_id"]: m for m in el_models()}
except EngineError as e:
    print("modèles :", e)
try:
    voices = el_my_voices()
except EngineError as e:
    sys.exit(f"Lecture des voix impossible : {e}")

PATRICK = json.loads((root / "audio/budget.json").read_text())["voix"].split(":", 1)[1]   # voix unique de Moka
for v in voices:
    if v["voice_id"] != PATRICK:
        continue
    lab = {k.lower(): str(val).lower() for k, val in (v.get("labels") or {}).items()}
    gender = lab.get("gender") or ("female" if "female" in json.dumps(lab) else "male" if "male" in json.dumps(lab) else None)
    rate = (v.get("sharing") or {}).get("rate")
    if rate is None:
        try:
            short = v["name"].split(" - ")[0].split(" – ")[0].strip()
            sv = el_find_shared(v["voice_id"], short)
            if sv: rate = sv.get("rate")
        except EngineError:
            pass
    hq = v.get("high_quality_base_model_ids") or []
    cat.append({"id": f"el:{v['voice_id']}", "engine": "elevenlabs", "voice_id": v["voice_id"], "name": v["name"],
                "label": f"{v['name'].split(' - ')[0].split(' – ')[0].strip()} · ElevenLabs", "gender": gender,
                "category": v.get("category"), "rate": rate, "optimise_pour": hq,
                "v4": ("eleven_v4" in hq) if hq else None})

default = next((c["id"] for c in cat if c["engine"] == "elevenlabs" and c["name"].lower().startswith(PREFERE.lower())), None)
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps({"defaut": default, "voix": cat,
                           "modeles": {k: (models.get(k, {}).get("model_rates") or {}).get("character_cost_multiplier")
                                       for k in ("eleven_v4", "eleven_multilingual_v2")}}, ensure_ascii=False, indent=1))
print(f"{len(cat)} voix ElevenLabs du compte. Narrateur par défaut : {default}")
for c in cat:
    print(f"  {c['id']:32} {c['label']:40} genre={c['gender']} tarif={c['rate']} v4={c.get('v4')}")

# Relevé du solde (gratuit, lecture seule). Écrit audio/solde.json, hors du site public ; sans permission de lecture, on le note.
import time as _t
try:
    _s = el_subscription()
    (root / "audio/solde.json").write_text(json.dumps({**_s, "reste": (_s["limit"] or 0) - (_s["used"] or 0),
        "releve_le": _t.strftime("%Y-%m-%dT%H:%M:%SZ", _t.gmtime())}, indent=1))
    print("Solde relevé : audio/solde.json")
except EngineError as e:
    (root / "audio/solde.json").write_text(json.dumps({"erreur": str(e)[:200], "releve_le": _t.strftime("%Y-%m-%dT%H:%M:%SZ", _t.gmtime())}, indent=1))
    print("Solde illisible :", str(e)[:200])
