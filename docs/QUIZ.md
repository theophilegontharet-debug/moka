# Quiz de Moka : banque de questions

Le quiz pose des questions rédigées à la main sur les seuls articles déjà lus (`site/data/quiz.json`, construit depuis `data/quiz/*.json`).

## Règle pour chaque nouvel article
Pour chaque article, rédiger 3 à 5 questions en se demandant : « si je ne devais retenir que 2 ou 3 faits de cet article dans un mois, lesquels ? »
- À privilégier : montant de l'opération, activité et modèle économique, investisseurs/acquéreurs/acteurs, pays et marchés, raison stratégique, tendance, conséquence, concept ou mécanisme.
- À éviter : « Dans l'article intitulé… », « quelle valeur est associée à… », titre exact, rubrique Moka, semaine ou date de publication, chiffres anecdotiques, réponse déjà contenue dans la question.
- Quatre réponses plausibles dont une seule juste (la bonne est écrite en premier ; l'application mélange), une explication pédagogique de 1 à 2 phrases, une difficulté de 1 à 3.
- Vérifier chaque fait dans le contenu de l'article. Peu de matière : moins de questions plutôt que des questions artificielles.

## Comment l'ajouter
- Avec `tools/backfill/gen.py` : `A(..., quiz=[(question, [bonne, faux1, faux2, faux3], explication, difficulté), …])` ; `ecrire()` crée `data/quiz/auto-<date>.json` et lance la validation.
- Ou à la main : un lot `tools/quiz/lots/qNN.py` (voir `tools/quiz/bank.py`).
- `python3 tools/quiz/valider.py [--couverture]` contrôle la forme (formulations interdites, 4 réponses distinctes…) ; `python3 tools/quiz/verifier_chiffres.py` signale les nombres absents de l'article. `build_site.py` refuse une banque invalide et signale les articles sans question.

## Mémorisation (côté application)
Chaque question a une boîte (0 à 5) : réussie → boîte +1 (intervalles 0, 1, 3, 7, 21, 60 jours), ratée → boîte 0 et reposée dès la série suivante (après 1 h). Une série de 8 questions mélange nouvelles, ratées et à revoir, avec au plus une question par article et 3 par rubrique. La progression est locale et, si la synchronisation est active, partagée entre appareils (la réponse la plus récente gagne).
