import json, asyncio
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page()
        await pg.goto("https://hk.centanet.com/findproperty/en/list/rent", wait_until="domcontentloaded", timeout=90000)
        state = await pg.evaluate("() => JSON.stringify(window.__NUXT__)")
        open("centaline_state.json", "w", encoding="utf-8").write(state)
        d = json.loads(state)

        def walk(o, path="", depth=0):
            if depth > 8:
                return
            if isinstance(o, dict):
                for k, v in o.items():
                    if isinstance(v, list) and len(v) >= 10 and isinstance(v[0], dict) and "refNo" in json.dumps(v[0]):
                        print("CENTA LIST", path + "/" + k, len(v))
                    walk(v, path + "/" + k, depth + 1)
            elif isinstance(o, list):
                for i, v in enumerate(o[:3]):
                    walk(v, f"{path}[{i}]", depth + 1)
        walk(d)
        # find total count
        s = json.dumps(d)
        for key in ["totalCount", "total", "count\""]:
            i = s.find(key)
            print(key, s[i:i + 80])

        api = []
        pg2 = await b.new_page()
        pg2.on("response", lambda r: api.append((r.url, r.status, r.headers.get("content-type", ""))) if r.request.resource_type in ("xhr", "fetch") else None)
        await pg2.goto("https://en.midland.com.hk/find-property/hong-kong-rent", wait_until="networkidle", timeout=90000)
        for a in api:
            print("MIDLAND XHR", a)
        await b.close()

asyncio.run(main())
