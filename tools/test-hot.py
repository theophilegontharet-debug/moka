"""Test navigateur : espace Hot (sélection de sujets). Lancer : python3 tools/test-hot.py"""
import subprocess, time, os
from playwright.sync_api import sync_playwright
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),".."))
srv=subprocess.Popen(["python3","-m","http.server","8792","-d",os.path.join(ROOT,"site")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
ok=True
def v(n,c):
    global ok; print(("ok - " if c else "ÉCHEC - ")+n); ok=ok and bool(c)
try:
    with sync_playwright() as p:
        b=p.chromium.launch()
        for nom,w in (("mobile",390),("bureau",1280)):
            c=b.new_context(viewport={"width":w,"height":844}); pg=c.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
            pg.goto("http://127.0.0.1:8792/#"); pg.wait_for_selector(".hotpill",timeout=20000)
            v(nom+" : entrée Hot visible",pg.locator(".hotpill").is_visible())
            pg.click(".hotpill"); pg.wait_for_selector(".hot-ed",timeout=10000)
            ids=pg.evaluate("()=>[...document.querySelectorAll('.hot-ed')].map(e=>e.dataset.id)")
            v(nom+" : sujets du plus récent au plus ancien",ids==sorted(ids,reverse=True) and len(ids)>=40)
            v(nom+" : titres de mois",pg.locator(".hot-mois").count()==3 and "cembre" in pg.locator(".hot-mois").first.inner_text().lower())
            v(nom+" : « pourquoi » visible sans ouvrir",len(pg.locator(".hot-ed .hot-why").first.inner_text())>40)
            pg.locator(".hot-ed summary").nth(2).click(); pg.wait_for_selector(".hot-ed[open] .hot-body",timeout=5000)
            corps=pg.locator(".hot-ed[open] .hot-body").first
            v(nom+" : explication substantielle",len(corps.inner_text())>600)
            v(nom+" : lien NBS d'origine",pg.locator(".hot-ed[open] a.hot-src[href^='https://www.the-nbs.fr/']").count()==1)
            v(nom+" : liens externes sécurisés",pg.locator(".hot-ed[open] a[target=_blank]:not([rel*=noopener])").count()==0)
            pg.select_option("#hotMois","2026-11"); time.sleep(.4)
            v(nom+" : saut par mois",pg.evaluate("()=>document.getElementById('hotm-2026-11').getBoundingClientRect().top")<300)
            pg.goto("http://127.0.0.1:8792/#hot-2026-10-30-futur-du-travail-anthropic"); time.sleep(1.2)
            v(nom+" : lien direct vers un sujet",pg.locator(".hot-ed[open]").first.get_attribute("data-id")=="2026-10-30-futur-du-travail-anthropic")
            pg.screenshot(path="/tmp/hot-%s.png"%nom)
            v(nom+" : aucune erreur JS",not errs)
            c.close()
        b.close()
finally:
    srv.terminate()
print("TOUT OK" if ok else "ÉCHECS"); raise SystemExit(0 if ok else 1)
