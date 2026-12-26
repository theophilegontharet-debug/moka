"""Fabrique des articles Moka complets (même structure que les relèves précédentes) à partir de champs rédigés à la main.
Chaque article : une date de PUBLICATION de la source (jamais la date d'ajout), des sources citées, des inconnues explicites."""
import re, json, unicodedata, datetime
MOIS = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"]
def slug(t):
    s = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")
def label(d):
    y, m, j = map(int, d.split("-")); return ("1er" if j == 1 else str(j)) + f" {MOIS[m-1]} {y}"
def S(name, date, web, label_="Article d'origine"):
    return {"name": name, "date": date, "web": web, "web_label": label_, "pub": 1}
def A(cat, date, title, dek, brief, paras, figs, why, unk, srcs, tags, ents, explain, ctx, pts, ptwhy, cover, score=62, kind="actu", verif="rapporte", event=None, limits=None, quiz=None):
    assert quiz is None or 3 <= len(quiz) <= 5, "3 à 5 questions de quiz par article (ou quiz=None pour une exemption explicite)"
    sid = [f"s{i+1}" for i in range(len(srcs))]
    body = [{"h": None, "p": p} for p in paras]
    return {
      "_quiz": quiz,
      "id": (slug(title)[:62].rstrip("-") + "-" + date.replace("-", "")), "category": cat, "kind": kind, "score": score, "origin": "claude-session",
      "collected_at": "2026-12-26T11:00:00.000Z", "published_date": date, "event_date": event or date, "event_label": label(event or date),
      "title": title, "dek": dek, "brief": brief, "body": body,
      "figures": [{"v": v, "l": l, "n": n} for (v, l, n) in figs],
      "moka_context": ctx, "why": why, "unknowns": unk, "verification": verif,
      "sources": srcs, "related": [], "tags": tags, "entities": ents, "cover": {"big": cover[0], "small": cover[1]},
      "explain": [{"q": q, "a": a} for (q, a) in explain], "timeline": [], "chart": None, "items": [], "disclosure": None,
      "formats": {
        "express": {"points": pts, "why": ptwhy, "figures": list(range(min(3, len(figs))))},
        "approfondir": {"status": "ok",
          "sections": [{"h": "Ce qui a été annoncé", "refs": sid[:1], "p": paras}],
          "limits": (limits or []) + unk,
          "sources": [{"id": sid[i], "name": s["name"], "url": s["web"], "date": s["date"]} for i, s in enumerate(srcs)],
          "note": f"Décryptage d'environ {max(2, round(sum(len(p.split()) for p in paras)/200)+2)} minutes de lecture, établi à partir de {len(srcs)} source{'s' if len(srcs)>1 else ''}."}}}
def ecrire(path, arts):
    ids = [a["id"] for a in arts]; assert len(ids) == len(set(ids)), "identifiants en double"
    for a in arts:
        assert a["published_date"] <= "2026-12-26", a["id"]; assert len(a["formats"]["express"]["points"]) == 3, a["id"]
        assert a["sources"] and all(s["web"].startswith("https://") for s in a["sources"]), a["id"]
    import pathlib, os
    qd = pathlib.Path(path).resolve().parent / "quiz"; qd.mkdir(exist_ok=True); bank = {}
    for a in arts:
        q = a.pop("_quiz", None)
        if q: bank[a["id"]] = [{"q": x[0], "o": x[1], "e": x[2], "d": x[3]} for x in q]
    json.dump(arts, open(path, "w"), ensure_ascii=False, indent=1); print(path, len(arts), "articles")
    if bank:
        json.dump(bank, open(qd / ("auto-" + pathlib.Path(path).stem.replace("auto-", "") + ".json"), "w"), ensure_ascii=False, indent=1)
        print("quiz :", sum(len(v) for v in bank.values()), "questions"); os.system(f"python3 {pathlib.Path(__file__).resolve().parents[1] / 'quiz/valider.py'}")
