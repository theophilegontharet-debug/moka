"""Test navigateur : espace Hot. Lancer : python3 tools/test-hot.py"""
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
            dates=pg.evaluate("()=>[...document.querySelectorAll('.hot-ed')].map(e=>e.id)")
            v(nom+" : plus récent en haut",dates==sorted(dates,reverse=True) and len(dates)>=2)
            v(nom+" : première édition ouverte",pg.locator(".hot-ed").first.get_attribute("open") is not None)
            pg.wait_for_selector(".hot-ed .hot-s",timeout=5000)
            v(nom+" : sujets + brèves + pépites",pg.locator(".hot-ed").first.locator(".hot-s").count()>=4 and "actus en bref" in pg.locator(".hot-ed").first.inner_text().lower() and "pépites" in pg.locator(".hot-ed").first.inner_text().lower())
            v(nom+" : liens externes sécurisés",pg.locator(".hot-ed a[target=_blank]:not([rel*=noopener])").count()==0 and pg.locator(".hot-ed .hot-s a").count()>3)
            v(nom+" : puce Suite",pg.locator(".hot-tag.suite").count()>=1)
            pg.locator(".hot-ed").nth(1).locator("summary").click(); pg.wait_for_selector(".hot-ed:nth-child(2) .hot-s",timeout=5000)
            v(nom+" : 2e édition s'ouvre",True)
            pg.screenshot(path="/tmp/hot-%s.png"%nom)
            v(nom+" : aucune erreur JS",not errs)
            c.close()
        b.close()
finally:
    srv.terminate()
print("TOUT OK" if ok else "ÉCHECS"); raise SystemExit(0 if ok else 1)
