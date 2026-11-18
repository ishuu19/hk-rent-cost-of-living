# Findings from orientation (2026-11-18) — input for the README author

## Source spreadsheet
"HK Rental & Cost of Living Dataset (2021-2026, live)", Google Sheet id 1FejnH5Fh_qFlCPnHibU672UZTpaDCu-eQszo_W1z5qM.
A values-only local snapshot exists at data/HK_Rental_Cost_of_Living_snapshot_2026-11-18.xlsx plus one CSV per tab in data/raw_sheets/.

USER INSTRUCTION: do NOT reuse any previous methods or formulas (old Apps Script, old Backend tab, old ARRAYFORMULA scoring). Design fresh. Reference datasets may be used as raw inputs only.

## Tabs (rows) and what they hold
- Finder (input form; 14 inputs, see below). Old result blocks were broken (#REF! to a deleted Backend tab) — to be rebuilt.
- Listings_History (5,304 rows): id, source, title, district, neighbourhood, rent_hkd, saleable_sqft, bedrooms, hkd_per_sqft, url, posted, first_seen, (+3 broken formula columns).
- Map_Neighbourhood (~273): neighbourhood_id, neighbourhood, district, lat, lon, listings, district_votes — neighbourhood→district gazetteer with coordinates (useful for commute + geocoding).
- RVD_Avg_Rent_m2 (2021-01..latest monthly): HK$/m² saleable by 3 regions (HKI/Kowloon/NT) × class A–E (A <40m², B 40–69.9, C 70–99.9, D 100–159.9, E ≥160).
- CPI_By_RVD_Region: monthly CPI total/housing per 3 regions, food CPI territory-wide, rent_factor per region.
- Income_District: yearly median household income by 18 districts + avg household size.
- Population_Density: yearly population, area, density by district.
- AQHI_By_District: monthly mean AQHI for 18 districts (some proxied from neighbouring stations).
- Crime_By_Police_Region: yearly arrests by 6 police regions (+Marine) — not district level.
- LCSD_Facilities: facility counts and per-10k by district (parks/sports/kids etc).
- Food_Basket_By_Region (5 regions) and Food_Basket_By_District (18 districts, 2025 bi-monthly, HKD basket).
- Education_Index_By_District, Education_SecondaryPlus_By_District, Education_Attainment_By_District: attainment shares by district.
- Rent_To_Income_By_District (2006..): median rent-to-income ratio by district.
- Housing_Tenure_By_District, Living_Quarters_By_District: tenure mix, housing stock.
- Sources: provenance list; several entries cite tabs that no longer exist (Live_Rentals, Rent_Summary, Rent_Snapshots, RVD_Rental_Index, CPI_Monthly, Food_Retail_Prices, AQHI_By_Station, Crime_HK_Territory). Needs rewriting.

Granularity mismatch: 18 districts vs 3 RVD regions vs 5 food regions vs 6 police regions → need a district crosswalk table.

## Finder inputs (example user values)
Name (Sample user); Monthly income HK$12,000; University/School (dropdown, e.g. HKBU); Custom school address (optional); Working place (hub or any neighbourhood, e.g. Central (CBD)); Custom work address (optional); Area vibe (Quiet/Busy/Balanced); Quality of life (Low/Balanced/High); Rent budget HK$3,500; Grocery budget HK$2,500; Household size 1; Min bedrooms 1; Min flat size 80 sq ft saleable; Commute priority (School/Work/Both).
Required output: top 3 areas (districts or neighbourhoods) for the user, and top 5 listings in each → 15 listings, shown on Finder only.

## Listings_History profile (proper CSV parse)
- Sources: Ricacorp 1,970; Spacious 1,892; 28Hse 673; 28Hse room 660; Squarefoot 73; Centaline 32; Spacious room 4. Midland 0 rows (despite being listed in Sources). uhomes/YouHouse/Flatio 0 rows.
- Ricacorp is NOT on the user's site list but is the largest source → keep as a 9th source.
- first_seen: 5,289 on 2026-11-14, then only 5/4/4/2 per day 11-15..11-18 → the old scraper effectively stalled after the first bulk load.
- posted is mixed format: ISO dates, Sheets serial numbers, and relative strings ("3 hours ago", "2 days ago", "14 minutes"). 28Hse room posted 83% null; Centaline and Spacious room 100% null.
- bedrooms null 9.4% overall (28Hse 43%); district null 2.1%; sqft null 0.2%.
- Duplicates: 0 duplicate ids, 576 duplicates on (title, sqft, rent) — mostly within-source re-posts; only 6 cross-source after within-source dedupe (but the title formats differ per site, so true cross-site dupes are under-counted).
- Rent medians: 28Hse 18k, Ricacorp 22k, Centaline 18.5k, Spacious 47k (expat/luxury skew), Squarefoot 36.8k, rooms ~6k.
- Outliers: 104 rows with sqft <100, 22 rows rent > HK$300k, max 850k.
- 28Hse titles are free-text ad copy ("Brand new unit ... 1 bedroom $11k, 2 bedrooms $14.5k") — sometimes multi-unit ads.
- Budget reality: whole flats ≤ HK$3,500 = 6 rows; ≤ HK$6,000 = 22; rooms ≤ 3,500 = 52. So the example user can mostly afford rooms/subdivided units only → need hard filters vs soft penalties + fallback (widen budget band / include rooms / show "closest over budget").

## Site access status
Could not be verified from this workspace (network allowlist blocked all 9 sites; interrupted before browser probing). Every per-site detail (robots.txt rules, static HTML vs JSON vs JS-rendered, whether posted date is exposed) must be marked TO VERIFY in Phase 1.
Known from the old Sources tab: Centaline's /centanetapi/api/ is disallowed in robots.txt; old approach used public HTML list pages with ≥1 s delay; Midland list page is backed by a public JSON endpoint. No agent names/phones should be stored.
Site character: uhomes = student-accommodation aggregator; YouHouse = co-living/rooms; Flatio = mid-term furnished rentals (may have little/no HK inventory); Spacious = expat/upper market; 28Hse = mixed incl. owner/room ads; Ricacorp/Centaline/Midland = big agencies.

## Constraints
- Language: JavaScript (Node) or Java — user's choice; prefer Node + Playwright only where JS rendering is required.
- Refresh every 24 h automatically.
- "Last 24 hours" listings: use site posted/updated date where available; otherwise newly-seen id vs previous run.
- Respect robots.txt, no CAPTCHA/anti-bot bypass, ≥1 s delay, no personal data of agents.
- A Backend sheet holds cleaned/derived tables for analysis; Finder shows results only.
