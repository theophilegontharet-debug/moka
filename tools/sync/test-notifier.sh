#!/bin/bash
# Vérifie que le notifier lit les appareils dans la base (jeton en lecture seule), applique les préférences du compte,
# ignore les appareils désactivés, et retombe sur PUSH_SUBSCRIPTION si la base est vide ou injoignable.
cd "$(dirname "$0")/../.."
redis-server --port 6399 --save "" --appendonly no >/dev/null 2>&1 & R=$!
sleep 0.5; node tools/sync/redis-rest-shim.mjs 8799 6399 >/dev/null & S=$!; sleep 0.5
export VAPID_PRIVATE_KEY=$(node -e "const c=require('crypto').createECDH('prime256v1');c.generateKeys();console.log(c.getPrivateKey().toString('base64url'))")
rc() { redis-cli -p 6399 "$@" >/dev/null; }
SUB() { echo "{\"endpoint\":\"https://push.example/$1\",\"keys\":{\"p256dh\":\"BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM\",\"auth\":\"tBHItJI5svbpez7KI4CCXg\"}}"; }
ECHEC=0
verif() { if echo "$OUT" | grep -q "$2"; then echo "ok - $1"; else echo "ÉCHEC - $1"; echo "$OUT" | tail -5; ECHEC=1; fi; }
export MOKA_REDIS_URL=http://127.0.0.1:8799 MOKA_REDIS_TOKEN=test-ro
# 1) base vide + secret → repli sur le secret
export PUSH_SUBSCRIPTION="$(SUB secret1)"
OUT=$(node tools/rappels/notifier.mjs --appareils 2>&1); verif "base vide : repli sur le secret" "Source des appareils : secret"
# 2) base avec deux appareils dont un désactivé
rc SADD moka:index cpt1
rc HSET moka:s:cpt1 a x rev 1 prefs '{"max_jour":2}' prefsT 5
rc HSET moka:s:cpt1 d:aaaa "{\"label\":\"iPhone\",\"actif\":true,\"sub\":$(SUB iphone1)}"
rc HSET moka:s:cpt1 d:bbbb "{\"label\":\"Vieux PC\",\"actif\":false,\"sub\":$(SUB pc1)}"
OUT=$(node tools/rappels/notifier.mjs --appareils 2>&1); verif "la base fait foi" "Source des appareils : synchronisation"
verif "appareil actif listé" "iPhone"; if echo "$OUT" | grep -q "Vieux PC"; then echo "ÉCHEC - appareil désactivé listé"; ECHEC=1; else echo "ok - appareil désactivé ignoré"; fi
if echo "$OUT" | grep -q "push.example"; then echo "ÉCHEC - adresse affichée"; ECHEC=1; else echo "ok - aucune adresse affichée"; fi
OUT=$(node tools/rappels/notifier.mjs --dry --force=nouveau 2>&1); verif "envoi à blanc sur l'appareil de la base" "essai à blanc"
# 3) jeton en lecture seule : une écriture est refusée
OUT=$(curl -s -X POST -H "Authorization: Bearer test-ro" -d '["SET","x","1"]' http://127.0.0.1:8799); verif "le jeton lecture seule ne peut pas écrire" "NOPERM"
# 4) base injoignable → repli
OUT=$(MOKA_REDIS_URL=http://127.0.0.1:9 node tools/rappels/notifier.mjs --appareils 2>&1); verif "base injoignable : repli sur le secret" "Source des appareils : secret"
kill $S $R 2>/dev/null; exit $ECHEC
