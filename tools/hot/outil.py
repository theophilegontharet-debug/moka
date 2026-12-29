"""Écriture d'une sélection Hot (sujets NBS retenus à la main).
Un sujet = un fichier data/hot/AAAA-MM-JJ-slug.json. Texte réécrit par Moka (dépôt public), liens [libellé](https://…)."""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parents[2]
NBS = "https://www.the-nbs.fr/p/"
ARCHIVE = "https://www.the-nbs.fr/archive"

def ecrire(date, slug, objet, emoji, titre, type, pourquoi, paras, slug_nbs=None, cats=()):
    s = {"id": f"{date}-{slug}", "date": date, "objet": objet, "emoji": emoji, "titre": titre, "type": type, "pourquoi": pourquoi,
         "cats": list(cats), "paras": paras, "url": (NBS + slug_nbs) if slug_nbs else ARCHIVE}
    (root / "data/hot" / (s["id"] + ".json")).write_text(json.dumps(s, ensure_ascii=False, indent=1))
    print("ok", s["id"])
