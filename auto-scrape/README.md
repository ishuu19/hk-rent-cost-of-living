# Auto-scrape

Two separate jobs. Neither deletes rows, and neither writes column M (`match_score`) on Listings_History.

## Daily apartments — 08:00

`run.py` reads 28Hse, Squarefoot and Spacious for listings posted in the last 24 hours and writes `out/latest.json`. It does not append to the sheet. `install_daily.ps1` registers the task `HK-GFQR-auto-scrape`.

## Student rents and sublets

`student_pipeline.py` reads the 28Hse subdivided and share-rental lists, the Spacious flatshare page, and the same Squarefoot categories. It keeps a listing when the rent one person pays is HK$1,500–8,000. On those category pages a subdivided suite counts even when the ad never says "share". Parking, offices and shops are left out.

The area on the card is stored, including a whole-flat area. When the card has no area, the listing page's own saleable (or gross) figure is used. Sizes of other ads lower on the page are not. Phone numbers are removed from titles.

New ids are appended to Listings_History columns A–L when Google application-default credentials are available. Without them, new rows are written to `out/pending_sheet_rows.json` and nothing is appended.

```
python student_pipeline.py
python student_pipeline.py --pages 2 --known-ids out\sheet_ids.txt
```

`--pages 0` walks the full lists (40 subdivided pages, 12 share pages). Midland, Centaline, Ricacorp and OKAY.com are opened once and recorded in `out/student_run.json`. They are whole-flat searches, so their cards are not uploaded from this job. Facebook is not requested, because those posts contain phone numbers.

`run_student.cmd` is the same command. It is not the 08:00 apartment task.
