# Sheet log — 14 Nov 2026

Workbook: [HK Rental & Cost of Living Dataset (2021-2026, live)](https://docs.google.com/spreadsheets/d/1FejnH5Fh_qFlCPnHibU672UZTpaDCu-eQszo_W1z5qM/edit)

Checked after your edits. Nothing in the sheet was rewritten by this log. Your rows, formulas, and deleted tabs were left as they are.

The link you sent (`gid=1593195565`) opens **Scrape_Log_HF**.

## What the workbook is now

The front of the file is the Home Finder, not the old live-rental tabs.

| Tab | What it holds |
|---|---|
| Finder | Yellow inputs (name, income, school, work, vibe, budget, household, bedrooms, size) and the results: top districts and listings. |
| Scrape_Log_HF | One line per Home Finder run: time, mode, scanned, added, note. |
| HomeFinder_README | How scoring works, which script fills listings, and the Apify note. |
| Backend | Scoring engine, lookups, tests, and analyses. Do not treat this as a data dump. |
| Listings_History | One rental per row. Header is a formula in M1 (`match_score`) that scores every row. Data columns are A–L. About 2,090 listings were already there (mostly Ricacorp, plus Centaline and a few hand-entered 28Hse ids). |
| README | Older description of the daily Midland/Centaline tabs. |
| 28hse | Hand-entered rows (title, location, area, price, details). Left untouched. |
| Map_Neighbourhood, Map_Building | District lookup used by the finder. |
| Official tabs | RVD rent, income, population, AQHI, crime by police region, LCSD, food basket, education, tenure, living quarters, rent-to-income, sources, district data gaps. |

## Listings_History columns (do not reorder)

`id, source, title, district, neighbourhood, rent_hkd, saleable_sqft, bedrooms, hkd_per_sqft, url, posted, first_seen, match_score`

`match_score` is an ARRAYFORMULA. New rows are appended in A–L only. Column M stays the formula.

Rent, size, and price per foot are numbers. The sheet formats rent as HK$.

## Tabs from the earlier project log that are not in the file now

These were already gone when this log was written. They were not put back.

Live_Rentals, Rent_Summary, Rent_Snapshots, Scrape_Log, CPI_Monthly, Crime_HK_Territory, Food_Retail_Prices, AQHI_By_Station, Food_Basket_Markets_Visited, Household_Income_Size_By_District, Police_Region_Of_District, Map_Midland_Areas, RVD_Rental_Index.

## Where new portal listings go

`auto-scrape` appends only listings posted in the last 24 hours onto the bottom of **Listings_History**, and appends a line to **Scrape_Log_HF**. It does not clear, sort, or edit existing cells.

## First pull — 14 Nov 2026, 12:45

468 apartments posted in the previous 24 hours were appended in columns A–L, rows 2238–2705. Nothing above row 2237 was changed. Column M is still the match_score formula.

| Source | Added | Ids |
|---|---|---|
| 28Hse | 85 | HSE- |
| Squarefoot | 16 | SQ- |
| Spacious | 367 | SP- |

Scrape_Log_HF rows 49–51 record that run. Offices, shops, and listings older than 24 hours were left out.

## 10-day backfill — 14 Nov 2026, 13:25

2,163 more apartments posted in the previous 10 days were appended in columns A–L, rows 2706–4868. Row 2705 was left as it was. Column M is still the match_score formula.

| Source | Added |
|---|---|
| 28Hse | 581 |
| Spacious | 1,525 |
| Squarefoot | 57 |

304 listings from this pull were already on the sheet and were not added again. Scrape_Log_HF row 52 records the run. The daily 08:00 job still collects only the last 24 hours.

## Shared rooms — 14 Nov 2026, 15:15

103 current shared rooms were appended in columns A–L, rows 4869–4971. Row 4868 was left as it was. Column M is still the match_score formula. These are rooms, studios, dorm beds and share-rental units of 300 sq ft or less. Whole flats that were only tagged “share rental” were left out. Phone numbers and contact names were not stored.

| Source | Added | Id prefix |
|---|---|---|
| 28Hse room | 99 | HSR- |
| Spacious room | 4 | SPR- |

28Hse’s share-rental category had 158 listings. Spacious’s flatshare page had a handful of rooms under 300 sq ft. Squarefoot has no separate room category. Scrape_Log_HF row 53 records the run. The daily 08:00 job still collects apartments from the last 24 hours only.

## Student and low-budget shares — 14 Nov 2026, 16:30

77 more shared rooms were appended in columns A–L, rows 4972–5048. Row 4971 was left as it was. Column M is still the match_score formula, and it scores the new rows. These are 28Hse share-rental and subdivided listings whose ad is a share, dorm, bed, private room or student room, with the rent one person pays between HK$2,300 and HK$8,000. Whole flats over that budget were left out. A parking ad that slipped through was not added. Phone numbers and contact names were not stored.

Spacious flatshare rooms already on the sheet were not added again. Squarefoot’s room search did not return a separate low-budget share list. Scrape_Log_HF records the run. The daily 08:00 job still collects apartments from the last 24 hours only.

## Student and low-budget shares — 14 Nov 2026, 16:53

The rooms from that earlier crawl that had been left off the sheet are now on Listings_History, rows 5049–5501 (453 rooms). They keep the square footage from the crawl. Row 4971 is still SPR-14955715. Column M is still the match_score formula.

On rows 4972–5048, 39 blank cells in column G now have the advertised area from the listing page, and column I has the matching HK$ per sq ft. Seven of the newly added rows had no size on the card; those now have the saleable or gross area printed on the ad (616, 559, 437, 280, 280, 230 and 230 sq ft). Where the ad only gives the whole flat, that figure is what was stored, so HK$ per sq ft can sit under the Backend minimum and the score shows 0%. A phone number in one title was removed before the row was added. Nothing already on the sheet was deleted.

The shared-room block is now rows 4972–5501, 530 rooms. The daily 08:00 job was not changed.

## Student pipeline — 14 Nov 2026, 17:06

`student_pipeline.py` walked the 28Hse subdivided list (40 pages) and both share-rental lists, plus Spacious flatshare. It kept 361 rooms in the HK$1,500–8,000 band. 31 were not already on the sheet and were appended at rows 5502–5532, each with a square footage. Squarefoot’s category pages were ordinary lets, so nothing was taken from them. Midland, Centaline, Ricacorp and OKAY.com opened, and they are whole-flat searches, so their cards were not added. Facebook was not requested. Column M was not written. The 08:00 apartment job was not changed.
