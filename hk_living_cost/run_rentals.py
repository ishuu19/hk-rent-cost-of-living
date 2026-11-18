"""Full rental scrape: all Midland listings + latest Centaline listings in every neighbourhood.

Run:  python -m hk_living_cost.run_rentals
Writes raw/rentals_<timestamp>.csv and appends to output/hk_living_cost.db (table listings_snapshots).
"""
import sqlite3

import pandas as pd

from .common import OUT, RAW, now_hkt
from .rentals import (assign_centaline_districts, clean_listings, discover_centaline_hmas, estate_lookup,
                      scrape_centaline, scrape_midland)


def main():
    stamp = now_hkt().strftime("%Y%m%d_%H%M")
    mid = scrape_midland()
    estates = estate_lookup(mid)
    hmas = discover_centaline_hmas(estates)
    cen = assign_centaline_districts(scrape_centaline(hmas), estates, hmas)
    allr = pd.concat([mid, cen], ignore_index=True)
    raw_path = RAW / f"rentals_{stamp}.csv"
    allr.to_csv(raw_path, index=False, encoding="utf-8-sig")
    clean = clean_listings(allr)
    clean.to_csv(OUT / "rental_listings_latest.csv", index=False, encoding="utf-8-sig")
    with sqlite3.connect(OUT / "hk_living_cost.db") as db:
        clean.to_sql("listings_snapshots", db, if_exists="append", index=False)
    print(f"saved {len(allr)} raw / {len(clean)} clean listings -> {raw_path.name}")


if __name__ == "__main__":
    main()
