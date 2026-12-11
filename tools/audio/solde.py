"""Synchronisation du solde ElevenLabs (gratuite, lecture seule). Écrit audio/solde.json, hors du site public.

Lancée chaque mois par .github/workflows/audio-solde.yml (juste après le renouvellement du quota), et à la demande.
Ne génère aucun audio et ne dépense aucun crédit.
"""
import json, pathlib, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from engines import EngineError, el_subscription

root = pathlib.Path(__file__).resolve().parents[2]
now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
try:
    s = el_subscription()
    out = {**s, "reste": (s["limit"] or 0) - (s["used"] or 0), "releve_le": now,
           "renouvellement_le": time.strftime("%Y-%m-%d", time.gmtime(s["reset"])) if s.get("reset") else None}
    print(f"Solde synchronisé : formule {s['tier']}, renouvellement le {out['renouvellement_le']}.")
except EngineError as e:
    out = {"erreur": str(e)[:200], "releve_le": now}; print("Solde illisible :", str(e)[:200])
(root / "audio/solde.json").write_text(json.dumps(out, indent=1))
ph = root / "audio/phase.json"
if ph.exists() and "erreur" not in out:
    p = json.loads(ph.read_text()); p["cycle"] = {"utilises": out["used"], "limite": out["limit"], "renouvellement_unix": out["reset"]}
    ph.write_text(json.dumps(p, ensure_ascii=False, indent=1))
