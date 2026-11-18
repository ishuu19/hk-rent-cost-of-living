"""Lookup tables the Google Apps Script scraper needs, built from the latest full Python scrape.

Run:  python -m hk_living_cost.build_maps
Writes output/maps/Map_Midland_Areas.csv, Map_Neighbourhood.csv, Map_Building.csv (one CSV per Google Sheet tab)
and output/building_lookup_full.csv (every building, for the Python side).
"""
import pandas as pd

from .common import OUT, RAW
from .rentals import assign_centaline_districts, building_table, clean_listings, estate_key, estate_lookup


def latest_scrape() -> pd.DataFrame:
    path = max(RAW.glob("rentals_*.csv"))
    print("using", path.name)
    return pd.read_csv(path, dtype={"neighbourhood_id": str})


def midland_neighbourhoods(mid: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for hid, g in mid.dropna(subset=["district"]).groupby("neighbourhood_id"):
        counts = g["district"].value_counts()
        rows.append({"source": "Midland", "neighbourhood_id": hid, "neighbourhood": g["neighbourhood"].mode().iat[0],
                     "district": counts.index[0], "latitude": round(g["latitude"].median(), 5),
                     "longitude": round(g["longitude"].median(), 5), "listings": len(g),
                     "district_votes": f"{counts.iat[0]}/{len(g)}", "district_method": "listing_coordinates"})
    return pd.DataFrame(rows)


def centaline_neighbourhoods() -> pd.DataFrame:
    h = pd.read_csv(RAW / "centaline_hmas.csv")
    return pd.DataFrame({"source": "Centaline", "neighbourhood_id": "CEN-" + h["hma_id"], "neighbourhood": h["hma"],
                         "district": h["district"], "latitude": h["latitude"], "longitude": h["longitude"],
                         "listings": h["listings_seen"], "district_votes": h["district_votes"],
                         "district_method": h["district_method"]})


def exceptions(allr: pd.DataFrame, hoods: pd.DataFrame, bld: pd.DataFrame) -> pd.DataFrame:
    """Buildings whose real district differs from their neighbourhood's district (about 1% of listings).

    Everything else is placed correctly by the neighbourhood lookup, so the Sheet only needs these rows.
    """
    known = allr.dropna(subset=["district"])
    fallback = known["neighbourhood_id"].map(hoods.set_index("neighbourhood_id")["district"])
    wrong = known[fallback != known["district"]]
    keys = set(wrong["estate"].map(estate_key)) | set(wrong["building_name"].map(estate_key))
    print(f"neighbourhood lookup alone would misplace {len(wrong)} of {len(known)} listings")
    return bld[bld["estate_key"].isin(keys)]


def main():
    allr = latest_scrape()
    mid = allr[allr["source"] == "Midland Realty"]
    full = building_table(mid)
    cen = assign_centaline_districts(allr[allr["source"] == "Centaline Property"], estate_lookup(mid),
                                     pd.read_csv(RAW / "centaline_hmas.csv"))
    allr = pd.concat([mid, cen], ignore_index=True)
    clean_listings(allr).to_csv(OUT / "rental_listings_latest.csv", index=False, encoding="utf-8-sig")
    dest = OUT / "maps"
    dest.mkdir(parents=True, exist_ok=True)
    areas = pd.read_csv(RAW / "midland_dists.csv", dtype={"dist_id": str})
    hoods = pd.concat([midland_neighbourhoods(mid), centaline_neighbourhoods()], ignore_index=True)
    full.to_csv(OUT / "building_lookup_full.csv", index=False, encoding="utf-8-sig")
    bld = exceptions(allr, hoods, full)
    for name, df in [("Map_Midland_Areas", areas), ("Map_Neighbourhood", hoods), ("Map_Building", bld)]:
        df.to_csv(dest / f"{name}.csv", index=False, encoding="utf-8-sig")
        print(name, df.shape)


if __name__ == "__main__":
    main()
