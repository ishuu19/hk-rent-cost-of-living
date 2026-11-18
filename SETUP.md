# Running HK Home Finder on your machine

The scrapers can't run from Claude's cloud workspace, which blocks the rental sites. They run on a machine you control: a laptop that stays on, a home server, or a small VPS.

## 1. Install (once)
```bash
# Node.js 22.13 or newer (built-in node:sqlite without a flag; --env-file support)
node -v
cd hk-home-finder
npm install
# Only needed for sites that turn out to be JS-rendered (Midland, uhomes, Flatio are guesses):
npm i playwright && npx playwright install chromium
cp .env.example .env    # then edit SCRAPER_UA with your contact email
```

## 2. Google access (once)
1. In Google Cloud Console, create a project, enable the **Google Sheets API**, and create a **service account**. Download its JSON key to `secrets/service-account.json`.
2. Open the sheet **HK Home Finder v2** and **Share** it with the service account's `client_email` as **Editor**.
3. Test it: `node --env-file=.env src/jobs/rescore.js`. The Finder results should refresh.

## 3. Seed the Backend (once)
```bash
node --env-file=.env src/jobs/setupSheet.js
```
This imports the 5,305 copied rows from `Listings_History` into `data/homefinder.db`. It then fills Listings_Clean, Listings_New24h, District_Profile, Commute_Matrix and Lists, and re-scores the Finder.

## 4. Check each site before the first real scrape (Phase 1)
```bash
npm run probe                 # all 9 sites
npm run probe -- 28hse        # one site
```
This writes `docs/SITE_PROBES.md` and saves page 1 of each site to `test/fixtures/<site>/`. Each site gets one of these verdicts:
- **GO (html)**: cards were found. Spot-check the sample row, then set `verified: true` in `src/sites/sites.js`. **The daily job only scrapes sites marked `verified: true`** (or ones named with `--sites=`), so a guessed adapter can't wipe good data.
- **LIKELY JS-RENDERED**: set `mode: 'browser'` for that site and probe again.
- **CHECK SELECTORS**: open the saved HTML, then fix `listUrl` / `detailRe` for that site.
- **SKIP**: robots.txt disallows the page or the site blocked us. Leave the site off. Don't try to get around it.

## 5. Run daily (cron)
A site's **first** successful crawl only seeds it: rows without a posted date count as "new in 24h" from the second crawl on, because on the first crawl every row would look new.

```bash
mkdir -p logs
crontab -e        # paste ops/crontab.txt (fix the path if the project is not in $HOME/hk-home-finder)
```
- 06:00 HKT: `daily.js` scrapes, cleans, writes the Backend tabs and refreshes the Finder.
- Every minute: `rescore.js --poll` checks the Finder's **Run** box. When it's ticked, it re-scores and unticks it.
- 03:00 HKT: SQLite backup (keeps 30 copies). Set `BACKUP_CMD` to also copy them off the machine.

## 6. Everyday use
Fill the yellow cells in **Finder**, tick **Run**, and wait about a minute. The Finder shows the top 3 areas and up to 5 listings in each. The Notes line says when the budget forced a fallback.

## Commands
| Command | What it does |
|---|---|
| `npm test` | Unit tests (parsers, 24 h rule, extraction, robots) |
| `npm run demo` | Offline run on `data/raw_sheets/*.csv`; writes `out/result_sample.json` |
| `npm run probe` | Phase-1 site checks |
| `npm run daily -- --sites=ricacorp,28hse --dry-run` | Scrape selected sites without writing to the sheet |
| `npm run rescore` | Re-score the Finder now |
| `npm run setup-sheet` | Seed SQLite + Backend from Listings_History |
