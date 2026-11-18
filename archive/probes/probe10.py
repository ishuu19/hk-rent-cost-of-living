import asyncio
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(accept_downloads=True)
        pg = await ctx.new_page()
        reqs = []
        pg.on("request", lambda r: reqs.append((r.method, r.url, r.post_data)) if r.resource_type in ("xhr", "fetch", "document") else None)
        dl = []
        pg.on("download", lambda d: dl.append(d))
        try:
            await pg.goto("https://www.censtatd.gov.hk/en/wbr.html?ecode=B10600012026MM09&download_excel=1", wait_until="networkidle", timeout=60000)
        except Exception as e:
            print("goto", e)
        await pg.wait_for_timeout(5000)
        for r in reqs:
            print(r[0], r[1][:200], (r[2] or "")[:200])
        for d in dl:
            print("DOWNLOAD", d.url, d.suggested_filename)
            await d.save_as("raw/" + d.suggested_filename)
        await b.close()

asyncio.run(main())
