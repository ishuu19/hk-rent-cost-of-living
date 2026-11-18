import json, asyncio, requests
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg2 = await b.new_page()
        hdrs = {}

        def on_req(r):
            if "search/v2/properties" in r.url:
                hdrs.update(r.headers)
        pg2.on("request", on_req)
        await pg2.goto("https://www.midland.com.hk/en/list/rent", wait_until="networkidle", timeout=90000)
        print("MIDLAND HEADERS", {k: v[:60] for k, v in hdrs.items()})
        h = {k: v for k, v in hdrs.items() if not k.startswith(":")}
        r = requests.get("https://data.midland.com.hk/search/v2/properties?ad=true&hash=true&lang=en&currency=HKD&unit=feet&search_behavior=normal&tx_type=L&page=3&limit=100", headers=h, timeout=30)
        print("requests w/ token:", r.status_code, len(r.content), r.json().get("count") if r.ok else r.text[:200])
        if r.ok:
            print([x["serial_no"] for x in r.json()["result"][:3]], len(r.json()["result"]))

        pg = await b.new_page()
        reqs = []
        pg.on("request", lambda r: reqs.append(r.url) if r.resource_type in ("xhr", "fetch", "document") else None)
        await pg.goto("https://hk.centanet.com/findproperty/en/list/rent", wait_until="networkidle", timeout=90000)
        reqs.clear()
        nxt = await pg.evaluate("""() => {
          const els = Array.from(document.querySelectorAll('.el-pagination button, .el-pager li, [class*=pagination] *'));
          return els.slice(0,15).map(e => e.className + '|' + e.textContent.trim());
        }""")
        print(nxt)
        try:
            await pg.click(".el-pager li:nth-child(2)", timeout=10000)
            await pg.wait_for_timeout(4000)
            print("URL after click", pg.url)
            print("\n".join(u for u in reqs if "centanet" in u)[:3000])
            refs = await pg.evaluate("() => window.__NUXT__.state.rent.rentList.data.map(x=>x.refNo).slice(0,4)")
            print(refs)
        except Exception as e:
            print("click err", e)
        await b.close()

asyncio.run(main())
