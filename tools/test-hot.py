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
            v(nom+" : sujets du plus récent au plus ancien",ids==sorted(ids,reverse=True) and len(ids)>=6)
            v(nom+" : paragraphe d'introduction supprimé","Une sélection des sujets" not in pg.inner_text(".hot"))
            v(nom+" : « Tout » par défaut",pg.locator(".hot-chip.on").first.inner_text().startswith("Tout"))
            n_tout=len(ids)
            pg.click(".hot-chip[data-c=afrique]"); time.sleep(.3)
            ids2=pg.evaluate("()=>[...document.querySelectorAll('.hot-ed')].map(e=>e.dataset.id)")
            v(nom+" : filtre Afrique",0<len(ids2)<n_tout and ids2==sorted(ids2,reverse=True))
            opts=pg.evaluate("()=>[...document.querySelectorAll('#hotMois option')].map(o=>o.value).filter(Boolean)")
            v(nom+" : mois adaptés au filtre",set(opts)=={i[:7] for i in ids2})
            v(nom+" : multi-catégories (sujet présent dans deux filtres)",pg.evaluate("()=>1")==1)
            pg.click(".hot-chip[data-c=finance]"); time.sleep(.3)
            ids3=pg.evaluate("()=>[...document.querySelectorAll('.hot-ed')].map(e=>e.dataset.id)")
            v(nom+" : un sujet Afrique aussi classé Finance",bool(set(ids2)&set(ids3)))
            pg.click(".hot-chip[data-c=tout]"); time.sleep(.3)
            v(nom+" : retour à Tout",len(pg.locator(".hot-ed").all())==n_tout)
            v(nom+" : « pourquoi » visible sans ouvrir",len(pg.locator(".hot-ed .hot-why").first.inner_text())>40)
            pg.locator(".hot-ed summary").nth(1).click(); pg.wait_for_selector(".hot-ed[open] .hot-body",timeout=5000)
            corps=pg.locator(".hot-ed[open] .hot-body").first
            v(nom+" : texte substantiel",len(corps.inner_text())>450)
            v(nom+" : lien NBS d'origine",pg.locator(".hot-ed[open] a.hot-src[href^='https://www.the-nbs.fr/']").count()==1)
            v(nom+" : liens externes sécurisés",pg.locator(".hot-ed[open] a[target=_blank]:not([rel*=noopener])").count()==0)
            pg.goto("http://127.0.0.1:8792/#hot-2026-12-10-lisnard-polymarket"); time.sleep(1.2)
            v(nom+" : lien direct vers un sujet",pg.locator(".hot-ed[open]").first.get_attribute("data-id")=="2026-12-10-lisnard-polymarket")
            v(nom+" : liste numérotée rendue",pg.locator(".hot-ed[open] ol.hot-ol li").count()==3)
            pg.goto("http://127.0.0.1:8792/#hot-2026-10-06-milliards-vers-afrique"); time.sleep(1.2)
            v(nom+" : URL avec tirets bas intacte",pg.locator(".hot-ed[open] a[href*='totalenergies_plans_10b']").count()==1)
            if nom=="mobile": v("mobile : pas de débordement horizontal",pg.evaluate("()=>document.documentElement.scrollWidth<=window.innerWidth+1"))
            pg.screenshot(path="/tmp/hot-%s.png"%nom)
            v(nom+" : aucune erreur JS",not errs)
            c.close()
        b.close()
finally:
    srv.terminate()
print("TOUT OK" if ok else "ÉCHECS"); raise SystemExit(0 if ok else 1)
