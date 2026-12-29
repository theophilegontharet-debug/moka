# Hot — éditions de The Next Big Sh*t (NBS)

Espace séparé de Moka (entrée « 🔥 Hot » dans la barre du haut), alimenté **à la main** à partir des éditions NBS reçues par e-mail. Aucune collecte automatique (la collecte Gmail de Moka reste désactivée).

## Ajouter une édition (sans doublon)
1. Lire l'édition dans Gmail (libellé NBS).
2. Écrire `data/hot/nbs-AAAA-MM-JJ.json` **avec ses propres mots** (le dépôt est public : pas de copie des textes de NBS), en gardant chiffres, exemples et liens `[texte](https://…)`. Modèle : voir un fichier existant ou `tools/hot/outil.py` (S, P, B, E).
3. `python3 tools/hot/ajouter.py fichier.json` (refuse un id déjà présent ; `--remplacer` pour corriger), ou `python3 tools/hot/valider.py` après écriture directe.
4. `python3 tools/build_site.py`, `python3 tools/test-hot.py`, commit, push.

Types de sujets : `fait`, `donnee`, `etude`, `analyse`, `pari`, `hypothese` (les paris et hypothèses de NBS sont signalés comme tels). `suite` relie un sujet à une édition précédente.

## Non repris
Images et mise en forme, liens des encarts partenaires, boutons de vote du sondage. Ne jamais stocker l'adresse e-mail du lecteur ni les liens Gmail (`viewUrl`).
