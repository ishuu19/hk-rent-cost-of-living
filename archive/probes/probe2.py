import re, requests
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9"}

for u in ["https://hk.centanet.com/robots.txt", "https://en.midland.com.hk/robots.txt",
          "https://online-price-watch.consumer.org.hk/opw/opendata/pricewatch.json",
          "https://data.gov.hk/en-data/dataset/cc-pricewatch-pricewatch"]:
    r = requests.get(u, headers=UA, timeout=60)
    print("=====", u, r.status_code, len(r.content))
    print(r.text[:1500])

r = requests.get("https://hk.centanet.com/findproperty/en/list/rent", headers=UA, timeout=60)
open("centaline.html", "w", encoding="utf-8").write(r.text)
r = requests.get("https://en.midland.com.hk/find-property/hong-kong-rent", headers=UA, timeout=60)
open("midland.html", "w", encoding="utf-8").write(r.text)
