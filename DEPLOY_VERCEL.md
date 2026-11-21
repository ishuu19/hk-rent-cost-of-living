# Deploy on Vercel (automatic daily scraping + Telegram alerts)

## How it runs
| When (HKT) | Vercel cron | What happens |
|---|---|---|
| ~03:00–03:25 | `/api/cron/scrape/midland-1of2`, `midland-2of2`, `centaline-1of2`, `centaline-2of2`, `ricacorp`, `youhouse` | Scrapes one site or half of one (each call < 5 min), stores it in Neon Postgres, sends Telegram alerts on problems |
| ~05:00 | `/api/cron/finalize` | De-duplicates, marks "new in 24h", rebuilds District_Profile, writes the Backend tabs, re-scores the Finder, sends a daily summary |
| any time | `/api/rescore?key=…` (the Finder's **Recalculate** link) | Re-scores the Finder from the current inputs |

On the free Hobby plan, cron jobs run **once a day** (**TO VERIFY**: sources disagree on whether Hobby allows 2 or 100 cron jobs per project. If Vercel rejects the 10 crons in `vercel.json`, keep only `/api/cron/finalize`, and call each `/api/cron/scrape/<site>?key=<ADMIN_KEY>` from a free external scheduler such as cron-job.org), and each run can start up to about an hour after its scheduled time. That's why the scrapes and the finalize step are two hours apart. A function call can run for up to 300 s.

## Which sites are scraped
| Site | Status | How |
|---|---|---|
| Midland | **on** | Public JSON search feed behind midland.com.hk/en/list/rent, using the guest token in its own page (the method that worked in `hk-rent-cost-of-living`). Gives lat/lon and an update date. |
| Centaline | **on** | The normal list page per neighbourhood (149 neighbourhoods, newest 24 each). Never `/centanetapi/api/` (disallowed by robots.txt). |
| Ricacorp, YouHouse | off until probed | Run `/api/admin/probe` and set `verified: true` if it says GO |
| 28Hse, Squarefoot, Spacious | **you collect them** | They refuse automated requests (28Hse returns 403, the other two show a Cloudflare check), so the scraper never requests them. Instead, open `https://<app>.vercel.app/collect.html`, install the **Send to Finder** bookmark once, browse those sites yourself, and click the bookmark on each results page. It sends the cards on your screen to Neon, and they flow into the Backend and Finder like any other source. |
| uhomes, Flatio | not on Vercel | Need a headless browser |

## What the Telegram alerts tell you
- ⛔ **Site blocked us** (CAPTCHA page, 403 or 429): the scraper **skips** that site for the day and sends you its link, so you can browse it yourself. It never tries to solve or get around a CAPTCHA. If a site keeps blocking, drop it or ask the site for permission or a feed.
- ❌ **Scrape failed** (network, timeout, crash).
- ⚠️ **0 listings** or **far fewer than usual**: the site's layout probably changed. Run the probe for that site.
- 🏠 **Daily summary**: listings per site, active listings, new in 24h, and the Finder's top areas.

## Setup (about 20 minutes, once)
1. **Code on GitHub.** Connect GitHub to Claude with this link: https://claude.ai/customize/connectors?auth_start=github . Then create an empty **private** repo, and Claude pushes this project to it. Or upload the files yourself.
2. **Vercel → Add New → Project → Import** that repo. The framework preset is "Other", with no build command.
3. **Database:** in the Vercel project, go to Storage → Create → **Neon** (free). This adds `DATABASE_URL` automatically.
4. **Telegram bot:** in Telegram, message **@BotFather** → `/newbot` → copy the token. Send your new bot any message, then open
   `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `"chat":{"id": …}`.
5. **Environment variables** (Project → Settings → Environment Variables):

   | Name | Value |
   |---|---|
   | `SHEETS_RELAY_URL` + `SHEETS_RELAY_KEY` | **Easiest:** the Apps Script relay (`apps-script/Relay.gs`) installed in the sheet. No Google Cloud needed. See "Sheet access" below. |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | Alternative to the relay: the whole service-account key JSON (share the sheet with its `client_email` as Editor) |
   | `SHEET_ID` | `1HaD1TKymcWaBkZpvP46HO8Ay1DHqHIKWZc_0euifz0I` |
   | `CRON_SECRET` | any long random string. Vercel sends it with each cron call |
   | `ADMIN_KEY` | another long random string, for the admin links below |
   | `RESCORE_KEY` | another random string, for the Finder's Recalculate link |
   | `INGEST_KEY` | another random string; you enter it once on `/collect.html` for the Send to Finder bookmark |
   | `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | from step 4 |
   | `SCRAPER_UA` | `HKHomeFinderBot/0.1 (contact: your@email)` |

6. **Redeploy**, then open these links in your browser, in order:
   - `https://<app>.vercel.app/api/admin/telegram-test?key=<ADMIN_KEY>`: you should get a Telegram message.
   - `https://<app>.vercel.app/api/admin/setup?key=<ADMIN_KEY>`: imports the 5,305 copied listings and fills the Backend tabs and Finder (about 1–2 min).
   - `https://<app>.vercel.app/api/admin/probe?key=<ADMIN_KEY>&site=ricacorp` (then `28hse`, `centaline`, `spacious`, `squarefoot`, `youhouse`, and for reference `midland`, `uhomes`, `flatio`). This shows what Vercel's network sees for each site.
7. For each site whose probe says **GO**, set `verified: true` in `src/sites/sites.js` and push. Only verified sites are scraped. Send Claude the probe output for any site that says NO CARDS, and Claude will fix its settings.
8. In the Finder, put the Recalculate link in **D19**: `https://<app>.vercel.app/api/rescore?key=<RESCORE_KEY>`. The B19 checkbox only works with the local setup (`SETUP.md`).

## Known limits
- Sites marked `mode: 'browser'` (Midland, uhomes and Flatio are guesses) need a headless browser, and this setup doesn't run one. They're skipped with an info alert. If the probe shows they work as plain HTML, switch them to `mode: 'html'`.
- Vercel runs from datacenter IP addresses, which some property sites block. Those sites show up as ⛔ alerts. Running the local version from your own machine is the fallback (see `SETUP.md`).
- Anyone with access to the sheet can see the Recalculate key. It can only trigger a re-score.

## Sheet access without Google Cloud (relay)
"Anyone with the link can edit" doesn't let a server write. Google's API needs sign-in for every write. The relay is a small script inside the sheet that writes for the app, and only when it gets the secret key.
1. Open the sheet → **Extensions → Apps Script**. Delete the sample code and paste `Relay.gs` (the copy Claude sent you, with `RELAY_KEY` filled in).
2. **Deploy → New deployment → Select type: Web app**. Execute as: **Me**. Who has access: **Anyone**. Click **Deploy**, then approve the permissions.
3. Copy the **Web app URL** (ends in `/exec`) into Vercel as `SHEETS_RELAY_URL`, then redeploy.

## Commute check (Finder COMMUTE section)

Fill in the Finder: school (B7), work (B8), commute mode (B17), time to go to work (B18), time to go to school (B19), and the 3 top area names (B24:B26). The app asks the Google Routes API for transit routes and fills the COMMUTE blocks: WORK to HOME and SCHOOL to HOME (row 1, 2, 3 = area 1, 2, 3) and the 3 fastest WORK to SCHOOL routes. 9 results.

1. In Google Cloud, enable the **Routes API** and create an API key restricted to the Routes API (billing must be on).
2. In Vercel, add `GOOGLE_MAPS_API_KEY` and `COMMUTE_KEY` (any random string). Redeploy.
3. Auto-run: paste `apps-script/CommuteAuto.gs` as a new Apps Script file, edit the two PASTE_ lines (COMMUTE_KEY and the Vercel bypass token), run `installCommuteAuto()` once. It then runs whenever the watched Finder cells change.
4. It also runs in the daily `/api/cron/finalize` when `GOOGLE_MAPS_API_KEY` is set.

Time in B18 is the departure time for trips that start at work; B19 for trips that start at school (next weekday, Hong Kong time). Each run makes 7 Routes API requests.

## The website (public/index.html)

Open the Vercel URL. The page (`public/index.html`, `styles.css`, `app.js`, no build step) calls `POST /api/finder`, which runs the same scorer as the repo (`src/score/score.js`) over the live listings in Neon and the reference tabs in the Sheet, and returns the top 3 areas, listings, trends and the statistical checks (`src/web/stats.js`). Live transit times use `GOOGLE_MAPS_API_KEY` (8 searches per IP per hour, results cached 6 hours). The old operations page is `/ops.html`.

Vercel Deployment Protection must be off for the production URL (Settings, Deployment Protection) or visitors will be asked to log in to Vercel. Apps Script calls keep working either way when they send the bypass header.
