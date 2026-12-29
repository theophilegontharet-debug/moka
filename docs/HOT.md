# Hot : sélection manuelle de sujets « The Next Big Sh*t »

Hot est un espace séparé de Moka. Il ne copie pas les éditions : il garde les **sujets** qui apportent une idée forte
(nouveau business, changement de comportement, usage concret de l'IA, stratégie surprenante, tendance qui change
la façon de travailler). Aucun quota par édition : zéro ou plusieurs sujets. On écarte les actualités importantes
mais sans idée nouvelle, les annonces à date proche et les doublons avec les articles de Moka.

L'ajout reste **manuel** (la collecte Gmail automatique de Moka reste désactivée). Le dépôt est public :
chaque sujet est **réécrit avec nos mots** (chiffres, exemples, liens conservés), jamais copié tel quel,
et on n'y met ni adresse e-mail ni lien Gmail.

## Ajouter un sujet
1. Lire l'édition dans Gmail (expéditeur `luc@the-nbs.fr`).
2. Écrire un fichier JSON (ou un petit script avec `tools/hot/outil.py`, fonction `ecrire`) :
   `date`, `slug`, `objet` (objet de l'édition), `emoji`, `titre`, `type`
   (`fait`, `donnee`, `etude`, `analyse`, `pari`, `hypothese`), `pourquoi` (une phrase),
   `paras` (≥ 2 paragraphes, ≥ 500 caractères ; liens `[texte](https://…)`), `slug_nbs`
   (page du sujet sur the-nbs.fr/p/…, sinon lien d'archive).
3. `python3 tools/hot/ajouter.py fichier.json` (valide puis copie dans `data/hot/AAAA-MM-JJ-slug.json`).
4. `python3 tools/build_site.py`, puis `python3 tools/test-hot.py`.
5. Commit et push sur `main` : Vercel publie en ~1 minute.

Validation seule : `python3 tools/hot/valider.py`.

## Périmètre actuel
Sélection du 1er octobre au 29 décembre 2026. Les éditions plus anciennes (depuis mai) ne seront explorées
que pour repêcher quelques sujets exceptionnels.
