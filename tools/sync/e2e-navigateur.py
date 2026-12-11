"""Test navigateur (Chromium, format mobile) : deux « appareils » synchronisés via le vrai serveur local + Redis.
Lancer : python3 tools/sync/e2e-navigateur.py   (démarre et arrête Redis, la simulation REST et le serveur local)"""
import subprocess, time, sys, os, json
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
env = dict(os.environ, KV_REST_API_URL="http://127.0.0.1:8799", KV_REST_API_TOKEN="test-token")
procs = [subprocess.Popen(["redis-server", "--port", "6399", "--save", "", "--appendonly", "no"], stdout=subprocess.DEVNULL)]
time.sleep(0.6)
procs.append(subprocess.Popen(["node", "tools/sync/redis-rest-shim.mjs", "8799", "6399"], cwd=ROOT, stdout=subprocess.DEVNULL))
procs.append(subprocess.Popen(["node", "tools/sync/serveur-local.mjs", "8788"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL))
time.sleep(1.0)
BASE = "http://127.0.0.1:8788"
STUB = """
(() => { try { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); } catch (e) {}
  const nom = window.name || 'x'; const sub = { toJSON: () => ({ endpoint: 'https://push.example/' + (localStorage.getItem('__dev') || (localStorage.setItem('__dev', Math.random().toString(36).slice(2)), localStorage.getItem('__dev'))), keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { localStorage.setItem('__unsub','1'); return true; } };
  if (window.PushManager) { PushManager.prototype.getSubscription = async function () { return localStorage.getItem('__unsub') ? null : sub; }; PushManager.prototype.subscribe = async function () { localStorage.removeItem('__unsub'); return sub; }; } })();
"""
ok = True
def verif(nom, cond):
    global ok; print(("ok - " if cond else "ÉCHEC - ") + nom); ok = ok and bool(cond)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def appareil():
            c = b.new_context(viewport={"width": 390, "height": 844}, permissions=["notifications"]); c.add_init_script(STUB); pg = c.new_page()
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.errs = errs; return pg
        A, B = appareil(), appareil()
        A.goto(BASE + "/#notifications")
        try: A.wait_for_selector("#syCreer", timeout=15000)
        except Exception: print("erreurs page A:", A.errs); A.screenshot(path="/tmp/sy-err.png"); raise
        verif("panneau : activer la synchronisation proposé", True)
        A.screenshot(path="/tmp/sy-1-a-avant.png", full_page=True)
        # un article sauvegardé avant la synchronisation, et une lecture
        aid = A.evaluate("() => S.articles[0].id"); aid2 = A.evaluate("() => S.articles[1].id")
        A.evaluate("(id) => { toggleSave(id); }", aid); A.evaluate("(id) => RAPPELS.lu(id)", aid2)
        A.click("#syCreer"); A.wait_for_selector("#syCodeAff", timeout=15000)
        code = A.get_attribute("#syCodeAff", "data-code"); verif("code de 13 groupes", code and len(code.split("-")) == 13)
        # B rejoint avec le code ; B reçoit le favori et la lecture
        B.goto(BASE + "/#notifications"); B.wait_for_selector("#syJoindre", timeout=15000)
        B.fill("#syCode", code.lower().replace("-", " ")); B.click("#syJoindre"); B.wait_for_selector("#syCodeAff", timeout=15000)
        time.sleep(1.5)
        v = B.evaluate("() => ({saved:[...S.saved], lus: null})"); verif("B reçoit le favori de A", aid in v["saved"])
        lus = B.evaluate("() => SYNCHRO.lireLocal().then(o => Object.keys(o.lus))"); verif("B reçoit la lecture de A", aid2 in lus)
        # B retire le favori et sauvegarde un autre ; A les reçoit via « Synchroniser maintenant »
        B.evaluate("(a) => { toggleSave(a[0]); toggleSave(a[1]); }", [aid, aid2]); time.sleep(3.5)
        A.click("#syMaint"); time.sleep(1.5)
        sv = A.evaluate("() => [...S.saved]"); verif("A voit le retrait et le nouveau favori de B", aid not in sv and aid2 in sv)
        # préférences : B change le maximum par jour → A le reçoit
        B.select_option("#ntMax", "10"); time.sleep(3.5); A.click("#syMaint"); time.sleep(1.5)
        verif("A reçoit la préférence de B (max/jour = 10)", A.evaluate("() => RAPPELS.prefs().max_jour") == 10)
        # appareils : activer « notifications » simulées et enregistrer
        for pg in (A, B): pg.evaluate("() => MOKASYNC.sync()"); time.sleep(0.8)
        A.evaluate("() => MOKASYNC.sync()"); time.sleep(0.8); A.reload(); A.wait_for_selector("#syMaint", timeout=15000); time.sleep(1.5)
        A.screenshot(path="/tmp/sy-2-a-actif.png", full_page=True)
        n = A.evaluate("() => document.querySelectorAll('.sy-dev').length"); verif("deux appareils listés", n == 2)
        A.on("dialog", lambda d: d.accept())
        A.click("[data-dact]:not([data-v='1']) >> nth=0") if False else None
        btn = A.query_selector_all("[data-dact]"); btn[1 if A.evaluate("() => !!MOKASYNC.etat.idLocal") else 0].click(); time.sleep(1.0)
        txt = A.inner_text("body"); verif("un appareil mis en pause", "En pause" in txt)
        # quitter sur B : B n'est plus actif
        B.on("dialog", lambda d: d.accept()); B.reload(); B.wait_for_selector("#syQuitter", timeout=15000); B.click("#syQuitter"); time.sleep(1.5)
        verif("B a quitté (code oublié)", B.evaluate("() => !MOKASYNC.actif()"))
        verif("aucune erreur JavaScript", not A.errs and not B.errs); 
        if A.errs or B.errs: print(A.errs, B.errs)
        # retours d'erreur : mauvais code
        B.goto(BASE + "/#notifications"); B.wait_for_selector("#syJoindre", timeout=15000); B.fill("#syCode", "AAAA-AAAA"); B.click("#syJoindre"); time.sleep(1.2)
        verif("code invalide signalé", "Code invalide" in B.inner_text("body"))
        B.screenshot(path="/tmp/sy-3-b-erreur.png", full_page=True)
        b.close()
finally:
    for pr in procs[::-1]: pr.terminate()
sys.exit(0 if ok else 1)
