"""Outil d'écriture des éditions Hot : E(...) construit, enregistre et valide une édition (data/hot/nbs-AAAA-MM-JJ.json).
Texte : réécrit par Moka ; liens au format [libellé](https://…) ; type : fait, donnee, etude, analyse, pari, hypothese."""
import json, pathlib, sys
root = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools/hot"))
from valider import charger
def S(n, titre, type, paras, suite=None): return {"n": str(n), "titre": titre, "type": type, "paras": paras, **({"suite": {"edition": suite[0], "sujet": str(suite[1])}} if suite else {})}
def P(apres, nom, texte=""): return {"apres": str(apres), "nom": nom, "texte": texte}
def B(e, t): return {"e": e, "t": t}
def E(date, objet, emoji, sujets, partenaires=(), breves=(), pepites=(), sondage=None, note="", special=None, non_recupere=("images et mise en forme", "liens des encarts partenaires", "boutons de vote du sondage")):
    ed = {"id": "nbs-" + date, "date": date, "objet": objet, "emoji": emoji, "special": special, "note": note, "sujets": list(sujets), "partenaires": list(partenaires),
          "breves": list(breves), "pepites": list(pepites), "sondage": sondage, "non_recupere": list(non_recupere)}
    f = root / "data/hot" / (ed["id"] + ".json"); tmp = pathlib.Path("/tmp") / (ed["id"] + ".json"); tmp.write_text(json.dumps(ed, ensure_ascii=False))
    f.write_text(json.dumps(ed, ensure_ascii=False, indent=1)); print("ok", ed["id"])
