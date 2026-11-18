import requests, json
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"}

Q = ["rating valuation rental", "air quality monthly", "crime district", "LCSD facilities", "population density district",
     "household income district", "retail prices food", "price watch supermarket", "aqhi history", "noise", "parks district"]
for q in Q:
    r = requests.get("https://data.gov.hk/en-data/api/3/action/package_search", params={"q": q, "rows": 8}, headers=UA, timeout=60)
    try:
        res = r.json()["result"]["results"]
    except Exception:
        print(q, r.status_code, r.text[:200]); continue
    print("=== ", q, r.json()["result"]["count"])
    for p in res:
        fmts = sorted({x.get("format", "") for x in p.get("resources", [])})
        print("  ", p["name"], "|", p["title"][:80], "|", fmts, "|", (p["resources"][0]["url"] if p.get("resources") else "")[:110])
