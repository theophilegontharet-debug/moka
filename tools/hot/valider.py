"""Valide les éditions Hot (data/hot/*.json). Sortie 1 si une règle est violée.
python3 tools/hot/valider.py            # toutes les éditions
python3 tools/hot/valider.py fichier    # un fichier (avant ajout)"""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parents[2]
TYPES = {"fait", "donnee", "pari", "analyse", "hypothese", "etude"}
LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")

def liens_ok(txt, ou, err):
    for _, u in LINK.findall(txt):
        if not u.startswith("https://"): err.append(f"{ou} : lien non https « {u[:60]} »")
    if re.search(r"\]\((?!https://)", txt): err.append(f"{ou} : lien mal formé")

def valider(e, err):
    i = e.get("id", "?")
    if not re.fullmatch(r"nbs-\d{4}-\d\d-\d\d", i) or i != "nbs-" + e.get("date", ""): err.append(f"{i} : id/date incohérents")
    for k in ("objet", "sujets"):
        if not e.get(k): err.append(f"{i} : {k} manquant")
    ns = set()
    for s in e.get("sujets", []):
        ns.add(str(s.get("n")))
        if s.get("type") not in TYPES: err.append(f"{i} #{s.get('n')} : type {s.get('type')!r} inconnu")
        if not s.get("titre"): err.append(f"{i} #{s.get('n')} : titre manquant")
        if not s.get("paras") or not all(isinstance(p, str) and len(p) > 20 for p in s["paras"]): err.append(f"{i} #{s.get('n')} : paragraphes manquants ou trop courts")
        for p in s.get("paras", []): liens_ok(p, f"{i} #{s.get('n')}", err)
        if len(ns) != len(e["sujets"]) and False: pass
    if len(ns) != len(e.get("sujets", [])): err.append(f"{i} : numéros de sujets en double")
    for p in e.get("partenaires", []):
        if str(p.get("apres")) not in ns | {"0"}: err.append(f"{i} : partenaire placé après un sujet inexistant ({p.get('apres')})")
        if p.get("u") and not p["u"].startswith("https://"): err.append(f"{i} : lien partenaire non https")
    for k in ("breves", "pepites"):
        for x in e.get(k, []):
            if not x.get("t"): err.append(f"{i} : {k} vide")
            liens_ok(x.get("t", ""), f"{i} {k}", err)
    for s in e.get("sujets", []):
        su = s.get("suite")
        if su and not re.fullmatch(r"nbs-\d{4}-\d\d-\d\d", su.get("edition", "")): err.append(f"{i} #{s['n']} : suite invalide")

def charger(chemins):
    err, eds = [], []
    for f in chemins:
        try: e = json.loads(pathlib.Path(f).read_text()); eds.append(e); valider(e, err)
        except Exception as x: err.append(f"{f} : {x}")
    ids = [e.get("id") for e in eds]
    for d in {x for x in ids if ids.count(x) > 1}: err.append(f"{d} : édition en double")
    known = set(ids)
    for e in eds:
        for s in e.get("sujets", []):
            su = s.get("suite")
            if su and su["edition"] not in known and not (root / "data/hot" / (su["edition"] + ".json")).exists(): err.append(f"{e['id']} #{s['n']} : la suite pointe vers une édition absente ({su['edition']})")
    return eds, err

if __name__ == "__main__":
    ch = sys.argv[1:] or sorted(str(p) for p in (root / "data/hot").glob("nbs-*.json"))
    eds, err = charger(ch)
    for x in err: print("✗", x)
    print(f"{len(eds)} édition(s), {len(err)} erreur(s)"); sys.exit(1 if err else 0)
