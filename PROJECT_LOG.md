# Project Log – Hong Kong Rent & Cost of Living Data

Plain-English record of everything collected, changed or scraped. Newest entries at the bottom.

**Google Sheet:** https://docs.google.com/spreadsheets/d/1FejnH5Fh_qFlCPnHibU672UZTpaDCu-eQszo_W1z5qM/edit

---

## 13 Nov 2026 – Step 1: Checked which websites we can use

I tested every source from the plan to see if we can get data from it automatically.

| Source | Works? | Notes |
|---|---|---|
| RVD rent statistics (government) | Yes | CSV files. Monthly average rent by region and flat size, Jan 2021 – Sep 2026. |
| C&SD statistics (government) | Yes | Free JSON API. Household income by district 2001–2025, population, CPI. |
| C&SD food prices (Table 3.10) | Partly | Jan 2021 – May 2023 in PDF reports; Feb 2026 – Sep 2026 as CSV. **Not published Jun 2023 – Jan 2026.** |
| EPD air quality (AQHI) | Yes | Hourly CSV per month, Jan 2021 – Nov 2026. |
| LCSD sports / leisure facilities | Yes | JSON lists with district names. |
| Police crime statistics | Partly | Only whole-of-Hong-Kong figures. **No district-level crime data is published as open data.** |
| MTR fares | Yes | Full station-to-station fare table (CSV). |
| Transport Dept bus / minibus routes | Yes | XML files with routes and fares. |
| Consumer Council Online Price Watch | Yes | Daily prices from Wellcome, PARKnSHOP, AEON, Jasons, DCH etc. (2,759 products). Better than scraping supermarkets. |
| OpenRice | Yes | Search API gives restaurant counts per district per price band. |
| **Midland Realty** (rentals) | **Yes** | Listing API with ~14,600 live rental listings. Needs a free guest token that is inside their web page. |
| **Centaline** (rentals) | **Yes** | ~10,300 rentals. Only the first 24 listings per neighbourhood are allowed by their robots.txt (the "next page" API is blocked by their rules, so we don't use it). |
| 28Hse | No | Blocks automated access (HTTP 403). |
| Spacious, Squarefoot | No | Cloudflare "Just a moment" bot wall. |
| PARKnSHOP website | No | "Access Denied". Not needed – Price Watch covers it. |
| Wellcome website | Yes, but not needed | Price Watch already has Wellcome prices. |

Rules we follow: only pages allowed by each site's robots.txt, at least 0.6–1.1 seconds between requests, no personal data (agent names/phones are **not** saved).

## 13 Nov 2026 – Step 2: Wrote the Python data collector

Folder `hk_living_cost/`:

- `common.py` – list of the 18 districts, a polite web downloader, and a tool that finds which district a map point (latitude/longitude) is in, using the official 2019 District Council boundary map from the Electoral Affairs Commission.
- `official.py` – downloads the government data (RVD, C&SD, EPD, LCSD, Police).
- `rentals.py` – scrapes Midland (all listings) and Centaline (24 newest per neighbourhood).
- `run_rentals.py` – runs a full rental scrape and saves a snapshot (so history builds up over time).
- `export_raw.py` – turns every government dataset into one clean table per Google Sheet tab, and also saves `output/raw_official.xlsx`.

Problem found and fixed:
- RVD CSV has "-" for missing months → now treated as blank instead of crashing.
- Midland API also returns adverts with no listing ID → these are skipped.
- First idea for Centaline needed to run the website's own JavaScript code. That is a security risk, so I dropped it and read the listing cards from the normal HTML page instead.

## 13 Nov 2026 – Step 3: Downloaded the official raw data

| Table | Rows | What it is |
|---|---|---|
| RVD_Avg_Rent_m2 | 69 months | Average rent (HK$ per m² per month) for HK Island / Kowloon / New Territories × size class A–E |
| RVD_Rental_Index | 69 months | Whole-HK rental index (1999 = 100) |
| Income_District | 95 | Median monthly household income, 18 districts + HK total, 2021–2025 |
| Population_Density | 90 | Land area, population, people per km², 2021–2025 |
| CPI_Monthly | 69 months | Price index for food, housing, transport, restaurants etc. |
| Food_Retail_Prices | 69 months × 22 foods | Rice, pork, beef, chicken, fish, vegetables, fruit, eggs, sugar |
| AQHI_By_Station / By_District | 71 months | Average air quality health index |
| LCSD_Facilities | 18 districts | Count of public sports/leisure facilities, per 10,000 residents |
| Crime_HK_Territory | 8 years | Whole-HK crime numbers and rates |

Checks done:
- 2025 income numbers match the plan exactly (e.g. Central & Western $45,000 all households / $62,200 economically active).
- Food prices: 814 values are **official**, 704 values (Jun 2023 – Jan 2026) are **estimated** because the government did not publish them. Estimate = last real price moved in line with the official CPI food index, then smoothly joined to the next real price. Every estimated row is marked `ESTIMATED`.
- Air quality: Wan Chai, Yau Tsim Mong, Kowloon City and Wong Tai Sin have no general monitoring station, so they use nearby stations (marked "estimated").

## 13 Nov 2026 – Step 4: Created the Google Sheet

Created "HK Rental & Cost of Living Dataset (2021-2026, live)" with tabs for every raw table above, plus `Live_Rentals`, `Rent_Summary`, `Rent_Snapshots` and `Map_Neighbourhood` for the live rental scraper.

## 13 Nov 2026 – Step 5: Wrote all official raw data into the Google Sheet

- Written: RVD_Avg_Rent_m2, RVD_Rental_Index, Income_District, Population_Density, CPI_Monthly, Food_Retail_Prices, AQHI_By_District, AQHI_By_Station, LCSD_Facilities, Crime_HK_Territory, Sources.
- `Food_Prices_Long` (1,518 rows) is only in `output/raw_official.xlsx`, because the same numbers are already in `Food_Retail_Prices`.
- Bug fixed: "facilities per 10,000 residents" showed 0.0 everywhere. Population is stored in thousands and the formula used the wrong unit. Now it shows real values, for example Central & Western 3.79 and Sha Tin 1.89. Fixed in the code, the Excel file and the sheet.
- One AQHI blank: Tap Mun station has no data for Oct 2023. It is left empty, not filled in.
- Midland check: 14,588 rental listings are live right now (about 146 pages of 100). The full Python scrape is running as a test.

## 13 Nov 2026 – Step 6: First full rental scrape failed, fixed two problems

1. **Midland stopped at 9,900 listings.** The website refuses to show anything after page 100. Fix: ask for one Midland area at a time (67 areas such as "Shatin", "Lohas Park" or "Tin Hau"), so no single search goes past page 100. The area list is saved in `raw/midland_dists.csv`. Duplicate listings are removed.
2. **Centaline found zero neighbourhoods.** The website changed how it hides data inside the page, so my check stopped matching. Fix: a neighbourhood code counts as real if its page shows 2 or more listings from the same neighbourhood. An unknown code shows just 1 featured listing.
   - The district names Centaline used to give are no longer readable. Now each Centaline building is matched to the same building on Midland, which has exact map coordinates. If there is no match, the building name is looked up in the government's Address Lookup Service (als.gov.hk). I tested that service alone and it made mistakes (it put "Kowloon Station" in Kowloon City), so it is only the backup. Each neighbourhood records how many votes picked its district and which method was used.
- Second full scrape started, then stopped after a few minutes for one more fix: Centaline titles look like "The Pavilia Farm・Phase 3・Tower 8 (8B)", but Midland just says "The Pavilia Farm". Now the part before the first "・" is used as the estate name, so many more buildings match. The scrape was restarted.

## 13 Nov 2026 – Step 7: Wrote the Google Apps Script live scraper

File: `apps_script/LiveRentals.gs`. You paste it into the Google Sheet once (Extensions > Apps Script). What it does:
- Every day at 6am HK time it downloads all Midland listings (one area at a time) and the latest Centaline listings in every neighbourhood.
- Google stops any script run after 6 minutes. So the script works for about 4.5 minutes, saves where it got to, and a 5-minute timer picks it up again until the job is finished.
- It fills `Live_Rentals` (one row per flat), `Rent_Summary` (median rents per district / neighbourhood, by number of bedrooms) and adds today's summary to `Rent_Snapshots`, so history builds up. Every step is written to `Scrape_Log`.
- District for each flat: building name matched to `Map_Building` first, then the nearest known building (within 1.5 km), then the neighbourhood's district. The column `district_method` says which one was used.
- Same safety rules as the Python version: no website code is ever run; it only reads text. It waits 0.6 s between Midland requests and 1.1 s between Centaline pages. It does not store agents' names or phone numbers.
- Same clean-up rules as Python: rent HK$2,000–1,000,000, size 80–20,000 sq ft, HK$8–250 per sq ft.

Test tools:
- `apps_script/test_harness.js` runs the same script on this PC with stand-ins for Google's services, so it can be tested before you paste it.
- Check done: the script's Centaline reader gives exactly the same result as the Python reader on all 24 listings of a saved page.

New Google Sheet tabs: `Map_Midland_Areas`, `Map_Building`, `Scrape_Log`. The `README` tab now explains every tab and the 3-step setup.

## 13 Nov 2026 – Step 8: District CPI / food / crime — looked online, gaps are real

You asked for CPI, food retail and crime **by district**. I searched official sources first (did **not** paste the same territory number into all 18 districts).

| Topic | By 18 DC districts? | Closest real data | What I put in the Sheet |
|---|---|---|---|
| CPI | **No.** Government said so in LegCo (14 Dec 2011, LCQ12). | Territory-wide CPI only. Housing rents *do* differ by RVD region. | Keep `CPI_Monthly` (territory). Add `CPI_By_RVD_Region` = ESTIMATED proxy for **3 regions** (HK Island / Kowloon / NT), housing part scaled by RVD rents. Food column is the same in all 3 regions on purpose. |
| Food retail | **No.** Same LegCo reply; C&SD ATI 2017. | Territory averages. Consumer Council Online Price Watch = by **supermarket chain**, not district. Weekly Price Survey = one district/week, not a time series. | Keep `Food_Retail_Prices` territory-wide. **No** `Food_By_District` of copies. |
| Crime | **No** open DC-district series. | C&SD 940-92031: persons arrested by **5 police regions + Marine**. | Keep `Crime_HK_Territory`. Add `Crime_By_Police_Region` (observed) + `Police_Region_Of_District` (lookup only). |

New tab `District_Data_Gaps` lists the findings with links. Code: `hk_living_cost/by_district.py`.

## 13 Nov 2026 – Step 9: Live scraper tested end-to-end on this PC

- Local Apps Script test (`node apps_script/test_harness.js`) finished OK: **17,205** listings (Midland 14,579 + Centaline 2,626), all 18 districts filled, 0 scrape errors, ~14 minutes across 4 resumable runs.
- Wrote `Map_Building` (89 exception buildings) and full `Map_Neighbourhood` (273 rows) into the Google Sheet so you can paste `LiveRentals.gs` and run `setup` / `startRefresh`.

## 13 Nov 2026 – Step 10: Maps check + food by area (not fake district copies)

**Maps:** Re-checked the Google Sheet. `Map_Midland_Areas` (67), `Map_Building` (89) and `Map_Neighbourhood` (273) were already complete; Midland was rewritten anyway. Also restored missing tabs `CPI_Monthly` and `Crime_HK_Territory`, and added `Police_Region_Of_District`.

**Food instead of Food_Retail by district (searched online):**

| Source | By district? | Usable for 2021–2026 monthly? |
|---|---|---|
| C&SD food retail / CPI food | No | Territory only |
| Consumer Council Online Price Watch | No (by supermarket chain) | Daily, no district |
| Consumer Council Weekly Price Survey | One district/week | Not a comparable series |
| Consumer Council monthly wet-market index | Was 18 districts ~2009 | Not offered as current download |
| HKFTU 兩餸一湯指數 | Historically by district | No open continuous 2021–2026 file |
| **Sing Tao 兩餸一湯指數 (2025)** | Yes, 18 districts bi-monthly | Press survey — best current by-district food cost |

**What I put in the sheet (no copied blanks filled):**
- `Food_Basket_By_Region` — full 5-region 2025 annual averages (cheapest: Kowloon East 68.1; dearest: HK Island 79.5).
- `Food_Basket_By_District` — only published open numbers (e.g. Sham Shui Po 62.8 cheapest, Wan Chai 86.1 dearest). Other districts left **blank** because the full 18-district table is paywalled; I did not invent or copy.
- Updated `District_Data_Gaps` with these findings.

## 13 Nov 2026 – Step 11: Fill food basket + education + more district tables (raw)

You deleted some sheets — **left them deleted**. Filled missing food-basket districts and added education + other district-wise tabs. **No cleaning.**

| Sheet | What | Rows (incl. header) |
|---|---|---|
| Food_Basket_By_District | Sing Tao 表二 — all 18 districts + HK avg, 2025 bi-monthly | 20 |
| Food_Basket_Markets_Visited | Sing Tao 表一 markets visited | 54 |
| Education_Index_By_District | 2025 % secondary+ and attainment shares (C&SD) | 19 |
| Education_SecondaryPlus_By_District | Raw C&SD 110-06813 time series | 1783 |
| Education_Attainment_By_District | Raw C&SD 110-06812 time series | 2773 |
| Rent_To_Income_By_District | Raw C&SD 174-05011 | 89 |
| Housing_Tenure_By_District | Raw C&SD 130-06803 | 1585 |
| Living_Quarters_By_District | Raw C&SD living quarters | 811 |
| Household_Income_Size_By_District | Raw C&SD 130-06806 | 793 |

Food basket: cheapest Sham Shui Po 62.8; dearest Wan Chai 86.1. Education index (2025): highest secondary+ Wan Chai 93.9% / Central & Western 91.5%; degree share highest Central & Western 50.3%.

Updated `District_Data_Gaps`. Did **not** restore deleted tabs.

