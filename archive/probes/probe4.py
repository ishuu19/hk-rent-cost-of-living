import json, requests
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
      "Accept": "application/json", "Origin": "https://en.midland.com.hk", "Referer": "https://en.midland.com.hk/"}

print(requests.get("https://data.midland.com.hk/robots.txt", headers=UA, timeout=30).text[:300])
r = requests.get("https://data.midland.com.hk/search/v2/properties?ad=true&hash=true&lang=en&currency=HKD&unit=feet&search_behavior=normal&tx_type=L&page=1&limit=24", headers=UA, timeout=30)
print(r.status_code, r.text[:300])
d = r.json()
print({k: (v if not isinstance(v, (list, dict)) else type(v).__name__) for k, v in d.items()})
first = d["result"][0] if "result" in d else None
print(json.dumps(first, ensure_ascii=False)[:3500])

st = json.load(open("centaline_state.json", encoding="utf-8"))
rl = st["state"]["rent"]["rentList"]
print({k: (v if not isinstance(v, (list, dict)) else type(v).__name__) for k, v in rl.items()})
print(json.dumps(rl["data"][0], ensure_ascii=False)[:4000])
