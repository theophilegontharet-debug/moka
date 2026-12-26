"""Test navigateur : marquage « lu » avec date, historique, quiz. Lancer : python3 tools/test-lu-quiz.py"""
import subprocess, time, os
from playwright.sync_api import sync_playwright
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),".."))
srv=subprocess.Popen(["python3","-m","http.server","8791","-d",os.path.join(ROOT,"site")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
ok=True
def v(n,c):
    global ok; print(("ok - " if c else "ÉCHEC - ")+n); ok=ok and bool(c)
try:
    with sync_playwright() as p:
        b=p.chromium.launch(); c=b.new_context(viewport={"width":390,"height":844}); pg=c.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.goto("http://127.0.0.1:8791/#quiz"); pg.wait_for_function("window.S && S.articles && S.articles.length>100",timeout=20000) if False else None
        pg.wait_for_selector(".empty, #qGo",timeout=20000)
        v("quiz vide : invite à lire d'abord", "au moins 3" in pg.inner_text(".empty"))
        pg.goto("http://127.0.0.1:8791/#"); pg.wait_for_selector(".card, .row",timeout=20000)
        ids=pg.evaluate("()=>[...document.querySelectorAll('.card,.row')].map(e=>e.getAttribute('href').slice(3))")
        pg.evaluate("(i)=>{location.hash='#a-'+i}",ids[0]); pg.wait_for_selector("#luFlag")
        v("article : marqué comme lu", "lu" in pg.inner_text("#luFlag").lower())
        for i in ids[1:14]:
            pg.evaluate("(i)=>{location.hash='#a-'+i}",i); pg.wait_for_selector("#luFlag"); time.sleep(0.05)
        pg.evaluate("(i)=>{location.hash='#a-'+i}",ids[0]); pg.wait_for_selector("#luFlag"); time.sleep(.2)
        v("article relu : « Déjà lu »", "Déjà lu" in pg.inner_text("#luFlag"))
        pg.goto("http://127.0.0.1:8791/#"); pg.wait_for_selector(".card, .row",timeout=20000); time.sleep(.5)
        v("cartes : badge « Lu » avec date", pg.locator(".meta .lu").count()>=3 and "aujourd" in pg.locator(".meta .lu").first.inner_text())
        pg.goto("http://127.0.0.1:8791/#lus"); pg.wait_for_selector(".day-h",timeout=10000)
        v("historique : groupé par jour", pg.inner_text(".day-h").strip().lower().startswith("aujourd"))
        v("historique : ≥ 10 lignes", pg.locator(".row").count()>=10)
        time.sleep(1); pg.screenshot(path="/tmp/lu-hist.png")
        pg.goto("http://127.0.0.1:8791/#quiz"); pg.wait_for_selector("#qGo",timeout=10000); pg.click("#qGo")
        n=0; juste=0
        for k in range(10):
            pg.wait_for_selector(".q-opt",timeout=5000)
            if k==0: pg.screenshot(path="/tmp/quiz-q1.png")
            opts=pg.locator(".q-opt"); v("question %d : 3-4 réponses"%(k+1),3<=opts.count()<=4) if k<2 else None
            opts.nth(0).click(); pg.wait_for_selector("#qNext",timeout=3000)
            if k==0: pg.screenshot(path="/tmp/quiz-fb.png")
            pg.click("#qNext"); n+=1
            if pg.locator(".q-score").count(): break
        pg.wait_for_selector(".q-score",timeout=5000); v("score affiché",True); pg.screenshot(path="/tmp/quiz-fin.png")
        pg.click("#qAgain"); pg.wait_for_selector("#qGo"); v("rejouer",True)
        # --- moteur de mémorisation ---
        def serie():
            pg.click("#qGo"); ids=pg.evaluate("S.quiz.qs.map(q=>[q.id,q.a.id,q.q])")
            pg.evaluate("S.quiz=null"); pg.evaluate("viewQuiz()"); pg.wait_for_selector("#qGo"); return ids
        s1=serie()
        v("série : 8 questions", len(s1)==8)
        v("série : un article différent par question", len({x[1] for x in s1})==8)
        v("série : aucune formulation interdite", not any(("dans l'article" in x[2].lower() or "intitul" in x[2].lower() or "associé à" in x[2]) for x in s1))
        pg.evaluate("S.quiz={qs:[],i:0}; S.quiz=null"); pg.evaluate("localStorage.removeItem('moka.quiz.p'); QP._m=null")
        # une question ratée il y a 2 h doit revenir ; les autres, maîtrisées hier, ne reviennent pas
        r=pg.evaluate("""()=>{ const lus=S.articles.filter(a=>luDe(a.id)&&S.qbank[a.id]); const now=Date.now(); const P=QP.tout(); let rate=null;
          for(const a of lus) for(const q of S.qbank[a.id]){ P[q.i]=[now-864e5, 5, 3, 0]; }
          const a0=lus[0], q0=S.qbank[a0.id][0]; P[q0.i]=[now-72e5, 0, 1, 1]; QP.sauver(); return q0.i; }""")
        pg.evaluate("viewQuiz()"); pg.wait_for_selector("#qGo")
        ok=0
        for _ in range(5):
            ids=serie(); ok+= any(x[0]==r for x in ids)
        v("question ratée : revient à la série suivante", ok==5)
        pg.evaluate("QP._m=null; localStorage.removeItem('moka.quiz.p')")
        v("bouton tabbar Quiz présent", pg.locator('.tabbar [data-tab=quiz]').count()==1)
        v("aucune erreur JS", not errs)
        if errs: print(errs)
        b.close()
finally: srv.terminate()
raise SystemExit(0 if ok else 1)
