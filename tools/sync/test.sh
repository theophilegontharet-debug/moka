#!/bin/bash
# Lance un Redis local + la simulation REST d'Upstash, puis les tests de l'API. Arrête uniquement ce qu'il a démarré.
cd "$(dirname "$0")"
redis-server --port 6399 --save "" --appendonly no --daemonize no >/dev/null 2>&1 & R=$!
sleep 0.5; node redis-rest-shim.mjs 8799 6399 >/dev/null & S=$!
sleep 0.5; node test-api.mjs && redis-cli -p 6399 flushall >/dev/null && node test-client.mjs; E=$?
kill $S $R 2>/dev/null; exit $E
