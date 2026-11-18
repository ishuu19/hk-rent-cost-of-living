import json, asyncio, base64
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context()
        pg = await ctx.new_page()
        log = []

        async def on_resp(r):
            try:
                if r.request.resource_type in ("xhr", "fetch", "document"):
                    body = await r.text()
                    if "eyJhbGci" in body:
                        log.append(("BODY", r.request.method, r.url, body[:300]))
                sc = r.headers.get("set-cookie", "")
                if "eyJ" in sc or "token" in sc.lower():
                    log.append(("COOKIE", r.url, sc[:300]))
            except Exception:
                pass
        pg.on("response", on_resp)
        await pg.goto("https://www.midland.com.hk/en/list/rent", wait_until="networkidle", timeout=90000)
        for l in log:
            print(l)
        for c in await ctx.cookies():
            if "eyJ" in c["value"] or "token" in c["name"].lower():
                print("CK", c["name"], c["domain"], c["value"][:80])
                tok = c["value"]
        ls = await pg.evaluate("() => JSON.stringify(Object.keys(localStorage).map(k=>[k, localStorage[k].slice(0,80)]))")
        print("LS", ls)
        await b.close()

asyncio.run(main())
