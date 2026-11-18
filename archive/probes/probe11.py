import requests, json, collections
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9"}

t = requests.get("https://www.aqhi.gov.hk/epd/ddata/html/history/2025/202501_Eng.csv", headers=UA, timeout=60).text
print("AQHI", t[:700])

for u in ["https://www.lcsd.gov.hk/datagovhk/facility/facility-sp.json", "https://www.lcsd.gov.hk/datagovhk/facility/facility-hssp.json"]:
    r = requests.get(u, headers=UA, timeout=60)
    print("LCSD", u, r.status_code, len(r.content), r.text[:400].replace("\n", " "))

r = requests.get("https://data.gov.hk/en-data/api/3/action/package_search", params={"q": "lcsd parks playgrounds", "rows": 10}, headers=UA, timeout=60)
for p in r.json()["result"]["results"]:
    print("  ", p["name"], "|", p["title"][:70], "|", (p["resources"][0]["url"] if p.get("resources") else "")[:110])

pw = requests.get("https://online-price-watch.consumer.org.hk/opw/opendata/pricewatch.json", headers=UA, timeout=120).json()
print("PRICEWATCH items", len(pw))
print(collections.Counter(p["supermarketCode"] for x in pw for p in x["prices"]))
print(collections.Counter(x["cat1Name"]["en"] for x in pw).most_common(20))

for u in ["https://static.data.gov.hk/td/routes-fares-xml/ROUTE_BUS.xml", "https://static.data.gov.hk/td/routes-fares-xml/FARE_BUS.xml",
          "https://static.data.gov.hk/td/routes-fares-xml/ROUTE_GMB.xml"]:
    r = requests.get(u, headers=UA, timeout=120, stream=True)
    head = next(r.iter_content(1500)).decode("utf-8", "replace")
    print("TD", u, r.status_code, r.headers.get("content-length"), head[:900])
    r.close()

for u in ["https://www.openrice.com/api/v2/search?uiLang=en&uiCity=hongkong&startAt=0&rows=20&pageToken=",
          "https://www.openrice.com/en/hongkong/restaurants?districtId=2008"]:
    try:
        r = requests.get(u, headers=UA, timeout=45)
        print("OPENRICE", u, r.status_code, len(r.content), r.text[:300].replace("\n", " "))
    except Exception as e:
        print("OPENRICE ERR", u, e)
