# Synchronisation, appareils et déclencheur des notifications

## Ce que fait le système
- **Un compte de synchronisation personnel**, sans mot de passe : une clé de 256 bits (affichée comme un code de 13 groupes de 4 caractères) est créée sur le premier appareil et saisie sur les autres (Moka › Notifications › Synchronisation).
- **Synchronisés** : articles lus, historique d'écoute, articles sauvegardés (y compris les retraits), préférences de notification, liste des appareils.
- **Gérés depuis Moka** : ajouter un appareil (il s'enregistre quand on y active les notifications), le mettre en pause, le renommer, le supprimer. Plus besoin de copier le code dans le secret `PUSH_SUBSCRIPTION`.
- **Déclencheur fiable** : GitHub n'exécute qu'une petite partie des tâches planifiées (17 exécutions en 11 jours constatées au lieu d'environ 260). Une planification Vercel appelle donc `/api/tick` chaque heure, qui lance le workflow « Notifications Moka » par `workflow_dispatch`. La planification GitHub reste en secours.

## Sécurité
- Le navigateur dérive de la clé : un **identifiant**, un **jeton d'accès** et une **clé de chiffrement** (HMAC-SHA-256). Le serveur ne reçoit que l'identifiant et le jeton ; il stocke l'empreinte (SHA-256) du jeton.
- L'**historique est chiffré (AES-GCM) sur l'appareil** : le serveur ne voit ni identifiants d'articles ni dates (vérifié par test).
- Lisibles côté serveur, car l'envoi en a besoin : préférences de notification et abonnements push (jamais renvoyés aux navigateurs).
- GitHub lit la base avec le **jeton en lecture seule** d'Upstash. La clé privée VAPID reste dans `VAPID_PRIVATE_KEY`.
- Limites anti-abus : 20 comptes, 12 appareils par compte, taille bornée. Le code ne doit pas être partagé : qui le possède accède à l'historique et gère les appareils.
- Perte de tous les appareils = perte du code = données du serveur inaccessibles (elles ne sont pas récupérables). Le notifier continue d'envoyer tant que des appareils actifs sont enregistrés.

## Les deux domaines Vercel
`moka-liard-ten.vercel.app` et `moka-tef5.vercel.app` servent le **même déploiement**, mais ce sont deux **origines** : historique, favoris, service worker et abonnement push sont séparés. Les fonctions `/api` sont servies par les deux et lisent la même base : un appareil relié par le code retrouve ses données quel que soit le domaine. Utiliser **un seul domaine par appareil** (celui de l'icône sur l'écran d'accueil) ; un appareil qui a utilisé les deux apparaît deux fois dans la liste, il suffit de supprimer l'ancien.

## Installation unique (gratuite, aucune carte bancaire)
1. **Base** : Vercel › projet *moka* › Storage › Create Database › **Upstash for Redis** › offre **Free** › Connect to Project (tous les environnements). Vercel ajoute `KV_REST_API_URL`, `KV_REST_API_TOKEN` et `KV_REST_API_READ_ONLY_TOKEN`.
2. **Déclencheur** : créer un jeton GitHub à portée minimale (Settings › Developer settings › Fine-grained tokens : dépôt `moka` uniquement, permission **Actions : Read and write**, 90 jours à 1 an) et l'ajouter dans Vercel › Settings › Environment Variables : `GH_DISPATCH_TOKEN`. Ajouter aussi `CRON_SECRET` : une chaîne aléatoire d'au moins 16 caractères.
3. **GitHub** (Settings › Secrets and variables › Actions › New repository secret) : `MOKA_REDIS_URL` = valeur de `KV_REST_API_URL` ; `MOKA_REDIS_TOKEN` = valeur de **`KV_REST_API_READ_ONLY_TOKEN`** (lecture seule).
4. **Redéployer** (Vercel › Deployments › Redeploy) pour que les variables soient prises en compte.
5. Dans Moka, sur chaque appareil : Notifications › activer la synchronisation (1er appareil) ou saisir le code (autres), puis activer les notifications. Contrôle : Actions › Notifications Moka › mode `appareils` liste les appareils reconnus, puis mode `test`.
6. Quand tous les appareils apparaissent, le secret `PUSH_SUBSCRIPTION` peut être supprimé. Tant qu'au moins un appareil actif est dans la base, **la base fait foi** et le secret est ignoré ; si la base est vide ou injoignable, le secret sert de repli.

Diagnostic sans secret : `https://<domaine>/api/sync` indique si le stockage est branché ; `https://<domaine>/api/tick` indique si `CRON_SECRET` et `GH_DISPATCH_TOKEN` sont présents.

## Limites gratuites (vérifiées en décembre 2026)
- Vercel Hobby : fonctions incluses ; Schedules : au plus toutes les 15 minutes (une exécution horaire ≈ 720/mois, plafond 5 000/mois) avec 15 minutes d'aléa.
- Upstash Free : très au-dessus des besoins (quelques centaines de commandes par jour).
- GitHub Actions : gratuit pour un dépôt public.

## Renouvellement du jeton GitHub
`GH_DISPATCH_TOKEN` expire le **11 mars 2027**. Avant cette date : GitHub › Settings › Developer settings › Fine-grained tokens › Regenerate, puis remplacer la valeur dans Vercel › Environment Variables › Redeploy. À l'expiration, le déclencheur Vercel s'arrête (`/api/tick` répond « 401 » côté GitHub) ; la planification GitHub, moins régulière, continue en secours.

## Arrêt
- Pause d'un appareil : Moka › Notifications › Appareils › Mettre en pause.
- Tout arrêter : variable GitHub `RAPPELS_ACTIFS=false`.
- Supprimer toutes les données de synchronisation : « Tout effacer du serveur ».
- Planification : supprimer `schedules` dans `tools/build_site.py`, reconstruire, ou retirer `GH_DISPATCH_TOKEN`.

## Tests
`bash tools/sync/test.sh` (API + client, Redis réel), `bash tools/sync/test-notifier.sh` (lecture des appareils), `python3 tools/sync/e2e-navigateur.py` (deux appareils dans Chromium mobile).
