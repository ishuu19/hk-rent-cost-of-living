import json, asyncio
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        await pg.goto("https://hk.centanet.com/findproperty/en/list/rent", wait_until="domcontentloaded", timeout=90000)
        hrefs = await pg.evaluate("() => Array.from(document.querySelectorAll('a')).map(a=>a.href).filter(h=>/page|pageindex|list\\/rent/i.test(h)).slice(0,60)")
        print("\n".join(sorted(set(hrefs))))
        for u in ["https://hk.centanet.com/findproperty/en/list/rent?pageindex=2",
                  "https://hk.centanet.com/findproperty/en/list/rent?page=2"]:
            await pg.goto(u, wait_until="domcontentloaded", timeout=90000)
            refs = await pg.evaluate("() => window.__NUXT__.state.rent.rentList.data.map(x=>x.refNo).slice(0,4)")
            print(u, refs)

        got = []
        pg2 = await b.new_page()

        async def on_resp(r):
            if "search/v2/properties" in r.url:
                try:
                    got.append((r.url, await r.json()))
                except Exception as e:
                    print("ERR", e)
        pg2.on("response", on_resp)
        await pg2.goto("https://www.midland.com.hk/en/list/rent", wait_until="networkidle", timeout=90000)
        for u, d in got:
            print("MIDLAND", u)
            print({k: (v if not isinstance(v, (list, dict)) else type(v).__name__) for k, v in d.items()})
            items = d.get("result") or d.get("data") or []
            if items:
                print(json.dumps(items[0], ensure_ascii=False)[:3500])
        hrefs = await pg2.evaluate("() => Array.from(document.querySelectorAll('a')).map(a=>a.href).filter(h=>/page=/i.test(h)).slice(0,20)")
        print(hrefs)
        await b.close()

asyncio.run(main())
