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

## Rubriques (décembre 2026)

- L'accueil `#hot` affiche six grandes cartes avec photo ; `#hot-r-<rubrique>` affiche les sujets d'une rubrique (du plus récent au plus ancien) avec le saut par mois ; `#hot-<id>` ouvre un sujet dans sa première rubrique.
- Rubriques : `societe` (Société & monde), `afrique`, `finance`, `business`, `tech`, `travail`. Un sujet porte un tableau `cats` (au moins une) ; il apparaît dans chacune.
- Photos et crédits : `data/hot/rubriques.json` (photos d'illustration réutilisées depuis `photos/`, jamais liées à un événement).
- Format de lecture : texte réécrit par Moka, longueur proche du sujet NBS d'origine ; `## ` = intertitre, listes `1. ` , `**gras**`, `_italique_`. Les paris et hypothèses de NBS sont signalés comme tels.
- Sélection exigeante : 46 sujets « incontournables » ; les anciens textes sont conservés dans `data/hot/_anciens/` (non publiés).
