// Essai de bout en bout de l'expéditeur, sans réseau externe : faux service push HTTPS local + déchiffrement de la charge utile.
// Prérequis : un certificat de test (E2E_DIR/k.pem, c.pem) et une paire VAPID de test (VAPID_FILE). Voir docs/RAPPELS.md.
import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ece = require("http_ece");
const sh = (cmd, a, o) => new Promise((ok) => execFile(cmd, a, { ...o, encoding: "utf8" }, (err, so, se) => ok((so || "") + (se || "") + (err ? "EXIT " + err.code : ""))));
const dir = process.env.E2E_DIR || "/tmp/e2e";
const keys = JSON.parse(fs.readFileSync(process.env.VAPID_FILE || "/tmp/vapid.json", "utf8"));
const ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
const auth = crypto.randomBytes(16);
const b64u = (b) => Buffer.from(b).toString("base64url");
const recus = []; let mode = 201;
const srv = https.createServer({ key: fs.readFileSync(dir + "/k.pem"), cert: fs.readFileSync(dir + "/c.pem") }, (req, res) => {
  const ch = []; req.on("data", (d) => ch.push(d)); req.on("end", () => {
    let json; try { json = JSON.parse(ece.decrypt(Buffer.concat(ch), { version: "aes128gcm", privateKey: ecdh, authSecret: auth }).toString()); } catch (e) { json = { erreur: String(e) }; }
    recus.push({ headers: req.headers, json }); res.statusCode = mode; res.end();
  });
}).listen(0, "localhost", async () => {
  const port = srv.address().port, cwd = new URL("../..", import.meta.url).pathname;
  const sub = { endpoint: `https://localhost:${port}/push/xyz`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } };
  const state = fs.mkdtempSync("/tmp/rappels-etat-");
  const env = { ...process.env, VAPID_PRIVATE_KEY: keys.privateKey, PUSH_SUBSCRIPTION: JSON.stringify(sub), RAPPELS_STATE_DIR: state, NODE_EXTRA_CA_CERTS: dir + "/c.pem" };
  const run = (e, ...a) => sh("node", ["tools/rappels/envoyer.mjs", ...a], { env: e, cwd });
  const out = [];
  out.push("1. envoi forcé", await run(env, "--force"));
  fs.writeFileSync(process.env.PAYLOAD_OUT || dir + "/payload.json", JSON.stringify(recus[0].json));
  out.push("2. second envoi", await run(env, "--force"));
  out.push("3. test", await run(env, "--test"));
  const e2 = { ...env }; delete e2.PUSH_SUBSCRIPTION; out.push("4. sans secret", await run(e2, "--force"));
  out.push("5. variable RAPPELS_ACTIFS=false", await run({ ...env, RAPPELS_ACTIFS: "false" }, "--force"));
  out.push("6. hors plage (sans --force)", await run(env));
  mode = 410; out.push("7. abonnement expiré (410)", await run(env, "--force"));
  console.log(out.join("\n"));
  const h = recus[0].headers;
  console.log("en-têtes :", JSON.stringify({ ttl: h.ttl, topic: h.topic, urgency: h.urgency, auth: String(h.authorization).split(" ")[0], enc: h["content-encoding"] }));
  console.log("charge 1 :", JSON.stringify(recus[0].json).slice(0, 300));
  console.log("1er candidat envoi 1 / 2 :", recus[0].json.c[0].id.slice(0, 40), "/", recus[1].json.c[0].id.slice(0, 40));
  console.log("charge test :", JSON.stringify(recus[2].json));
  console.log("état :", fs.readFileSync(state + "/proposes.json", "utf8"));
  srv.close();
});
