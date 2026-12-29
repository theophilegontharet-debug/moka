"""Valide les sujets Hot (data/hot/*.json). Sortie 1 si une règle est violée.
python3 tools/hot/valider.py            # tous
python3 tools/hot/valider.py fichier    # un fichier (avant ajout)"""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parents[2]
TYPES = {"fait", "donnee", "pari", "analyse", "hypothese", "etude"}
CATS = {"societe", "politique", "afrique", "finance", "travail", "business", "tech"}
LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")

def liens_ok(txt, ou, err):
    for _, u in LINK.findall(txt):
        if not u.startswith("https://"): err.append(f"{ou} : lien non https « {u[:60]} »")
    if re.search(r"\]\((?!https://)", txt): err.append(f"{ou} : lien mal formé")
    if re.search(r"\[[^\]]+\](?!\()", txt): err.append(f"{ou} : crochets sans lien")

def valider(s, err):
    i = s.get("id", "?")
    if not re.fullmatch(r"\d{4}-\d\d-\d\d-[a-z0-9-]+", i) or not i.startswith(s.get("date", "?") + "-"): err.append(f"{i} : id/date incohérents")
    for k in ("objet", "titre", "pourquoi", "url"):
        if not s.get(k): err.append(f"{i} : {k} manquant")
    if s.get("type") not in TYPES: err.append(f"{i} : type {s.get('type')!r} inconnu")
    if not str(s.get("url", "")).startswith("https://www.the-nbs.fr/"): err.append(f"{i} : url NBS invalide")
    ps = s.get("paras") or []
    cs = s.get("cats")
    if not cs or not set(cs) <= CATS: err.append(f"{i} : catégories invalides {cs!r}")
    if not ps or not all(isinstance(p, str) and len(p) > 10 for p in ps): err.append(f"{i} : paragraphes manquants")
    if sum(len(p) for p in ps if not p.startswith("## ")) < 450: err.append(f"{i} : explication insuffisante (< 450 caractères)")
    for p in ps: liens_ok(p, i, err)
    liens_ok(s.get("pourquoi", ""), i, err)

def charger(chemins):
    err, ss = [], []
    for f in chemins:
        try: s = json.loads(pathlib.Path(f).read_text()); ss.append(s); valider(s, err)
        except Exception as x: err.append(f"{f} : {x}")
    ids = [s.get("id") for s in ss]
    for d in {x for x in ids if ids.count(x) > 1}: err.append(f"{d} : sujet en double")
    return ss, err

if __name__ == "__main__":
    ch = sys.argv[1:] or sorted(str(p) for p in (root / "data/hot").glob("2*.json"))
    ss, err = charger(ch)
    for x in err: print("✗", x)
    print(f"{len(ss)} sujet(s), {len(err)} erreur(s)"); sys.exit(1 if err else 0)
