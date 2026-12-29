"""Ajoute une édition Hot sans doublon.
python3 tools/hot/ajouter.py nouvelle-edition.json            # refuse si l'édition existe déjà
python3 tools/hot/ajouter.py nouvelle-edition.json --remplacer # corrige une édition existante
Le fichier est validé, puis copié dans data/hot/<id>.json ; relancer ensuite tools/build_site.py."""
import json, pathlib, shutil, subprocess, sys
root = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools/hot"))
from valider import charger
if len(sys.argv) < 2: raise SystemExit(__doc__)
src = pathlib.Path(sys.argv[1]); eds, err = charger([src])
if err: print("\n".join("✗ " + x for x in err)); raise SystemExit(1)
e = eds[0]; dst = root / "data/hot" / (e["id"] + ".json")
if dst.exists() and "--remplacer" not in sys.argv: raise SystemExit(f"Déjà présente : {e['id']} (ajouter --remplacer pour la corriger)")
dst.write_text(json.dumps(e, ensure_ascii=False, indent=1)); print("ajoutée :", e["id"], "-", e["objet"])
