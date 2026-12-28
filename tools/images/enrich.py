"""Enrichissement automatique des photos des nouveaux articles (sans photo) de Moka.

    python3 tools/images/enrich.py            # tous les articles sans photo
    python3 tools/images/enrich.py <article>  # un seul article

Sources, par ordre de préférence : Wikimedia Commons (sans clé), puis, si la clé est présente dans les
secrets GitHub, Unsplash, Pexels, Pixabay, Openverse et Flickr. Aucune clé n'est jamais écrite dans le dépôt ni
exposée au navigateur : elles viennent des variables d'environnement.
    UNSPLASH_ACCESS_KEY, PEXELS_API_KEY, PIXABAY_API_KEY, OPENVERSE_CLIENT_ID + OPENVERSE_CLIENT_SECRET, FLICKR_API_KEY

Règles : licence libre uniquement (CC0, domaine public, CC BY, CC BY-SA ; licences propres d'Unsplash, Pexels et Pixabay,
qui autorisent l'usage éditorial gratuit) ; largeur ≥ 1 200 px ; format paysage ; la requête vient des entités de
l'article (sujet), puis du lieu ou du secteur (illustration « contexte »). Chaque photo ajoutée est listée dans
data/photos-a-verifier.json pour contrôle visuel ; aucun visage de personne privée n'est recherché.
STATUT : les fournisseurs à clé n'ont pas pu être testés depuis le bac à sable (aucune clé disponible) ; Commons l'est.
"""
import io, json, os, pathlib, re, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageOps

root = pathlib.Path(__file__).resolve().parents[2]
UA = "MokaBot/1.0 (https://github.com/theophilegontharet-debug/moka; low volume)"
E = os.environ.get

def jget(url, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)

def bget(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=60) as r: return r.read()

def unsplash(q):
    if not E("UNSPLASH_ACCESS_KEY"): return []
    j = jget("https://api.unsplash.com/search/photos?" + urllib.parse.urlencode({"query": q, "per_page": 6, "orientation": "landscape", "content_filter": "high"}),
             {"Authorization": "Client-ID " + E("UNSPLASH_ACCESS_KEY")})
    return [dict(site="Unsplash", url=x["urls"]["regular"], page=x["links"]["html"], w=x["width"], h=x["height"], author=x["user"]["name"],
                 lic="Licence Unsplash", lic_url="https://unsplash.com/license", text=(x.get("alt_description") or "") + " " + (x.get("description") or "")) for x in j.get("results", [])]

def pexels(q):
    if not E("PEXELS_API_KEY"): return []
    j = jget("https://api.pexels.com/v1/search?" + urllib.parse.urlencode({"query": q, "per_page": 6, "orientation": "landscape"}), {"Authorization": E("PEXELS_API_KEY")})
    return [dict(site="Pexels", url=x["src"]["large2x"], page=x["url"], w=x["width"], h=x["height"], author=x["photographer"],
                 lic="Licence Pexels", lic_url="https://www.pexels.com/license/", text=x.get("alt") or "") for x in j.get("photos", [])]

def pixabay(q):
    if not E("PIXABAY_API_KEY"): return []
    j = jget("https://pixabay.com/api/?" + urllib.parse.urlencode({"key": E("PIXABAY_API_KEY"), "q": q, "image_type": "photo", "orientation": "horizontal", "per_page": 6, "safesearch": "true"}))
    return [dict(site="Pixabay", url=x["largeImageURL"], page=x["pageURL"], w=x["imageWidth"], h=x["imageHeight"], author=x["user"],
                 lic="Licence Pixabay", lic_url="https://pixabay.com/service/license-summary/", text=x.get("tags") or "") for x in j.get("hits", [])]

def openverse(q):
    if not (E("OPENVERSE_CLIENT_ID") and E("OPENVERSE_CLIENT_SECRET")): return []
    body = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": E("OPENVERSE_CLIENT_ID"), "client_secret": E("OPENVERSE_CLIENT_SECRET")}).encode()
    tok = json.load(urllib.request.urlopen(urllib.request.Request("https://api.openverse.org/v1/auth_tokens/token/", data=body, headers={"User-Agent": UA}), timeout=30))["access_token"]
    j = jget("https://api.openverse.org/v1/images/?" + urllib.parse.urlencode({"q": q, "license": "cc0,pdm,by,by-sa", "page_size": 8, "aspect_ratio": "wide"}), {"Authorization": "Bearer " + tok})
    return [dict(site=x.get("source") or "Openverse", url=x["url"], page=x.get("foreign_landing_url") or x["url"], w=x.get("width") or 0, h=x.get("height") or 0,
                 author=x.get("creator") or "", lic=("CC " + x["license"].upper() + " " + (x.get("license_version") or "")).strip() if x["license"] not in ("cc0", "pdm") else ("CC0" if x["license"] == "cc0" else "Domaine public"),
                 lic_url=x.get("license_url") or "", text=(x.get("title") or "") + " " + " ".join(t["name"] for t in x.get("tags", []))) for x in j.get("results", [])]

def flickr(q):
    if not E("FLICKR_API_KEY"): return []
    j = jget("https://www.flickr.com/services/rest/?" + urllib.parse.urlencode({"method": "flickr.photos.search", "api_key": E("FLICKR_API_KEY"), "text": q, "license": "4,5,9,10",
             "extras": "url_l,owner_name,license,o_dims", "per_page": 8, "content_type": 1, "format": "json", "nojsoncallback": 1, "sort": "relevance"}))
    lic = {"4": "CC BY 2.0", "5": "CC BY-SA 2.0", "9": "CC0", "10": "Domaine public"}
    return [dict(site="Flickr", url=x["url_l"], page=f"https://www.flickr.com/photos/{x['owner']}/{x['id']}", w=int(x.get("width_l") or 0), h=int(x.get("height_l") or 0), author=x.get("ownername", ""),
                 lic=lic[str(x["license"])], lic_url="", text=x.get("title") or "") for x in j.get("photos", {}).get("photo", []) if x.get("url_l")]

def commons(q):
    sys.path.insert(0, str(root / "tools/images")); import commons as c
    return [dict(site="Wikimedia Commons", url=x["thumb"], page=x["page"], w=x["w"], h=x["h"], author=x["artist"], lic=x["lic"], lic_url=x["lic_url"],
                 text=x["title"] + " " + (x.get("desc") or "")) for x in c.search(q, 8) if x["ok"] and not x["restrictions"]]

PROVIDERS = [commons, unsplash, pexels, pixabay, openverse, flickr]
OKLIC = re.compile(r"^(CC0|Domaine public|Public domain|PD|CC BY(-SA)? [0-9.]+|Licence (Unsplash|Pexels|Pixabay))", re.I)
STOP = set("le la les de du des un une et en au aux pour sur dans par avec son sa ses l d a qui que ce cette m md millions milliards dollars euros".split())

def words(s): return {w for w in re.findall(r"[a-zà-ÿ]{4,}", s.lower()) if w not in STOP}

ORG = re.compile(r"(capital|partners|group|groupe|bank|banque|fund|fonds|ventures|africa|afrique|holding|energy|power|solar|labs|tech|finance|invest)", re.I)

def personne(e):   # deux mots capitalisés sans mot d'organisation : probablement une personne, on ne cherche jamais son portrait
    m = e.split(); return len(m) in (2, 3) and all(w[:1].isupper() and w.isalpha() for w in m) and not ORG.search(e)

def queries(a):
    ents = [e for e in (e if isinstance(e, str) else e.get("name", "") for e in (a.get("entities") or [])) if e and not personne(e)][:3]
    return [(q, "photo") for q in ents if q] + [(t, "contexte") for t in (a.get("tags") or [])[:2]]

def save(a, c, kind, caption):
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(bget(c["url"])))).convert("RGB"); W, H = im.size; r = W / H
    if r > 2.0: nw = H * 2; x = (W - nw) // 2; im = im.crop((x, 0, x + nw, H))
    if im.width > 1400: im = im.resize((1400, round(im.height * 1400 / im.width)), Image.LANCZOS)
    name = re.sub(r"[^a-z0-9]+", "-", a["id"].lower())[:50].strip("-")
    (root / "photos").mkdir(exist_ok=True); im.save(root / f"photos/{name}.jpg", "JPEG", quality=80, optimize=True, progressive=True)
    free = c["lic"].startswith("Licence") or c["lic"].startswith("CC0") or c["lic"] == "Domaine public"
    return {"src": f"photos/{name}.jpg", "kind": kind, "subject": "sujet" if kind == "photo" else "contexte", "caption": caption, "alt": caption,
            "title": c["text"][:80].strip(), "credit": c["author"][:60], "author": c["author"], "license": c["lic"], "license_url": c["lic_url"],
            "attribution": "Aucune obligation ; crédit indiqué par courtoisie." if free else "Citer l'auteur, la licence et la source, et indiquer les modifications.",
            "modifications": "redimensionnée", "source_url": c["page"], "source_site": c["site"], "width": im.width, "height": im.height,
            "added_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}

def main():
    P = json.loads((root / "data/photos.json").read_text()); arts = {}
    for f in sorted((root / "data").glob("auto-*.json")) + [root / "data/articles.json"]:
        if f.exists():
            d = json.loads(f.read_text()); arts.update({x["id"]: x for x in (d if isinstance(d, list) else d.get("articles", []))})
    todo = [a for i, a in arts.items() if i not in P and (len(sys.argv) < 2 or sys.argv[1] == i)]
    review = json.loads((root / "data/photos-a-verifier.json").read_text()) if (root / "data/photos-a-verifier.json").exists() else []
    t0 = time.time(); budget = float(E("ENRICH_MAX_SECONDS") or 0)
    for a in todo:
        if budget and time.time() - t0 > budget: print("temps imparti atteint : le reste sera traité au prochain passage"); break
        need = words(a["title"] + " " + " ".join(a.get("tags") or []))
        done = False
        for q, kind in queries(a):
            for prov in PROVIDERS:
                try: cs = prov(q)
                except Exception as e: print(f"  {prov.__name__} : {str(e)[:80]}"); continue
                for c in cs:
                    if not (OKLIC.match(c["lic"]) and c["w"] >= 1200 and c["w"] >= c["h"] * 1.2): continue
                    if not (words(c["text"]) & (words(q) | need)): continue          # le texte de la photo doit recouper le sujet
                    P[a["id"]] = save(a, c, kind, (c["text"][:90] or q).strip()); review.append({"article": a["id"], "source": c["page"], "requete": q})
                    print("✓", a["id"][:50], c["site"], c["lic"]); done = True; break
                if done: break
            if done: break
        if not done: print("–", a["id"][:50], ": aucune photo satisfaisante (illustration Moka conservée)")
        (root / "data/photos.json").write_text(json.dumps(P, ensure_ascii=False, indent=1))
        (root / "data/photos-a-verifier.json").write_text(json.dumps(review, ensure_ascii=False, indent=1))
main()
