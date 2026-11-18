import requests, io
import pandas as pd
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"}

for q in ["consumer price index meals", "average retail prices selected food", "consumer price index section", "crime", "rental index",
          "electricity tariff", "mtr station location", "district council boundaries"]:
    r = requests.get("https://data.gov.hk/en-data/api/3/action/package_search", params={"q": q, "rows": 6}, headers=UA, timeout=60)
    res = r.json()["result"]["results"]
    print("=== ", q)
    for p in res:
        print("  ", p["name"], "|", p["title"][:90], "|", (p["resources"][0]["url"] if p.get("resources") else "")[:120])

for t in ["130-06806", "130-06804", "130-06805", "130-06801", "110-06811", "110-02001"]:
    u = f"https://www.censtatd.gov.hk/en/web_table.html?id={t}&full_series=1&download_csv=1"
    r = requests.get(u, headers=UA, timeout=60)
    print("#####", t, r.status_code, r.headers.get("content-type"), len(r.content))
    print(r.content[:700].decode("utf-8-sig", "replace"))
