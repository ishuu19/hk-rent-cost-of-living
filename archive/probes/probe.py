import requests

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9"}

URLS = {
    "rvd_1.3M": "https://www.rvd.gov.hk/datagovhk/1.3M.csv",
    "rvd_2.1": "https://www.rvd.gov.hk/datagovhk/2.1.csv",
    "csd_api": "https://www.censtatd.gov.hk/api/get.php?id=510-60001&lang=en&param=N4KABGBEDGBukC4yQDQgMYH0CmAPAdnAEYpRwCGANgK7YDOCUAvgLpA",
    "mtr_fares": "https://opendata.mtr.com.hk/data/mtr_lines_fares.csv",
    "mtr_stations": "https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv",
    "td_routes": "https://static.data.gov.hk/td/routes-fares-geojson/JSON_BUS.json",
    "kmb_route": "https://data.etabus.gov.hk/v1/transport/kmb/route/",
    "epd_aqhi": "https://www.aqhi.gov.hk/epd/ddata/html/out/aqhi_ind_rss_Eng.xml",
    "28hse_rent": "https://www.28hse.com/en/rent",
    "28hse_rent_shatin": "https://www.28hse.com/en/rent/a3/dg15",
    "spacious": "https://www.spacious.hk/en/hong-kong/for-rent",
    "centaline": "https://hk.centanet.com/findproperty/en/list/rent",
    "midland": "https://en.midland.com.hk/find-property/hong-kong-rent",
    "squarefoot": "https://www.squarefoot.com.hk/en/rent/",
    "openrice": "https://www.openrice.com/en/hongkong/restaurants",
    "consumer_council_price": "https://online-price-watch.consumer.org.hk/opw/opendata/pricewatch_en.json",
    "wellcome": "https://www.wellcome.com.hk/en",
    "pns": "https://www.pns.hk/en/",
}

for k, u in URLS.items():
    try:
        r = requests.get(u, headers=UA, timeout=30)
        print(f"{k:24s} {r.status_code} {len(r.content):>9d} {r.headers.get('content-type','')[:40]}  {r.text[:120]!r}")
    except Exception as e:
        print(f"{k:24s} ERR {type(e).__name__}: {str(e)[:100]}")
