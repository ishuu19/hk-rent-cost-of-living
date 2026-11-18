# HK Home Finder — Daily Rental Scraper + Personal Area & Listing Recommender

> **Status:** Plan v1 (2026-11-18). Built fresh: none of the old Apps Script, old `Backend` tab or old `ARRAYFORMULA` scoring is reused. The government reference tabs in the existing sheet are used **only as raw input data**.
>
> **Interpretation of the ask:** every 24 h, collect new rental listings from 9 sites → clean and merge them → derive analysis tables in a **Backend** sheet → for whoever fills the **Finder** sheet, show the **top 3 areas** and the **top 5 listings in each area (15 total)**. Finder shows results only. All logic lives in the code and the Backend.

> **Status (2026-11-18, build 1):** the new sheet **HK Home Finder v2** holds a full copy of the old sheet, plus new Backend tabs and a new Finder. Code is in `src/` and has 18 passing tests (build 2 adds the Vercel deployment: Neon, Telegram alerts and the Recalculate link). The Finder shows a sample run for "Sample user" built from the 5,305 copied listings. **Live scraping hasn't run yet.** The build workspace can't reach the sites, so the scrapers run on your machine (see `SETUP.md`). Every site adapter is still TO VERIFY with `npm run probe`.
>
> Changes vs this plan, found while building: a new `bedspace` type (bed spaces, dorm beds and capsules) is excluded from results; "living room" or "helper room" no longer makes a whole flat count as a room; a match on another site only collapses duplicates and never cancels "new in 24h" (big estates have many identical units); an unreadable robots.txt means skip the site for that run.

---

## 1. What combines into what (the big picture)

```
            ┌───────────────────── DAILY (06:00 HKT) ─────────────────────┐
            │                                                               │
 9 sites ──►│ 1. SCRAPE      per-site adapters  →  raw_listings (JSON/HTML hash)
            │ 2. NORMALISE   one unified schema →  listings (SQLite, source of truth)
            │ 3. CLEAN       parse/convert/flag →  quality_flags, listing_type
            │ 4. DEDUPE      within + cross-site → canonical_id
            │ 5. ENRICH      district, neighbourhood, lat/lon, commute zone
            │ 6. PUBLISH     → Google Sheet  "Backend" tabs (Listings_Clean, New_24h…)
            └───────────────────────────────────────────────────────────────┘
                                         │
 Gov reference data (monthly/yearly) ────┤  RVD rents, AQHI, income, density,
 (existing sheet tabs = raw inputs)      │  food basket, LCSD facilities, crime,
                                         ▼  education, rent-to-income
                         Backend: District_Profile (18 rows)  +  Commute_Matrix
                                         │
                Finder inputs ──────────►│ 7. SCORE  hard filters → area score → listing score
                                         ▼
                         Finder: Top 3 areas  +  Top 5 listings × 3 areas
```

| Layer | Lives in | Who writes it | Who reads it |
|---|---|---|---|
| Raw page snapshots | `data/raw/<site>/<date>/` (gzip, 14-day retention) | Scrapers | Parser tests, debugging |
| `listings` (all history) | `data/homefinder.db` (SQLite) | Pipeline | Everything |
| Backend tabs | Google Sheet | Pipeline (Sheets API) | Analysts, Finder dropdowns |
| Finder results | Google Sheet | Scorer (Sheets API) | End user |

**Why the Sheet isn't the database:** Google Sheets slows down past ~50k rows and has no real upserts or indexes. Concurrent writes also clobber each other. SQLite in the repo (or Postgres later) keeps the full history and dedupe state. The Sheet only gets the **current, clean, ready-to-read** slices.

---

## 2. Stack (decided)

| Concern | Choice | Why |
|---|---|---|
| Language | **Node.js 22+ (JavaScript, ES modules)** | Allowed (JS); best scraping ecosystem; no build step |
| Static HTML | `undici` fetch + `cheerio` | Fast, light |
| JSON endpoints | fetch + `zod` schema validation | Fails loudly when a site changes shape |
| JS-rendered sites | `playwright` (Chromium), **only where needed** | Heavy; use per-site only after the probe shows it's required |
| Storage | built-in `node:sqlite` | Zero-ops, file-based, no native build |
| Sheets sync | `googleapis` with a **service account** that has edit rights on the sheet | No user OAuth; runs headless |
| Geo | Nearest neighbourhood centroid (273 points from `Map_Neighbourhood`), within 3 km | Lat/lon → district. Upgrade to point-in-polygon with official boundaries later. |
| Host + scheduler | **One small always-on Linux box** (any cheap VPS, or a spare machine) running `cron`: daily job at **06:00 HKT**, re-score poller **every minute** | One place for state and logs; no per-run billing; Playwright installs once |
| State persistence | **SQLite file on that box's disk** + nightly copy to cloud storage (S3/GCS/Drive) with 30 versions kept | `first_seen_at` must survive between runs or "new in 24h" breaks; one disk = one truth |
| Re-score on input | **"Run" checkbox in Finder**, read by the 1-minute poller (one cheap Sheets API read). When ticked: re-score only (no scraping) → write results → untick. | No Apps Script; target is results **within ~2 min** of ticking (scoring itself is estimated at seconds, **TO VERIFY** in Phase 5) |
| **Vercel deployment (build 2)** | Vercel Functions + daily crons, Neon Postgres for state, Telegram alerts, Finder "Recalculate" link | See `DEPLOY_VERCEL.md`. Same scraping, cleaning and scoring code as the local version |
| Alternative | GitHub Actions cron + state stored as a release asset or bucket object | Possible, but a 1–5 min poller would burn Actions minutes on a private repo (**TO VERIFY quota**), and cloud-runner IPs are more often blocked. Use only for the daily job if there's no box. |

> If instant results are wanted later, expose `rescore` as a tiny HTTP endpoint on the same box and link it from a Sheet button. The scoring module stays the same.

---

## 3. Repo layout (as built)

```
hk-home-finder/
├─ README.md  SETUP.md  package.json  .env.example
├─ docs/FINDINGS.md            ← baseline facts about the copied data
├─ docs/SITE_PROBES.md         ← written by `npm run probe` on your machine
├─ data/raw_sheets/*.csv       ← values-only snapshot of every tab (offline demo/tests)
├─ data/homefinder.db          ← SQLite source of truth (created on your machine; git-ignored)
├─ src/
│  ├─ config.js                ← sheet id, delays, 18 districts
│  ├─ core/http.js             ← robots.txt, 1 req/1.2 s per host, challenge-page detection
│  ├─ core/db.js               ← node:sqlite schema, upsert, missed-run tracking, run log
│  ├─ sites/sites.js           ← the 9 site configs (all verified: false until probed)
│  ├─ sites/extract.js         ← generic card extraction (embedded JSON, captured XHR JSON, HTML anchors)
│  ├─ sites/run.js             ← paging, raw capture, optional Playwright browser mode
│  ├─ clean/parse.js           ← rent, area, bedrooms, dates, type, privacy scrub
│  ├─ clean/district.js        ← gazetteer (Map_Neighbourhood) → district + neighbourhood
│  ├─ clean/normalize.js       ← raw card → unified schema + quality flags
│  ├─ clean/dedupe.js          ← reposts, cross-site duplicates, $/sq ft outliers
│  ├─ clean/freshness.js       ← "new in 24h" rule + freshness score
│  ├─ reference/static.js      ← crosswalk, schools, work hubs
│  ├─ reference/profile.js     ← District_Profile builder
│  ├─ reference/commute.js     ← commute estimate, ALS geocoding, matrix
│  ├─ score/score.js           ← filters, area + listing scores, fallback steps
│  ├─ sheets/client.js         ← Sheets API (service account) + local CSV + test fake
│  ├─ sheets/finder.js         ← Finder cell layout
│  ├─ sheets/publish.js        ← Backend tab writers
│  └─ jobs/                    ← daily, rescore, probe, setupSheet, importHistory, demo, pipeline
├─ test/*.test.js              ← 18 tests (parsers, 24 h rule, extraction, robots, fake-Sheets write path, Postgres store, Vercel scrape/finalize path)
├─ api/  vercel.json           ← Vercel functions + daily crons (see DEPLOY_VERCEL.md)
└─ ops/                        ← crontab.txt, backup.sh
```

## 4. Sources and per-site scraper plan

**Nothing below has been checked live yet.** The workspace network blocked all 9 sites, so every row is **TO VERIFY** in Phase 1. Ricacorp isn't on the requested list, but it is the biggest existing source (1,970 rows), so it stays as site #9.

| # | Site | Segment | Likely method (verify) | Entry point | "New in 24h" signal (verify) | Notes |
|---|---|---|---|---|---|---|
| 1 | 28Hse | Mass market + owner ads + rooms | Server HTML list pages | `28hse.com/en/rent/apartment` (+ room section) | Relative "x hours ago" on cards (seen in old data) | Free-text titles. Some ads list several units. 43% missing bedrooms. |
| 2 | Spacious | Expat / upper market | HTML or embedded JSON | `spacious.hk/en/hong-kong/rent` | Possibly none, so use first-seen | URL slug carries beds/baths (`2-beds-2-baths`). Median rent 47k. |
| 3 | Centaline | Big agency | Public HTML list cards | `hk.centanet.com/findproperty/en/list/rent` | Card date? | **`/centanetapi/api/` is disallowed by robots.txt. Don't use it.** |
| 4 | Midland | Big agency | JSON behind list page (per old notes) | `midland.com.hk/en/list/rent` | JSON field? | 0 rows in current data, so treat it as new work |
| 5 | Squarefoot | Mid/upper | Server HTML | `squarefoot.com.hk` rent search | Card date? | 73 rows today |
| 6 | uhomes | Student accommodation aggregator | Probably JS-rendered | `en.uhomes.com` → Hong Kong | Probably none | `listing_type=student`. Rent is often per bed. |
| 7 | YouHouse | Co-living / rooms | Probably HTML/WordPress | `youhousehk.com` | Probably none | `listing_type=coliving` |
| 8 | Flatio | Mid-term furnished | JS / API | `flatio.com` → HK | Probably none | May have little or no HK stock. Drop it if there are fewer than 10 listings. |
| 9 | Ricacorp | Big agency | Server HTML (old data has detail URLs) | `ricacorp.com/en-hk` rent | `posted` date present in old data | Largest current source |

### Phase-1 site probe checklist (fill one row per site in `docs/SITE_PROBES.md`)
1. `robots.txt`: allowed paths, crawl-delay, sitemaps. If listing pages are disallowed, **skip the site**.
2. Terms of service: does it prohibit automated access? Note it and decide with the owner.
3. Rendering: view source vs rendered DOM. Look for `__NEXT_DATA__`, JSON-LD, or an XHR JSON endpoint the page itself calls.
4. Fields per card: id, title, estate, district/area, rent, saleable vs gross area, beds, lat/lon, date, type, furnished.
5. Sort by "newest" possible? (This lets the scraper stop paging once it reaches listings older than 24 h.)
6. Pagination pattern and page size. Estimate the request count per day.
7. Blocking signals: CAPTCHA, Cloudflare challenge, 403s. **If present, stop. Never bypass.**

### Scraping rules (non-negotiable)
- Check robots.txt before each run (cached per day). Send at most **1 request per second per site** with jitter. Identify the client with a descriptive User-Agent and contact email.
- No CAPTCHA solving, no proxy rotation to evade blocks, no login-only pages.
- **Don't store agent names, phone numbers or any personal data** (HK PDPO). Store only property facts and the URL.
- Keep raw captures for 14 days so parsers can be re-run without re-hitting sites.

---

## 5. Unified listing schema (`listings` table, mirrored to `Backend!Listings_Clean`)

| Column | Type | Req | Meaning / rule |
|---|---|---|---|
| `uid` | text PK | ✓ | `<SITE>-<site_listing_id>` e.g. `RIC-CM92646512` |
| `canonical_id` | text | ✓ | Shared by cross-site duplicates (see §7.6) |
| `source` | text | ✓ | `28hse`, `spacious`, `centaline`, `midland`, `squarefoot`, `uhomes`, `youhouse`, `flatio`, `ricacorp` |
| `url` | text | ✓ | Canonical detail URL (tracking params stripped) |
| `title` | text | ✓ | Cleaned, whitespace-collapsed, max 200 chars |
| `estate` | text |  | Estate/building name, upper-cased, normalised (§7.5) |
| `listing_type` | enum | ✓ | `whole_flat` · `room` · `serviced` · `student` · `coliving` |
| `rent_hkd` | int | ✓ | Monthly. If the site gives a range or per-bed price, see §7.1 |
| `rent_incl_mgmt` | bool |  | If stated |
| `area_saleable_sqft` | int |  | Saleable area |
| `area_gross_sqft` | int |  | Gross area, if that's all the site shows |
| `area_sqft_est` | int | ✓* | Best saleable estimate used for scoring (§7.2) |
| `bedrooms` | int |  | Studio = 0; null if unknown |
| `bathrooms` | int |  |  |
| `furnished` | enum |  | `yes` · `partly` · `no` · null |
| `district` | enum | ✓* | One of the 18 official districts (§7.4) |
| `neighbourhood` | text |  | From the gazetteer (`Map_Neighbourhood`) |
| `lat`, `lon` | real |  | From site, or from estate geocode |
| `posted_at` | datetime (HKT) |  | The site's own posted/updated time, parsed |
| `first_seen_at` | datetime | ✓ | First run that saw it |
| `last_seen_at` | datetime | ✓ | Latest run that saw it |
| `is_active` | bool | ✓ | False if missing for 2 consecutive runs |
| `is_new_24h` | bool | ✓ | §6 |
| `hkd_per_sqft` | real |  | `rent_hkd / area_sqft_est` |
| `quality_flags` | text |  | Pipe-separated: `NO_BEDS|GROSS_AREA|OUTLIER_RENT|MULTI_UNIT_AD|…` |
| `raw_hash` | text | ✓ | Hash of the normalised card. Detects edits like a price change |
| `price_history` | json |  | `[{date, rent}]` when the rent changes |

`✓*` = required for the listing to be **scored**. Rows missing these stay in the table with a flag.

---

## 6. "Posted in the last 24 hours": exact definition

All times are in `Asia/Hong_Kong`. A listing is `is_new_24h = true` for run time **T** when **either** of these holds:

1. **Site date available:** `T − 24h < posted_at ≤ T`. Parse every format seen in the existing data:
   - ISO `2026-11-13`, `2026-11-13 14:05`
   - Google Sheets serial `46339` → `1899-12-30 + n days`
   - Relative: `14 minutes`, `3 hours ago`, `1 day ago`, `2 days ago`, `1 week ago` → subtract from the **scrape time** (not run start)
   - Date-only values count as 12:00 that day. Mark `posted_precision = day`.
2. **No site date:** the `uid` was **never seen before** and `first_seen_at ≥ T − 24h`.

Edge cases:
- **Bumped/re-posted ads** (agents refresh dates): if the `canonical_id` was seen more than 24 h ago, it's **not new**, even with a fresh `posted_at`. Mark it `REPOSTED` and refresh `last_seen_at`.
- **Price change:** not new. Append to `price_history` and flag `PRICE_DROP` if the rent went down (a useful signal).
- **First run / backfill:** the existing 5,304 rows are imported with `first_seen_at` from the old sheet and `is_new_24h = false`.
- **Delisting:** missing in 2 consecutive successful runs of that site → `is_active = false`. A failed site run doesn't count.
- The Finder ranks **active** listings. Freshness counts in the score, and "new in 24h" shows as a badge. If too few new listings qualify, the fallback ladder (§10.5) widens the window to 7 days.

---

## 7. Cleaning rules

Every rule either **fixes** a value or **flags** it. Nothing is deleted silently.

### 7.1 Rent
- Strip `HK$`, `$`, `,`, spaces. `18k` / `18K` → 18000. Values `< 500` with a `k`-style context → ×1000.
- Ranges `HK$11,000–14,500` → take the **low** end and flag `RENT_RANGE`.
- **Multi-unit ads** (28Hse titles like "1 bedroom $11k, 2 bedrooms $14.5k"): split into child rows `uid#1`, `uid#2` when bedrooms and rent pair cleanly. Otherwise keep the lowest rent and flag `MULTI_UNIT_AD`.
- Per-week or per-night prices (uhomes, Flatio) → convert to monthly (×52/12, ×30) and flag `CONVERTED_PERIOD`.
- Per-bed student prices → keep as is; `listing_type=student`.
- Outliers: rent `< 1,500` → `OUTLIER_RENT_LOW`; `> 300,000` → `OUTLIER_RENT_HIGH`. The baseline has 22 rows above 300k, max 850k.

### 7.2 Area
- Prefer **saleable**. If only gross: `area_sqft_est = gross × 0.75` and flag `GROSS_AREA`. 0.75 is a typical HK efficiency ratio; tune per site from listings that show both.
- m² → sq ft ×10.7639.
- `< 100 sq ft` and type ≠ room → flag `TINY_OR_ERROR` (104 rows in the baseline). `> 5,000` → `OUTLIER_AREA`.
- `hkd_per_sqft` outside the district's P1–P99 band → `OUTLIER_PSF`. Typos like an extra zero usually land here.

### 7.3 Bedrooms
- Order of trust: structured field → URL slug (`2-beds`, `studio`) → title regex (`(\d)\s*(bed|br|房)`, `開放式|studio` → 0) → null.
- If still null and whole flat: estimate from area (`<300 → 1`, `300–549 → 2`, `550–849 → 3`, `≥850 → 4`) and flag `BEDS_ESTIMATED`. Hard filters treat estimated beds as a **soft** match only.

### 7.4 District (18 official districts)
1. Lat/lon from the site → **point-in-polygon** against the official district boundaries (`data/reference/districts.geojson`, from DATA.GOV.HK).
2. Otherwise neighbourhood text → `Map_Neighbourhood` gazetteer (273 neighbourhoods → district) with alias matching ("Mid-Levels West", "MLW", "半山").
3. Otherwise estate name → previously-seen estate→district map.
4. Otherwise null with flag `NO_DISTRICT` (2.1% of the baseline). These rows aren't scored.

### 7.5 Estate name normalisation (for dedupe)
Upper-case. Strip `BLOCK|TOWER|PHASE \w+`, punctuation and "THE". Collapse spaces. Map Chinese/English aliases via a growing `estate_alias.csv`.

### 7.6 Deduplication
- **Within a site:** same `uid` means the same listing; upsert. Same `(estate_norm, area±2%, rent, beds)` with a different id → treat as a repost and give it the same `canonical_id`. 576 such title+sqft+rent duplicates exist in the baseline.
- **Across sites:** same `district` and `estate_norm`, `area_sqft_est` within ±5%, `rent` within ±3%, and `bedrooms` equal (or null) → same `canonical_id`.
- The Finder shows **one row per `canonical_id`**: the copy with the most complete fields, then the freshest.

### 7.7 Listing type
`room` if the source section is a room/flatshare one, or the title matches `room|share|房間|床位|single room`. `student` for uhomes. `coliving` for YouHouse. `serviced` if the title matches `serviced|服務式`. Otherwise `whole_flat`.

### 7.8 Text hygiene
Trim, collapse whitespace, strip emojis from titles, keep the original in `raw`. Never store phone numbers: run a regex scrub (`\b[2-9]\d{7}\b`) on titles and descriptions.

---

## 8. The Backend sheet (new tabs, all written by code)

The **old tabs** (`RVD_Avg_Rent_m2`, `AQHI_By_District`, `Income_District`, `Map_Neighbourhood`…) stay in the same sheet as **raw inputs**; the code reads them and writes the derived tabs below. `Listings_History` and `Finder_v1_archive` were copied as-is, including their old broken formulas (`#REF!`), and the new code does not use those formulas.

| Tab | Rows | Columns (key) | Derived from |
|---|---|---|---|
| `Listings_Clean` | active listings | schema §5 (minus raw) | SQLite `listings where is_active` |
| `Listings_New24h` | today's new | same + `why_new` (`posted` / `first_seen`) | §6 |
| `District_Profile` | 18 | see below | live listings + reference tabs |
| `Crosswalk` | 18 | district → RVD region (3) → food region (5) → police region (6) → DC code | built once by hand, checked |
| `Schools` | 14 | name, short name (HKBU…), campus, lat, lon | maintained list (open question Q1) |
| `Work_Hubs` | ~30 + all neighbourhoods | name, lat, lon | maintained list + neighbourhoods |
| `Commute_Matrix` | neighbourhood × destination | minutes_transit, transfers, method (`api`/`estimate`) | §9 |
| `Scores_Log` | per run of Finder | timestamp, inputs hash, top districts, top listing uids | scorer |
| `Run_Log` | per daily run × site | site, pages, cards, new_24h, errors, duration, status | pipeline |
| `Lists` | small | dropdown values for Finder (schools, hubs, vibe, QoL, priority) | code |
| `Sources` | 17 | old rows kept as copied; 4 new rows describe the new tabs | hand |

### `District_Profile` columns (one row per district)
| Column | How |
|---|---|
| `median_psf_live_<band>` | Median `hkd_per_sqft` of active whole flats by size band (<400, 400–699, 700–999, ≥1000 sq ft), last 30 days. Needs n ≥ 15, otherwise null. |
| `median_psf_rvd_<class>` | Latest RVD HK$/m² for the district's region × class A–E, converted to sq ft. This is the **fallback**. |
| `typical_rent(user)` | Computed per user in the scorer (§10.3): median rent of the district's active listings that pass the user's bedroom, type and size filters |
| `room_median_rent` | Median of active `room` listings |
| `active_listings`, `new_24h` | Counts |
| `aqhi_12m` | Mean of last 12 months from `AQHI_By_District` |
| `density_per_km2` | Latest year from `Population_Density` |
| `facilities_per_10k` | `LCSD_Facilities` |
| `food_basket_hkd` | `Food_Basket_By_District` 2025 annual average (region fallback via Crosswalk). **Assumption to confirm in Phase 4:** the tab gives only "HKD", and this plan treats it as a *per-person, per-day* basket. Check the C&SD source definition before using it. |
| `median_hh_income` | `Income_District` latest year |
| `rent_to_income_pct` | `Rent_To_Income_By_District` latest |
| `arrests_per_10k` | Police-region arrests ÷ police-region population (via Crosswalk). Coarse, so label it that way. |
| `degree_share_pct` | `Education_Index_By_District` |
| `vibe_index` | 0 = quiet … 1 = busy: z-score blend of density (0.6) and facilities + listing density (0.4), min-max scaled |
| `qol_index` | 0–1 blend of AQHI (inverted), facilities, crime (inverted), degree share. Weights in §10.3 |

---

## 9. Commute times

1. **Destinations:** every school in `Schools`, every hub in `Work_Hubs`, plus any neighbourhood (the Finder allows "any neighbourhood" as a workplace).
2. **Origins:** about 273 neighbourhood centroids.
3. **Default source:** one-off build of a **public-transit minutes matrix** (weekday 08:30 arrival) through a routing API. Candidates (cost and terms **to verify**): Google Distance Matrix (transit mode), HERE, or Citymapper. Refresh it **quarterly**; it changes slowly. 273 × ~60 destinations ≈ 16k pairs.
4. **No-budget fallback:** `minutes = 8 + haversine_km × 4.2`, plus a +10 min penalty for crossing the harbour. Mark rows `method=estimate`. Calibrate the factors against ~50 hand-checked trips.
5. **Custom addresses** (school or work): geocode with the **HK Government Address Lookup Service (ALS, `als.gov.hk`)**, which is free and official → snap to the nearest neighbourhood centroid → read the matrix row. Show "approx." in the Finder.
6. **District commute** = listing-weighted mean of its neighbourhoods' minutes. **Listing commute** = its own neighbourhood's minutes. That makes the listing ranking sharper than the area ranking.

---

## 10. Scoring model

### 10.1 Inputs → derived variables
| Finder input | Used as |
|---|---|
| Monthly income | Affordability ratio `rent / income`; warns if rent budget > 40% of income |
| University / School + custom address | Commute destination A |
| Working place + custom address | Commute destination B |
| Area vibe (Quiet / Busy / Balanced) | Target `vibe_index` = 0.15 / 0.85 / 0.5 |
| Quality of life (Low / Balanced / High) | Weight of `qol_index` (§10.3) |
| Rent budget | Hard filter + affordability score |
| Grocery budget | Grocery fit vs district food cost |
| Household size | Allowed listing types, grocery cost, sanity check on min size |
| Min bedrooms | Hard filter (soft if beds are estimated) |
| Min flat size | Hard filter on `area_sqft_est` (soft if `GROSS_AREA`) |
| Commute priority (School / Work / Both) | Commute weights: School = (1, 0), Work = (0, 1), Both = (0.5, 0.5) |
| Name | Display only; stored only in `Scores_Log` as a hash |

### 10.2 Hard filters (listing level)
- `is_active` and `district` not null and `rent_hkd` not null.
- `rent_hkd ≤ budget`. **No tolerance by default.** The budget is a ceiling; only the fallback ladder (§10.5) relaxes it, and it says so.
- `bedrooms ≥ min_bedrooms`. A `room` counts as 1 bedroom.
- `area_sqft_est ≥ min_size`. Rows flagged `GROSS_AREA` or `BEDS_ESTIMATED` pass when within one size band of the minimum, but lose completeness points (§10.4).
- Type (**one rule everywhere**): `household_size = 1` → all types (`whole_flat`, `room`, `coliving`, `student`, `serviced`) are eligible **by default**. `household_size ≥ 2` → `whole_flat` and `serviced` only. The Finder shows the type on every row.
- Excluded flags: `OUTLIER_*`, `TINY_OR_ERROR`.

### 10.3 Area (district) score, 0–100
Each component is normalised 0–1 across the 18 districts:

| Component | Formula (sketch) | Weight (QoL = Balanced) |
|---|---|---|
| **Affordability** `A` | `typical_rent` = median rent of the district's active listings that pass the user's bedroom + type filters **and** have `area ≥ max(min_size, floor)` (floor: 150 sq ft whole flat, 60 sq ft room), with n ≥ 5 required. Fallback: RVD class-A HK$/sq ft × `max(min_size, 300)`. Then `A = clip(budget / typical_rent, 0, 1)`: 1 when the typical option fits the budget, sliding down as it gets pricier. Also, `budget/income > 0.4` triggers a Finder warning (not a score). | 0.30 |
| **Commute** `C` | `1 − clip((w_s·min_school + w_w·min_work − 15)/60, 0, 1)` | 0.25 |
| **Supply** `S` | `min(1, eligible_listings / 15)`: is there enough to choose from? | 0.10 |
| **Vibe** `V` | `1 − |vibe_index − target|` | 0.10 |
| **Quality of life** `Q` | `qol_index` | 0.15 |
| **Groceries** `G` | `est = food_basket × 30 × hh_size × k`; `G = clip(budget_groc / est, 0, 1)`. Both `×30` (daily basket) and `k` are **assumptions to confirm** (see `food_basket_hkd`). | 0.10 |

QoL weight shifts: **Low** → Q 0.05, and the freed 0.10 goes to A. **High** → Q 0.25, taken from A (0.25) and S (0.05).

`qol_index = 0.35·(1−AQHI_norm) + 0.25·facilities_norm + 0.20·(1−crime_norm) + 0.20·degree_norm`

The grocery multiplier `k` (starting guess 1.6) converts the C&SD basket into a realistic monthly food spend. Calibrate it once against the CPI food weights and **label the result as an estimate** in the Finder.

### 10.4 Listing score, 0–100 (within a chosen district)
| Component | Formula | Weight |
|---|---|---|
| Price headroom | `r = rent/budget`; `P = 1 / (1 + e^(10·(r − 0.85)))`. Smooth S-curve: about 0.8 at 70% of budget, 0.5 at 85%, 0.18 at 100%, and only ladder rows exceed 100%. Rewards leaving some budget, without favouring suspiciously cheap rows (those are caught by `OUTLIER_PSF`). | 0.30 |
| Value | `z = (district_median_psf_same_type − listing_psf) / district_IQR_psf`; `Vl = clip(0.5 + 0.25·z, 0, 1)`: 0.5 at the district median, higher when cheaper per sq ft than similar listings | 0.20 |
| Commute (own neighbourhood) | As C above | 0.20 |
| Space | `Sp = clip(log2(area / min_size), 0, 1)`: 0 at the minimum, 1 at double the minimum or more | 0.10 |
| Freshness | `1` if new in 24h, decays linearly to `0` at 14 days | 0.10 |
| Completeness | `1 − 0.2 × (#soft flags)` (estimated beds, gross area, no date…) | 0.10 |

### 10.5 Selection algorithm
```
eligible  = hard_filter(listings, inputs)
districts = rank by area_score where count(eligible in district) ≥ 5
top3      = first 3 districts
for d in top3:
    picks = top 5 of eligible[d] by listing_score
            with diversity: ≤ 2 per estate, one row per canonical_id
```
**Fallback ladder** (stop at the first step that gives 3 districts with enough rows for that step, and **show which step was used** in the Finder warning line):
0. Default: all **active** listings, with freshness in the score and "new 24h" as a badge.
1. Lower the per-district minimum from 5 to 3 eligible listings (show fewer than 5 rows for that area).
2. Allow rent up to budget +10%. Those rows get an "over budget by HK$x" tag.
3. Allow rent up to budget +20%, same tag.
4. Fill any remaining slots with the "**closest over budget**" listings in the top districts, clearly labelled.

(Rooms are **not** a ladder step: for one-person households they are eligible from the start (§10.2), and for larger households they are never shown.)

### 10.6 Worked example: sample user "Sample user"
HK$12k income, HKBU (Kowloon Tong), work in Central, HK$3.5k rent, 1 person, ≥1 bed, ≥80 sq ft, priority Both, Balanced/Balanced.
- **Budget reality, checked on the snapshot** (all 5,304 rows treated as active, not just the last 24 h; filters: district known, ≥ 80 sq ft, ≥ 1 bed or room or beds unknown, all types):
  | Rent cap | Eligible | of which rooms | Districts with ≥ 5 | Districts with ≥ 3 |
  |---|---|---|---|---|
  | HK$3,500 (budget) | 46 | 44 | 2 (Yau Tsim Mong 17, Sham Shui Po 6) | 6 |
  | HK$3,850 (+10%) | 59 | 57 | 6 | 8 |
  | HK$4,200 (+20%) | 98 | 93 | 8 | 9 |
  
  At the exact budget only 2 districts reach 5 listings. **Step 1** adds a 3rd district with 4 rows (Kowloon City, North or Yuen Long, decided by area score). **Step 2** (+10%) would fill all 15 slots. Which one runs is a product choice; the default stops at the first step that fills 3 areas, so step 1. Almost everything shown will be rooms. A real 24-hour window will have far fewer rows, so expect deeper ladder steps in daily use. The Finder warning will say: *"At HK$3,500, almost all matches are rooms or shared flats. Whole 1-bed flats start well above this budget."*
- Commute weights 50/50 between Kowloon Tong and Central favour districts on or near the Kwun Tong, Tsuen Wan and East Rail lines between the two: Kowloon City, Sham Shui Po, Yau Tsim Mong and Wong Tai Sin. Affordability then pushes toward the cheaper ones.
- Rent-to-income is 29%, inside the 40% cap, so no warning there.
- Actual ranked districts depend on the live data and the commute matrix. **No numbers are claimed here.**

---

## 11. Finder sheet (new layout)

```
A1  HK Home Finder                                   Last refreshed: 2026-11-19 06:12 HKT
A2  ⚠ warnings line (fallback step used, budget/income notes, data gaps)

INPUTS (yellow cells, with validation from Backend!Lists)
  Name | Monthly income | University/School ▼ | Custom school address | Working place ▼ |
  Custom work address | Area vibe ▼ | Quality of life ▼ | Rent budget | Grocery budget |
  Household size | Min bedrooms | Min flat size | Commute priority ▼ | [☐ Run]  status: Ready/Calculating…/Done

TOP 3 AREAS
  Rank | District | Match % | Commute school | Commute work | Typical rent (your size) |
  Est. groceries/mo | Air (AQHI) | Eligible listings | Why this area (one line)

TOP 15 LISTINGS (5 per area)
  Area # | Listing # | Title / estate | Neighbourhood | Type | Rent | Sq ft | Beds |
  Posted | New 24h | Score | Flags | Link
```
- The Finder holds **no formulas** except data validation. The `rescore` job writes every output cell.
- Status cell: the 1-minute poller sets "Calculating…" when it picks up the Run tick, then "Done hh:mm", and clears the checkbox.
- Protect all non-yellow ranges.

---

## 12. Execution plan

| Phase | What | Deliverables | Done when | Effort |
|---|---|---|---|---|
| **0. Setup** | Repo, TS config, lint, CI. Provision the host box + nightly SQLite backup. Google service account; share the sheet with it. Create Backend/Reference split. | Running `npm test`; empty Backend tabs; backup restore tested | Service account can read Finder and write Backend | 0.5–1 d |
| **1. Site probes** | §4 checklist for all 9 sites | `docs/SITE_PROBES.md`, go/skip per site | Each site marked GO / GO-with-Playwright / SKIP, with reasons | 1 d |
| **2. Scrapers** | Adapters in value order: **Ricacorp → 28Hse → Centaline → Midland → Spacious → Squarefoot → uhomes → YouHouse → Flatio** | `src/sites/*`, fixtures, golden tests | Each adapter: ≥95% of cards parsed with rent and area; stops at the 24 h boundary when sorting by newest is possible | 4–6 d |
| **3. Clean + dedupe** | §7 modules; backfill the 5,304 baseline rows | `listings` table, flags | Unit tests per rule; under 2% of rows `NO_DISTRICT`; dedupe precision checked on 100 sampled pairs | 2 d |
| **4. Reference + commute** | Crosswalk, District_Profile, Schools, Hubs, Commute_Matrix (API or estimate) | Backend reference tabs | 18 complete district rows; commute spot-checks within ±20% | 2 d |
| **5. Scoring + Finder** | §10 + §11; rescore workflow | Finder fills in within ~2 min of the Run tick (measure the scoring time) | Golden test: fixed inputs → stable top 3/15; sample user gets 15 rows (or fewer, with the ladder step shown) plus a warning | 2 d |
| **6. Schedule + monitoring** | crontab: daily job 06:00 HKT, re-score poller every minute, backup 03:00 HKT | Run_Log, alerts | Alert (email/Slack) if a site returns 0 cards, drops >60% vs its 7-day median, or the run fails | 1 d |
| **7. QA + hardening** | Parser drift tests, retry/backoff, 7 days of burn-in | QA report | 7 consecutive green daily runs | 1–2 d |

**Daily job order** (`jobs/daily.ts`): robots check → scrape sites in parallel (one queue per site, 1 rps each) → save raw → parse → clean → dedupe → mark inactive → recompute District_Profile live medians → write Backend tabs → write Run_Log → re-score the current Finder inputs, so the results also refresh daily.

---

## 13. What to watch (data-quality signals)

| Signal | Likely cause | Action |
|---|---|---|
| Site card count drops >60% vs 7-day median, or hits 0 | Selector/HTML change or block | Alert; keep the previous day's active flags (don't mass-deactivate) |
| `% null rent/area/district` jumps >10 pts | Parser drift | Alert; fail the golden test |
| Median rent per site moves >25% day over day | Wrong field parsed, or a segment change | Alert |
| Duplicate ratio > 30% | Repost storm or dedupe key broken | Inspect |
| `new_24h` = 0 for a site 2 days running | Date parsing broke or sorting changed | Inspect |
| Same listing toggling active/inactive | Pagination instability | Raise the inactivity rule to 3 runs |
| Commute `method=estimate` share > 20% | Matrix missing destinations | Rebuild the matrix |

**Already visible in the baseline:** the old scraper loaded 5,289 rows on 2026-11-14, then only 2–5 new rows per day. That's a stalled pipeline, and exactly what these alerts are meant to catch.

---

## 14. Risks, legal and ethics
- **Terms of service and robots.txt:** some portals forbid scraping. Follow robots.txt, keep the volume low, and drop any site that objects. The Centaline API path is explicitly disallowed.
- **Personal data (HK PDPO):** store no agent or owner names or phones. Scrub phone numbers from free text.
- **IP blocking:** some sites block datacentre IPs. If the host gets blocked, run the job from a residential/office machine instead. **Never** use evasion proxies.
- **State loss:** if `homefinder.db` is lost, every listing looks "new". The nightly backup plus a restore test in Phase 0 guards against this.
- **HTML churn:** fixtures, golden tests and count alerts are the defence.
- **Reference-data granularity:** crime is police-region level and RVD is 3-region level. Both are labelled as coarse in the Finder tooltips.
- **Cost:** a small VPS (price **TO VERIFY**) plus an optional routing API. The estimate fallback avoids the API cost.

## 15. Open questions for you
1. **Schools list:** which universities/schools go in the dropdown (all 8 UGC universities + HKMU, HSUHK, SHUE, international schools?)
2. **Work hubs:** keep "any neighbourhood" plus about 30 named hubs (Central CBD, Admiralty, Quarry Bay, Kowloon East, Tsim Sha Tsui, Science Park, Cyberport…)?
3. **Rooms and co-living:** the default shows them to single-person households from the start. Want an "exclude rooms" toggle in the Finder?
4. **Routing API:** OK to spend on Google/HERE for the commute matrix, or start with the free estimate?
5. **Language:** confirm Node/TypeScript (vs Java).
6. **Hosting:** a small always-on VPS or machine (default). Do you have one, or should the plan use GitHub Actions (daily job only, slower re-score)?
7. **Food basket unit:** confirm the meaning of the C&SD basket figure (per person per day?) before grocery scoring goes live.

---

## Appendix A: baseline facts (from the current sheet, 2026-11-18)
- Listings_History: **5,304 rows**. Ricacorp 1,970 · Spacious 1,892 · 28Hse 673 · 28Hse room 660 · Squarefoot 73 · Centaline 32 · Spacious room 4 · **Midland 0** · uhomes/YouHouse/Flatio 0.
- Null rates: bedrooms 9.4% (28Hse 43%), posted 11.1% (Centaline and Spacious room 100%), district 2.1%, sqft 0.2%.
- Posted formats are mixed: ISO dates, Sheets serials, relative strings ("3 hours ago").
- Median rents: 28Hse 18k · Ricacorp 22k · Centaline 18.5k · Squarefoot 36.8k · Spacious 47k · rooms about 6k.
- Outliers: 104 rows < 100 sq ft; 22 rows > HK$300k (max 850k).
- Duplicates: 0 duplicate ids; 576 title+sqft+rent repeats.
- The old Finder's result cells were broken (`#REF!` to a deleted Backend tab). The old `Sources` tab cites 8 tabs that no longer exist.
- A local values-only snapshot is in `data/HK_Rental_Cost_of_Living_snapshot_2026-11-18.xlsx` and `data/raw_sheets/*.csv`. It has no formulas, and all values are text.
