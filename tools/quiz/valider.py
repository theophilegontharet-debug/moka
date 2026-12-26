"""Valide la banque de questions (data/quiz/*.json). Code de sortie 1 si une règle éditoriale est violée.
python3 tools/quiz/valider.py [--couverture]   (--couverture : liste les articles sans question)"""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parents[2]
ids = {x["id"] for x in (lambda a: a if isinstance(a, list) else a["articles"])(json.loads((root / "site/data/articles.json").read_text()))} \
    if (root / "site/data/articles.json").exists() else set()
INTERDIT = [r"dans l.article", r"intitul", r"associ[ée]e? [àa]", r"selon l.article", r"moka (classe|range)", r"quelle rubrique", r"quelle semaine", r"quelle date", r"titre exact", r"quel titre"]
err = []; n = 0; vus = {}
for f in sorted((root / "data/quiz").glob("*.json")):
    for aid, qs in json.loads(f.read_text()).items():
        if ids and aid not in ids: err.append(f"{f.name}: article inconnu {aid}")
        vus[aid] = vus.get(aid, 0) + len(qs)
        for k, q in enumerate(qs):
            n += 1; w = f"{f.name}:{aid[:40]}#{k+1}"; o = q["o"]
            if len(o) != 4 or len({x.strip().lower() for x in o}) != 4: err.append(f"{w}: 4 réponses distinctes exigées")
            if not q.get("e") or len(q["e"]) < 25: err.append(f"{w}: explication trop courte")
            if q.get("d") not in (1, 2, 3): err.append(f"{w}: difficulté 1-3")
            if not q["q"].strip().endswith("?"): err.append(f"{w}: la question doit finir par ?")
            ql = q["q"].lower()
            for p in INTERDIT:
                if re.search(p, ql): err.append(f"{w}: formulation interdite /{p}/")
            b = o[0].strip().lower()
            if len(b) >= 4 and b in ql: err.append(f"{w}: la question contient la bonne réponse")
            if q["q"].count("«") > 1: err.append(f"{w}: pas de citation de titre")
for a, c in vus.items():
    if c > 6: err.append(f"{a[:40]}: plus de 6 questions")
print(f"{n} questions, {len(vus)} articles")
if "--couverture" in sys.argv:
    sans = sorted(ids - set(vus)); print(f"{len(sans)} articles sans question"); [print("  ", s) for s in sans]
for e in err: print("ERREUR", e)
sys.exit(1 if err else 0)
