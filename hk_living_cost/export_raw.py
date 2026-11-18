"""Download every official raw dataset and save one compact table per Google Sheet tab.

Run:  python -m hk_living_cost.export_raw
Writes output/raw_official.xlsx (all tabs) and output/sheet_tabs/<tab>.json (rows for the Sheets API).
"""
import json
import math

import pandas as pd

from . import official as o
from .common import DISTRICT_NAMES, OUT

TABS = OUT / "sheet_tabs"
TABS.mkdir(exist_ok=True)


def _clean(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return ""
    if hasattr(v, "item"):
        v = v.item()
    return v


def save(name: str, df: pd.DataFrame, sheets: dict):
    rows = [list(df.columns)] + [[_clean(v) for v in r] for r in df.itertuples(index=False)]
    (TABS / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    sheets[name] = df
    print(f"  {name}: {len(df)} rows x {len(df.columns)} cols")


def main():
    sheets: dict[str, pd.DataFrame] = {}

    rents = o.rvd_average_rents()
    w = rents.pivot_table(index="date", columns=["region", "rvd_class"], values="avg_rent_hkd_per_m2")
    w.columns = [f"{r} - Class {c}" for r, c in w.columns]
    prov = rents.groupby("date")["provisional"].any().map({True: "provisional", False: ""})
    w.insert(0, "status", prov)
    save("RVD_Avg_Rent_m2", w.reset_index(), sheets)

    idx = o.rvd_rental_index()
    w = idx.pivot_table(index="date", columns="series", values="index_1999_100").reset_index()
    save("RVD_Rental_Index", w, sheets)

    inc = o.district_income()
    cols = ["year", "district", "median_monthly_household_income_all", "median_monthly_household_income_economically_active",
            "median_monthly_household_income_econ_active_excl_FDH", "average_household_size"]
    save("Income_District", inc[cols].sort_values(["year", "district"]), sheets)

    pop = o.population_density()
    save("Population_Density", pop[["year", "district", "land_area_km2", "mid_year_population_000",
                                    "population_density_per_km2"]].sort_values(["year", "district"]), sheets)

    cpi = o.cpi_divisions()
    save("CPI_Monthly", cpi.pivot_table(index="date", columns="division", values="index").reset_index(), sheets)

    food = o.food_retail_prices(cpi)
    w = food.pivot_table(index="date", columns="item", values="avg_price")
    order = food.drop_duplicates("item")[["item", "unit"]]
    w = w[[i for i in order["item"] if i in w.columns]]
    w.columns = [f"{i} ({u})" for i, u in zip(w.columns, order.set_index("item").loc[w.columns, "unit"])]
    status = food.groupby("date")["data_type"].agg(lambda s: "observed" if (s == "observed").all() else "ESTIMATED")
    w.insert(0, "data_type", status)
    save("Food_Retail_Prices", w.reset_index(), sheets)
    save("Food_Prices_Long", food[["date", "item", "unit", "avg_price", "min_price", "max_price", "data_type",
                                   "confidence", "method", "source_url"]], sheets)

    aq = o.aqhi_monthly()
    save("AQHI_By_Station", aq.pivot_table(index="date", columns="station", values="mean_aqhi").reset_index(), sheets)
    ad = o.aqhi_by_district(aq)
    w = ad.pivot_table(index="date", columns="district", values="mean_aqhi")
    save("AQHI_By_District", w[[d for d in DISTRICT_NAMES if d in w.columns]].reset_index(), sheets)

    fac = o.lcsd_facilities()
    fac = fac[fac["district"].notna()]
    labels = {"bkbc": "basketball", "bmtc": "badminton", "sc": "sports_centres", "swimming-pools": "swimming_pools",
              "tc": "tennis", "jtft": "jogging_tracks", "fw": "fitness_walking", "ofe": "outdoor_fitness",
              "pefac": "kids_play", "dgpg": "pet_gardens", "bbqs": "bbq_sites", "beaches": "beaches",
              "sg": "sports_grounds", "fitrm": "fitness_rooms"}
    w = fac.assign(facility=fac["facility_type"].map(labels).fillna("other")).pivot_table(
        index="district", columns="facility", values="name", aggfunc="count", fill_value=0)
    w.insert(0, "total_facilities", w.sum(axis=1))
    p25 = pop[pop["year"] == pop["year"].max()].set_index("district")["mid_year_population_000"]
    w.insert(1, "facilities_per_10k_residents", (w["total_facilities"] / (p25 / 10)).round(2))
    save("LCSD_Facilities", w.reset_index(), sheets)

    save("Crime_HK_Territory", o.crime_territory().drop(columns=["source", "source_url"]), sheets)

    with pd.ExcelWriter(OUT / "raw_official.xlsx") as xw:
        for name, df in sheets.items():
            df.to_excel(xw, sheet_name=name[:31], index=False)
    print("saved output/raw_official.xlsx")


if __name__ == "__main__":
    main()
