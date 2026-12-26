/* Moka : synchronisation entre appareils (articles lus, écoutes, sauvegardés, préférences de notification, liste des appareils).
   - Une « clé de synchronisation » de 256 bits est créée sur le premier appareil et recopiée (code) sur les autres. Elle ne quitte jamais les appareils.
   - Le navigateur en dérive : un identifiant, un jeton d'accès et une clé de chiffrement (AES-GCM). Le serveur ne reçoit que l'identifiant et le jeton.
   - L'historique est chiffré avant envoi ; seules les préférences de notification et les abonnements push sont lisibles côté serveur (l'envoi des notifications en a besoin). */
(function (root) {
  "use strict";
  const enc = new TextEncoder(), dec = new TextDecoder();
  const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const b64u = (u8) => { let s = ""; for (const c of u8) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64u = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - s.length % 4) % 4); const r = atob(s); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };

  function versCode(u8) {                       // 32 octets → 52 caractères Crockford, par groupes de 4
    let bits = 0, val = 0, out = "";
    for (const o of u8) { val = (val << 8) | o; bits += 8; while (bits >= 5) { out += CROCKFORD[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; }
    if (bits) out += CROCKFORD[(val << (5 - bits)) & 31];
    return out.match(/.{1,4}/g).join("-");
  }
  function depuisCode(txt) {                     // tolérant : majuscules/minuscules, espaces, tirets, O→0, I/L→1
    const s = String(txt || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
    if (s.length !== 52) return null;
    let bits = 0, val = 0; const out = [];
    for (const ch of s) { const v = CROCKFORD.indexOf(ch); if (v < 0) return null; val = (val << 5) | v; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } val &= (1 << bits) - 1; }
    return out.length === 32 ? Uint8Array.from(out) : null;
  }
  async function deriver(maitre) {
    const k = await crypto.subtle.importKey("raw", maitre, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const h = async (s) => new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(s)));
    const cle = await crypto.subtle.importKey("raw", await h("moka-sync/chiffrement"), "AES-GCM", false, ["encrypt", "decrypt"]);
    return { id: b64u(await h("moka-sync/id")), auth: b64u(await h("moka-sync/auth")), cle };
  }
  async function chiffrer(obj, cle) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, enc.encode(JSON.stringify(obj))));
    return JSON.stringify({ v: 1, iv: b64u(iv), ct: b64u(ct) });
  }
  async function dechiffrer(blob, cle) {
    const o = JSON.parse(blob);
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(o.iv) }, cle, unb64u(o.ct))));
  }

  /* ---- fusion : union, la date la plus récente l'emporte (les « sauvegardés » gardent leurs retraits : [date, 1|0]) ---- */
  const vide = () => ({ lus: {}, ecoutes: {}, montres: {}, saved: {}, quiz: {} });
  function fusion(a, b) {
    const r = vide();
    for (const k of ["lus", "ecoutes", "montres"]) { for (const src of [a && a[k], b && b[k]]) for (const [id, t] of Object.entries(src || {})) if (!(r[k][id] >= t)) r[k][id] = +t || 0; }
    for (const src of [a && a.saved, b && b.saved]) for (const [id, v] of Object.entries(src || {})) { const t = +v[0] || 0; if (!r.saved[id] || t > r.saved[id][0] || (t === r.saved[id][0] && v[1] > r.saved[id][1])) r.saved[id] = [t, v[1] ? 1 : 0]; }
    // mémoire du quiz : id de question → [date, boîte, nb de fois vue, nb d'erreurs] ; la réponse la plus récente l'emporte
    for (const src of [a && a.quiz, b && b.quiz]) for (const [id, v] of Object.entries(src || {})) { if (!Array.isArray(v)) continue; const t = +v[0] || 0; if (!r.quiz[id] || t > r.quiz[id][0]) r.quiz[id] = [t, +v[1] || 0, +v[2] || 0, +v[3] || 0]; }
    return r;
  }
  const canon = (s) => JSON.stringify([s.lus, s.ecoutes, s.montres, s.saved, s.quiz || {}].map((o) => Object.keys(o).sort().map((k) => [k, o[k]])));

  /* ---- client ---- */
  const LS = { cle: "moka.sync.cle", rev: "moka.sync.rev", nom: "moka.sync.nom", enreg: "moka.sync.enreg", dernier: "moka.sync.dernier" };
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) {} };

  const S = {
    adapter: null, etat: { appareils: [], erreur: "", enCours: false, dernier: +get(LS.dernier) || 0 }, ecouteurs: [], _k: null, _minuteur: null, _occupe: false, _relance: false, base: "",
    lier(adapter) { this.adapter = adapter; },
    abonner(f) { this.ecouteurs.push(f); },
    _notifier() { for (const f of this.ecouteurs) try { f(this.etat); } catch (_) {} },
    actif() { return !!depuisCode(get(LS.cle)); },
    code() { const m = depuisCode(get(LS.cle)); return m ? versCode(m) : ""; },
    async _cles() { if (this._k) return this._k; const m = depuisCode(get(LS.cle)); if (!m) throw new Error("clé de synchronisation absente"); return (this._k = await deriver(m)); },
    async _poster(op, corps) {
      const k = await this._cles();
      const r = await fetch(this.base + "/api/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, id: k.id, auth: k.auth, ...corps }) });
      const j = await r.json().catch(() => ({}));
      return { c: r.status, ...j };
    },
    async creer() {
      const m = crypto.getRandomValues(new Uint8Array(32)); set(LS.cle, versCode(m)); this._k = null; set(LS.rev, "0");
      const r = await this._poster("init", {});
      if (r.c !== 200) { this.oublier(); throw new Error(r.erreur || "création impossible"); }
      await this.sync(); return this.code();
    },
    async rejoindre(texte) {
      const m = depuisCode(texte); if (!m) throw new Error("Code invalide : il comporte 52 caractères (lettres et chiffres).");
      set(LS.cle, versCode(m)); this._k = null; set(LS.rev, "0");
      const r = await this._poster("init", { rejoindre: true });
      if (r.c !== 200) { this.oublier(); throw new Error(r.erreur || "connexion impossible"); }
      await this.sync(); return true;
    },
    oublier() { for (const k of Object.values(LS)) set(k, null); this._k = null; this.etat.appareils = []; this._notifier(); },
    async effacerNuage() { const r = await this._poster("effacer", {}); if (r.c !== 200) throw new Error(r.erreur || "échec"); this.oublier(); },
    nomLocal() { return get(LS.nom) || nomParDefaut(); },
    changerNomLocal(n) { set(LS.nom, n); set(LS.enreg, null); },
    /* idAppareil : empreinte stable de l'abonnement push de cet appareil */
    async idAppareil(sub) { if (!sub || !sub.endpoint) return ""; const h = await crypto.subtle.digest("SHA-256", enc.encode(sub.endpoint)); return [...new Uint8Array(h)].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join(""); },
    planifier(ms) { if (!this.actif()) return; clearTimeout(this._minuteur); this._minuteur = setTimeout(() => this.sync().catch(() => {}), ms == null ? 2500 : ms); },
    async sync() {
      if (!this.actif() || !this.adapter) return;
      if (this._occupe) { this._relance = true; return; }
      this._occupe = true; this.etat.enCours = true; this.etat.erreur = ""; this._notifier();
      try {
        const ad = this.adapter, k = await this._cles();
        let r = await this._poster("pull", {});
        if (r.c === 403) { throw new Error("Accès refusé : la clé de synchronisation ne correspond à aucun compte."); }
        if (r.c !== 200) throw new Error(r.erreur || "serveur injoignable");
        const loc = await ad.lire(); let blobDistant = r.blob ? await dechiffrer(r.blob, k.cle) : vide();
        let fus = fusion(loc, blobDistant);
        if (canon(fus) !== canon(loc)) await ad.ecrire(fus);
        // préférences : la plus récente gagne
        const lp = await ad.prefsLire(); let prefsAEnvoyer = null;
        if (r.prefs && r.prefsT > (lp.t || 0)) await ad.prefsEcrire(r.prefs, r.prefsT);
        else if (lp.t && lp.t > (r.prefsT || 0)) prefsAEnvoyer = lp;
        // historique : envoyer si le distant est incomplet ; en cas de conflit, refusionner et réessayer
        let rev = r.rev;
        for (let essai = 0; essai < 4; essai++) {
          const corps = {};
          if (canon(fus) !== canon(blobDistant)) { corps.blob = await chiffrer(fus, k.cle); corps.baseRev = rev; }
          if (prefsAEnvoyer) { corps.prefs = prefsAEnvoyer.prefs; corps.prefsT = prefsAEnvoyer.t; }
          if (!corps.blob && !corps.prefs) break;
          const w = await this._poster("push", corps);
          if (w.c === 409) { blobDistant = w.blob ? await dechiffrer(w.blob, k.cle) : vide(); fus = fusion(fus, blobDistant); rev = w.rev; await ad.ecrire(fus); r = w; continue; }
          if (w.c !== 200) throw new Error(w.erreur || "envoi impossible");
          r = w; break;
        }
        set(LS.rev, String(r.rev || 0));
        // appareil : enregistrer cet appareil (abonnement push) s'il ne l'est pas ou s'il a changé
        const sub = await ad.sub();
        if (sub) {
          const id = await this.idAppareil(sub), cle = id + "|" + this.nomLocal(), dernier = +(get(LS.enreg + ".t") || 0);
          const connu = (r.appareils || []).some((d) => d.id === id && d.abonne);
          if (!connu || get(LS.enreg) !== cle || Date.now() - dernier > 6 * 3600e3) {
            const w = await this._poster("appareil", { appareil: { id, label: this.nomLocal(), plateforme: plateforme(), sub } });
            if (w.c === 200) { r = w; set(LS.enreg, cle); set(LS.enreg + ".t", String(Date.now())); } else if (w.erreur) this.etat.erreur = w.erreur;
          }
          this.etat.idLocal = id;
        } else this.etat.idLocal = "";
        this.etat.appareils = r.appareils || []; this.etat.dernier = Date.now(); set(LS.dernier, String(this.etat.dernier));
        if (ad.apresSync) ad.apresSync();
      } catch (e) { this.etat.erreur = String(e && e.message || e); }
      finally { this._occupe = false; this.etat.enCours = false; this._notifier(); if (this._relance) { this._relance = false; this.planifier(500); } }
    },
    async majAppareil(id, champs) { const r = await this._poster("appareil-maj", { appareil: id, ...champs }); if (r.c === 200) { this.etat.appareils = r.appareils; this._notifier(); } else throw new Error(r.erreur || "échec"); },
    async supprimerAppareil(id) { const r = await this._poster("appareil-suppr", { appareil: id }); if (r.c === 200) { this.etat.appareils = r.appareils; this._notifier(); } else throw new Error(r.erreur || "échec"); },
  };
  function plateforme() { const u = (root.navigator && navigator.userAgent) || ""; return /iPhone|iPad|iPod/.test(u) ? "ios" : /Android/.test(u) ? "android" : "ordinateur"; }
  function nomParDefaut() {
    const u = (root.navigator && navigator.userAgent) || "";
    const nav = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "";
    const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows" : /Mac OS X/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : "Appareil";
    return (os + (nav && !/iPhone|iPad/.test(os) ? " · " + nav : "")).slice(0, 40);
  }
  S.utils = { versCode, depuisCode, deriver, chiffrer, dechiffrer, fusion, vide, canon, nomParDefaut };
  root.MOKASYNC = S;
  if (typeof module !== "undefined") module.exports = S;
})(typeof window !== "undefined" ? window : globalThis);
