"""Closest geographic grain for CPI, food prices and crime — without inventing fake district copies.

Official findings (checked online 13 Nov 2026):
  CPI / food retail: C&SD does NOT publish by District Council district
    (LegCo written reply 14 Dec 2011, LCQ12: "The Administration does not compile data on prices
    of basic food items in the CPIs by District Council districts.")
  Crime: open data is by HKPF region (5 land regions + Marine), not by the 18 DC districts
    (C&SD table 940-92031; police.gov.hk crime maps).

What this module builds:
  CPI_By_RVD_Region     – ESTIMATED. 3 RVD regions (HK Island / Kowloon / New Territories).
                          Non-housing = territory CPI; housing = territory housing CPI × (region rent / HK rent).
  Crime_By_Police_Region – OBSERVED. Persons arrested by HKPF region, yearly.

It deliberately does NOT write Food_By_District or Crime_By_District that would paste the same
territory / region number into every DC district.
"""
from __future__ import annotations

import json

import pandas as pd

from . import official as o
from .common import RAW

CPI_WEIGHTS = {
    "Food and non-alcoholic beverages": 0.27,
    "Housing, water, electricity, gas and other fuels": 0.36,
    "Transport": 0.08,
    "Restaurants and accommodation services": 0.11,
    "Recreation, sport and culture": 0.04,
    "Clothing and footwear": 0.03,
    "Furnishings, household equipment and routine household maintenance": 0.03,
    "Health": 0.03,
    "Education services": 0.02,
    "Information and communication": 0.02,
    "Alcoholic beverages and tobacco": 0.005,
    "Insurance and financial services": 0.01,
    "Personal care, social protection and miscellaneous goods and services": 0.025,
}

# Which DC districts sit in which police region (for reference / README; not used to invent crime rows).
POLICE_REGION = {
    "Central and Western": "Hong Kong Island", "Wan Chai": "Hong Kong Island", "Eastern": "Hong Kong Island",
    "Southern": "Hong Kong Island",
    "Yau Tsim Mong": "Kowloon West", "Sham Shui Po": "Kowloon West", "Kowloon City": "Kowloon West",
    "Wong Tai Sin": "Kowloon East", "Kwun Tong": "Kowloon East", "Sai Kung": "Kowloon East",
    "Tsuen Wan": "New Territories South", "Kwai Tsing": "New Territories South", "Sha Tin": "New Territories South",
    "Islands": "New Territories South",
    "Tai Po": "New Territories North", "North": "New Territories North", "Yuen Long": "New Territories North",
    "Tuen Mun": "New Territories North",
}


def cpi_by_rvd_region(cpi: pd.DataFrame | None = None, rents: pd.DataFrame | None = None) -> pd.DataFrame:
    """Monthly CPI proxy for the 3 RVD regions. Numbers differ by region because private rents differ."""
    cpi = o.cpi_divisions() if cpi is None else cpi
    rents = o.rvd_average_rents() if rents is None else rents
    wide = cpi.pivot_table(index="date", columns="division", values="index")
    reg = rents.groupby(["date", "region"])["avg_rent_hkd_per_m2"].mean().unstack("region")
    hk = reg.mean(axis=1)
    housing_w = CPI_WEIGHTS["Housing, water, electricity, gas and other fuels"]
    rows = []
    for region in ("Hong Kong Island", "Kowloon", "New Territories"):
        factor = (reg[region] / hk).reindex(wide.index)
        for date, row in wide.iterrows():
            f = float(factor.get(date, 1) or 1)
            out = {"date": date, "rvd_region": region, "housing_rent_factor": round(f, 4),
                   "data_type": "ESTIMATED",
                   "method": ("Official CPI is territory-wide only. Proxy: non-housing divisions = territory CPI; "
                              "housing division = territory housing CPI × (RVD region mean rent / HK mean rent); "
                              "Total = territory Total with housing weight re-scaled. Not a DC-district CPI.")}
            for div, w in CPI_WEIGHTS.items():
                if div not in row or pd.isna(row[div]):
                    continue
                out[div] = round(float(row[div]) * (f if "Housing" in div else 1.0), 1)
            if "Total" in row and not pd.isna(row["Total"]):
                out["Total"] = round(float(row["Total"]) * ((1 - housing_w) + housing_w * f), 1)
            rows.append(out)
    cols = ["date", "rvd_region", "housing_rent_factor", "Total"] + list(CPI_WEIGHTS) + ["data_type", "method"]
    return pd.DataFrame(rows)[cols]


def crime_by_police_region() -> pd.DataFrame:
    """Persons arrested for crime by HKPF region (C&SD table 940-92031). Observed."""
    path = RAW / "csd_940-92031.json"
    if not path.exists():
        from .common import http
        path.write_bytes(http.get("https://www.censtatd.gov.hk/api/get.php",
                                  params={"id": "940-92031", "lang": "en", "full_series": 1}).content)
    ds = json.loads(path.read_text(encoding="utf-8"))["dataSet"]
    rows = []
    for r in ds:
        if r["OFF"] != "" or r["AGE"] != "" or r["SEX"] != "" or r["HKPF_REGION"] == "":
            continue
        year = int(r["period"])
        if year < 2021:
            continue
        rows.append({"year": year, "police_region": r["HKPF_REGIONDesc"], "police_region_code": r["HKPF_REGION"],
                     "persons_arrested": int(r["figure"]), "data_type": "observed",
                     "source": "C&SD table 940-92031",
                     "source_url": "https://www.censtatd.gov.hk/en/web_table.html?id=940-92031"})
    return pd.DataFrame(rows).sort_values(["year", "police_region"]).reset_index(drop=True)


def police_region_of_district() -> pd.DataFrame:
    """Lookup: which DC district sits in which police region (reference only)."""
    return pd.DataFrame([{"district": d, "police_region": r} for d, r in POLICE_REGION.items()])
