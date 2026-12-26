"""Affiche le contenu utile d'articles pour rédiger leurs questions : python3 tools/quiz/dump.py <début> <fin>  (ordre : plus récents d'abord)"""
import json, sys, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
a = json.loads((root / "site/data/articles.json").read_text()); a = a if isinstance(a, list) else a["articles"]
a.sort(key=lambda x: (x.get("published_date") or "", x["id"]), reverse=True)
i, j = int(sys.argv[1]), int(sys.argv[2]); lim = int(sys.argv[3]) if len(sys.argv) > 3 else 2200
for k, x in enumerate(a[i:j], i):
    body = " ".join((s.get("p") or "") for s in x.get("body") or [])
    fig = " | ".join(f"{f['v']} {f['l']} {f.get('n','')}" for f in x.get("figures") or [])
    ex = " / ".join(f"{e['q']} → {e['a']}" for e in x.get("explain") or [])
    print(f"### {k} {x['id']} [{x['category']}] {x.get('published_date')}\nT: {x['title']}\nD: {x['dek']}\nB: {x.get('brief','')}\nC: {body[:lim]}\nF: {fig}\nX: {ex[:700]}\nW: {x.get('why','')[:300]}\n")
