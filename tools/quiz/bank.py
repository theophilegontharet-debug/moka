"""Aide à la rédaction de la banque de questions Moka.
Usage dans un script de lot :  from bank import lot ;  lot("q01", {"<préfixe d'id>": [ (question, [bonne, faux1, faux2, faux3], explication, difficulté 1-3), ... ]})
La BONNE réponse est toujours la première de la liste (le client mélange). Écrit data/quiz/<nom>.json (clé = id complet)."""
import json, pathlib, sys
root = pathlib.Path(__file__).resolve().parents[2]
def articles():
    a = json.loads((root / "site/data/articles.json").read_text()); return a if isinstance(a, list) else a["articles"]
def lot(nom, d):
    ids = [x["id"] for x in articles()]; out = {}
    for pre, qs in d.items():
        m = [i for i in ids if i.startswith(pre)]
        assert len(m) == 1, f"préfixe ambigu ou inconnu : {pre} ({len(m)})"
        out[m[0]] = [{"q": q, "o": o, "e": e, "d": df} for q, o, e, df in qs]
    p = root / "data/quiz" / f"{nom}.json"; p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(f"{p.name} : {len(out)} articles, {sum(len(v) for v in out.values())} questions")
