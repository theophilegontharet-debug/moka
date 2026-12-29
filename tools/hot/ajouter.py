"""Ajout manuel d'un sujet Hot, sans doublon : python3 tools/hot/ajouter.py fichier.json [--remplacer]"""
import json, pathlib, shutil, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from valider import charger, root
args = [a for a in sys.argv[1:] if not a.startswith("--")]
if len(args) != 1: raise SystemExit(__doc__)
ss, err = charger(args)
if err: raise SystemExit("\n".join("✗ " + e for e in err))
cible = root / "data/hot" / (ss[0]["id"] + ".json")
if cible.exists() and "--remplacer" not in sys.argv: raise SystemExit(f"✗ {ss[0]['id']} existe déjà (utiliser --remplacer pour le corriger)")
shutil.copyfile(args[0], cible); print("ajouté :", cible.name)
