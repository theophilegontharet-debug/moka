# Notifications Moka (Web Push)

Compatible iPhone/iPad (iOS 16.4+, Moka ajouté à l'écran d'accueil), Android et ordinateur (Chrome, Edge, Firefox). Gratuit : GitHub Actions (dépôt public) + Web Push (VAPID). Aucun serveur.

## Architecture
- **Page Notifications** (`#notifications`, ancien `#rappels` conservé) : activation, 6 types, horaires, jours, maximum par jour, silence, test local par type.
- **Code d'activation** = abonnement push + réglages (`prefs`). Il se copie dans le secret GitHub `PUSH_SUBSCRIPTION` (à refaire après un changement de réglages ; la page l'indique). La clé privée est dans `VAPID_PRIVATE_KEY`. Clé publique : `data/rappels.json`.
- **Serveur** (`.github/workflows/rappels.yml`, chaque heure) : `tools/rappels/moteur.mjs` décide quoi envoyer selon les réglages, puis `notifier.mjs` envoie. État anti-répétition dans le cache GitHub.
- **Appareil** (`app/sw.js`) : reçoit une liste de candidats et choisit selon l'historique local (lus, écoutés, déjà montrés) : non lus d'abord, rubriques et thèmes appréciés, variété. L'historique ne quitte jamais l'appareil (IndexedDB `moka-rappels` v2 : `lus`, `montres`, `ecoutes`).

## Types
| Type | Contenu | Règle |
|---|---|---|
| nouveau | actualités | publiées ≤ 10 jours ET ajoutées à Moka ≤ 3 jours : le backfill n'est jamais « nouveau » |
| ancien | archives non lues | publiées il y a > 10 jours ; texte « Dans les archives · publié le … » ; pas reproposé avant 90 jours |
| theme | une rubrique | 3 rubriques candidates, l'appareil prend la plus appréciée mais pas celle de la dernière notification |
| ecoute | article avec MP3 Patrick | durée d'écoute indiquée |
| alerte | actualité éco majeure | score ≥ 80 (monde, énergie, éco Afrique) ou ≥ 90, publiée ≤ 2 jours, ajoutée ≤ 3 jours ; hors créneau, une fois |
| hebdo | bilan de la semaine | dimanche 18 h par défaut ; ouvre `#semaine-<lundi>` |

La date affichée est toujours la **date de publication**, jamais la date d'ajout à Moka.

## Règles communes
Maximum par jour (défaut 4) ; silence (défaut 22 h–7 h) ; au plus une notification courante par passage + une alerte ; créneau manqué rattrapé dans les 2 h ; un article proposé est mis de côté 7 jours tous types confondus, puis 30 (thème), 45 (écoute), 90 jours (archive), jamais (nouveau, alerte).

## Commandes (Actions › Notifications Moka › Run workflow)
`test` (essai, type au choix) · `forcer` (envoie maintenant le type choisi) · `essai-a-blanc` (affiche le plan sans envoyer) · `normal`. Tests : `node tools/rappels/test-moteur.mjs`.

## Arrêter
Bouton « Désactiver », ou supprimer le secret `PUSH_SUBSCRIPTION`, ou variable de dépôt `RAPPELS_ACTIFS=false`.

## Clé privée VAPID
La clé privée ne figure nulle part dans le dépôt (voulu). Elle a été remise une seule fois au propriétaire. Pour l'enregistrer : GitHub › Settings › Secrets and variables › Actions › New repository secret › nom `VAPID_PRIVATE_KEY`, valeur = la chaîne de 43 caractères, sans espace ni guillemet. Contrôle : Actions › Notifications Moka › Run workflow › mode `verifier-cle` (n'affiche jamais la clé).

**Clé perdue** : la clé privée ne peut pas se déduire de la clé publique. Il faut alors une nouvelle paire : `npx web-push generate-vapid-keys` sur votre ordinateur, remplacer `cle_publique` dans `data/rappels.json`, enregistrer la nouvelle clé privée en secret, puis **réactiver** les notifications sur chaque appareil (les abonnements sont liés à la clé publique) et remplacer `PUSH_SUBSCRIPTION`.


## Mise à jour : appareils et synchronisation
Les appareils se gèrent désormais depuis Moka (Notifications › Synchronisation) et le workflow est déclenché chaque heure par Vercel. Le secret `PUSH_SUBSCRIPTION` n'est plus qu'un repli. Voir [SYNCHRO.md](SYNCHRO.md).
