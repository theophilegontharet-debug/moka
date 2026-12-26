"""Contrôle automatique : chaque nombre cité dans la bonne réponse ou l'explication doit figurer dans le texte de l'article.
python3 tools/quiz/verifier_chiffres.py   (sortie 1 si un nombre est introuvable)"""
import json, glob, re, pathlib, sys
root = pathlib.Path(__file__).resolve().parents[2]
arts = json.loads((root / "site/data/articles.json").read_text()); arts = arts if isinstance(arts, list) else arts["articles"]
txt = {}
for a in arts:
    t = " ".join([a["title"], a["dek"], a.get("brief", ""), a.get("why", ""), a.get("moka_context", "") or ""] + [(s.get("p") or "") for s in a.get("body") or []]
                 + [f"{f['v']} {f['l']} {f.get('n','')}" for f in a.get("figures") or []] + [f"{e['q']} {e['a']}" for e in a.get("explain") or []]
                 + [" ".join(map(str, (a.get("formats") or {}).get("express", {}).get("points", [])))])
    txt[a["id"]] = re.sub(r"[\u202f\u00a0 ]", "", t).replace(".", ",")
NUM = re.compile(r"\d+(?:[.,]\d+)?")
bad = 0
for f in sorted(glob.glob(str(root / "data/quiz/*.json"))):
    for aid, qs in json.load(open(f)).items():
        for q in qs:
            for champ in (q["o"][0], q["e"]):
                for m in NUM.findall(champ):
                    k = m.replace(".", ",")
                    if len(k.replace(",", "")) < 2: continue
                    if k not in txt[aid] and k.replace(",", "") not in txt[aid].replace(",", ""):
                        # tolère les nombres convertis (par ex. 2,6 Md$ ↔ 2,59…) : signalés pour relecture
                        print(f"? {pathlib.Path(f).name} {aid[:38]} : « {k} » absent — {q['q'][:70]}"); bad += 1
print("introuvables :", bad); sys.exit(1 if bad else 0)
