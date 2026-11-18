"""Official government datasets (RVD, C&SD, EPD, LCSD, HKPF)."""
from __future__ import annotations

import io
import re

import pandas as pd

from .common import DISTRICTS, DISTRICT_NAMES, START_MONTH, cached_download, http, month_range, now_hkt

CSD_API = "https://www.censtatd.gov.hk/api/get.php?id={id}&lang=en&full_series=1"
CSD_TABLE_URL = "https://www.censtatd.gov.hk/en/web_table.html?id={id}"


def _csd(table_id: str) -> pd.DataFrame:
    path = cached_download(CSD_API.format(id=table_id), f"csd_{table_id}.json", 24)
    import json
    return pd.DataFrame(json.loads(path.read_text(encoding="utf-8"))["dataSet"])


def _ym(period: str) -> str:
    return f"{period[:4]}-{period[4:6]}"


# ---------------------------------------------------------------- RVD
def rvd_average_rents() -> pd.DataFrame:
    """Monthly average rents by class and region, HK$/m2 saleable area/month (RVD 1.1M)."""
    url = "https://www.rvd.gov.hk/datagovhk/1.1M.csv"
    raw = cached_download(url, "rvd_1.1M.csv", 24).read_bytes().decode("utf-8-sig", "replace")
    df = pd.read_csv(io.StringIO(raw), skiprows=1)
    rows = []
    for _, r in df.iterrows():
        m = re.match(r"(\d{2})-(\d{4})", str(r["Month"]))
        if not m:
            continue
        date = f"{m.group(2)}-{m.group(1)}"
        if date < START_MONTH:
            continue
        for col in df.columns:
            mm = re.match(r"Class ([A-E]) (Hong Kong|Kowloon|New Territories)$", col)
            val = pd.to_numeric(str(r[col]).strip(), errors="coerce") if mm else None
            if not mm or pd.isna(val):
                continue
            remark = str(r.get(col + " - Remarks", "") or "").replace("nan", "")
            rows.append({
                "date": date, "region": "Hong Kong Island" if mm.group(2) == "Hong Kong" else mm.group(2),
                "rvd_class": mm.group(1), "avg_rent_hkd_per_m2": float(val),
                "avg_rent_hkd_per_sqft": round(float(val) / 10.7639, 2),
                "provisional": "P" in remark, "remark": remark,
                "source": "RVD Private Domestic - Average Rents by Class (Monthly) 1.1M", "source_url": url,
            })
    return pd.DataFrame(rows)


def rvd_rental_index() -> pd.DataFrame:
    """Territory-wide private domestic rental index by class (1999 = 100), RVD 1.3M."""
    url = "https://www.rvd.gov.hk/datagovhk/1.3M.csv"
    raw = cached_download(url, "rvd_1.3M.csv", 24).read_bytes().decode("utf-8-sig", "replace")
    df = pd.read_csv(io.StringIO(raw), skiprows=1)
    rows = []
    for _, r in df.iterrows():
        m = re.match(r"(\d{2})-(\d{4})", str(r["Month"]))
        if not m:
            continue
        date = f"{m.group(2)}-{m.group(1)}"
        if date < START_MONTH:
            continue
        for col in df.columns:
            val = pd.to_numeric(str(r[col]).strip(), errors="coerce")
            if col == "Month" or "Remarks" in col or pd.isna(val):
                continue
            rows.append({"date": date, "series": col.strip(), "index_1999_100": float(val),
                         "provisional": "P" in str(r.get(col + " - Remarks", "")),
                         "source": "RVD Private Domestic - Rental Indices by Class (Territory-wide) Monthly 1.3M",
                         "source_url": url})
    return pd.DataFrame(rows)


def rvd_class_of(saleable_sqft) -> str | None:
    """RVD class by saleable area: A <40 m2, B 40-69.9, C 70-99.9, D 100-159.9, E >=160."""
    try:
        m2 = float(saleable_sqft) / 10.7639
    except (TypeError, ValueError):
        return None
    if m2 <= 0:
        return None
    return "A" if m2 < 40 else "B" if m2 < 70 else "C" if m2 < 100 else "D" if m2 < 160 else "E"


# ---------------------------------------------------------------- C&SD
def _dc_name(code: str) -> str | None:
    return DISTRICTS[code][0] if code in DISTRICTS else ("Hong Kong (all districts)" if code == "" else None)


def district_income() -> pd.DataFrame:
    df = _csd("130-06806")
    labels = {
        "MED_DH_INC": "median_monthly_household_income_all",
        "MED_DH_INC_XEI": "median_monthly_household_income_economically_active",
        "MED_DH_INC_XEI_XFDH": "median_monthly_household_income_econ_active_excl_FDH",
        "ADHS": "average_household_size",
    }
    df = df[df["freq"] == "Y"].copy()
    df["district"] = df["DC"].map(_dc_name)
    df = df[df["district"].notna() & (df["period"].astype(int) >= int(START_MONTH[:4]))]
    df["figure"] = pd.to_numeric(df["figure"], errors="coerce")
    wide = df.pivot_table(index=["period", "district"], columns="sv", values="figure").reset_index()
    wide = wide.rename(columns={"period": "year", **labels})
    wide["source"] = "C&SD Table 130-06806 (General Household Survey, by District Council district)"
    wide["source_url"] = CSD_TABLE_URL.format(id="130-06806")
    return wide


def population_density() -> pd.DataFrame:
    df = _csd("110-02001")
    df = df[(df["freq"] == "Y") & df["DC"].isin(list(DISTRICTS))].copy()
    df["district"] = df["DC"].map(lambda c: DISTRICTS[c][0])
    df["figure"] = pd.to_numeric(df["figure"], errors="coerce")
    wide = df.pivot_table(index=["period", "district"], columns="sv", values="figure").reset_index()
    wide = wide.rename(columns={"period": "year", "LA": "land_area_km2", "MYPOPN_LAND": "mid_year_population_000",
                                "POPN_D": "population_density_per_km2"})
    wide = wide[wide["year"].astype(int) >= int(START_MONTH[:4])]
    wide["source"] = "C&SD Table 110-02001"
    wide["source_url"] = CSD_TABLE_URL.format(id="110-02001")
    return wide


def cpi_divisions() -> pd.DataFrame:
    """Monthly Composite CPI (Oct 2019-Sep 2020 = 100) by COICOP division, C&SD Table 510-60003."""
    df = _csd("510-60003")
    df = df[(df["freq"] == "M") & (df["sv"] == "CC_CM_1920") & (df["svDesc"] == "Index")].copy()
    df["date"] = df["period"].map(_ym)
    df = df[df["date"] >= START_MONTH]
    df["index"] = pd.to_numeric(df["figure"], errors="coerce")
    df["division"] = df["COICOPDesc"]
    out = df[["date", "division", "index"]].dropna().sort_values(["division", "date"])
    out["source"] = "C&SD Table 510-60003 Composite CPI by COICOP division"
    out["source_url"] = CSD_TABLE_URL.format(id="510-60003")
    return out.reset_index(drop=True)


# ---------------------------------------------------------------- Food retail prices (CPI report Table 3.10 / Table 8)
WBR = "https://www.censtatd.gov.hk/wbr/B1060001/{e}/data/"
CPI_PDF = "https://www.censtatd.gov.hk/en/data/stat_report/product/B1060001/att/{e}B0100.pdf"
FOOD_UNITS = {"Apple": "HK$ each", "Orange": "HK$ each", "Hen eggs": "HK$ each"}


def _food_item_names() -> dict[str, str]:
    j = http.json(WBR.format(e="B10600012026MM09") + "en/table_CPI_R_3_10_lang.json")
    cc = j["cv_list"]["FOOD"]["ccg_list"]["WBR_1"]["cc_list"]
    return {k: v["def_class_code_desc"] for k, v in cc.items()}


def _unit(item: str) -> str:
    for k, u in FOOD_UNITS.items():
        if item.startswith(k):
            return u
    return "HK$/kg"


def _food_from_wbr(names: dict[str, str]) -> list[dict]:
    rows = {}
    end = now_hkt().strftime("%Y-%m")
    for ym in month_range("2026-01", end):
        e = f"B1060001{ym[:4]}MM{ym[5:]}"
        data = {}
        for sv in ("AVGPRICE", "MINPRICE", "MAXPRICE"):
            r = http.get(WBR.format(e=e) + f"MDT_54_CPI_R_3_10_{sv}_Raw_1dp_hkdkg_d.csv")
            if r.status_code != 200:
                break
            data[sv] = pd.read_csv(io.StringIO(r.text))
        if len(data) < 3:
            continue
        for sv, df in data.items():
            for _, x in df.iterrows():
                date = f"{int(x['CCYY']):04d}-{int(x['MM']):02d}"
                item = names.get(str(int(x["FOOD"])), str(x["FOOD"]))
                key = (date, item)
                rows.setdefault(key, {"date": date, "item": item, "unit": _unit(item), "report": e})
                rows[key][{"AVGPRICE": "avg_price", "MINPRICE": "min_price", "MAXPRICE": "max_price"}[sv]] = float(x["obs_value"])
                rows[key]["report"] = e
                rows[key]["source_url"] = WBR.format(e=e) + "MDT_54_CPI_R_3_10_AVGPRICE_Raw_1dp_hkdkg_d.csv"
    return list(rows.values())


def _food_from_pdfs(names_in_order: list[str]) -> list[dict]:
    import pdfplumber
    rows = {}
    months = [m for m in month_range(START_MONTH, "2023-05") if int(m[5:]) % 2 == 0] + ["2023-05"]
    for ym in months:
        e = f"B1060001{ym[:4]}MM{ym[5:]}"
        try:
            path = cached_download(CPI_PDF.format(e=e), f"cpi_{ym}.pdf", 24 * 3650)
        except Exception as ex:
            print("  pdf missing", e, ex)
            continue
        with pdfplumber.open(path) as pdf:
            text = None
            for page in pdf.pages[35:]:
                t = page.extract_text() or ""
                if "Average retail prices and price ranges of selected food items" in t and "Long grain" in t:
                    text = t
                    break
        if not text:
            print("  table not found", e)
            continue
        lines = [l for l in text.splitlines() if len(re.findall(r"\d+\.\d", l)) >= 6]
        if len(lines) != len(names_in_order):
            print(f"  {e}: expected {len(names_in_order)} item rows, got {len(lines)}")
            continue
        prev = month_range("2000-01", ym)[-2]
        for item, line in zip(names_in_order, lines):
            nums = [float(n) for n in re.findall(r"\d+\.\d", line)]
            for date, (a, lo, hi) in ((ym, nums[0:3]), (prev, nums[3:6])):
                if date < START_MONTH:
                    continue
                if (date, item) in rows and date != ym:
                    continue
                rows[(date, item)] = {"date": date, "item": item, "unit": _unit(item), "avg_price": a,
                                      "min_price": lo, "max_price": hi, "report": e,
                                      "source_url": CPI_PDF.format(e=e)}
    return list(rows.values())


def food_retail_prices(cpi: pd.DataFrame) -> pd.DataFrame:
    """Official average retail prices of 22 food items, 2021-01 onward; gap months estimated via CPI food index."""
    names = _food_item_names()
    order = [names[str(i)] for i in range(1, len(names) + 1)]
    obs = pd.DataFrame(_food_from_pdfs(order) + _food_from_wbr(names))
    obs["data_type"] = "observed"
    obs["method"] = "C&SD Monthly Retail Price Survey (CPI report Table 3.10 / Table 8)"
    obs["confidence"] = "high"

    food_cpi = cpi[cpi["division"] == "Food and non-alcoholic beverages"].set_index("date")["index"]
    end = max(obs["date"].max(), food_cpi.index.max())
    est_rows = []
    for item, g in obs.groupby("item"):
        g = g.set_index("date").sort_index()
        have = set(g.index)
        months = month_range(START_MONTH, end)
        for m in months:
            if m in have or m not in food_cpi.index:
                continue
            before = [d for d in g.index if d < m]
            after = [d for d in g.index if d > m]
            if not before:
                continue
            t0 = before[-1]
            p0 = g.loc[t0, "avg_price"]
            est = p0 * food_cpi[m] / food_cpi[t0]
            if after and after[0] in food_cpi.index:
                t1 = after[0]
                p1 = g.loc[t1, "avg_price"]
                drift = p1 / (p0 * food_cpi[t1] / food_cpi[t0])
                frac = (months.index(m) - months.index(t0)) / (months.index(t1) - months.index(t0))
                est *= drift ** frac
                how = (f"CPI food-index path from {t0} observed price, reconciled geometrically to {t1} observed price")
            else:
                how = f"Carried forward from {t0} observed price using CPI food index"
            est_rows.append({"date": m, "item": item, "unit": g.loc[t0, "unit"], "avg_price": round(est, 1),
                             "min_price": None, "max_price": None, "report": "", "source_url": "",
                             "data_type": "estimated", "method": how, "confidence": "medium"})
    out = pd.concat([obs, pd.DataFrame(est_rows)], ignore_index=True).sort_values(["item", "date"])
    out["source"] = "C&SD Monthly Report on the Consumer Price Index"
    return out.reset_index(drop=True)


# ---------------------------------------------------------------- Air quality (EPD AQHI)
AQHI_STATIONS = {
    "Central/Western": ("Central and Western", "general"), "Southern": ("Southern", "general"),
    "Eastern": ("Eastern", "general"), "Kwun Tong": ("Kwun Tong", "general"),
    "Sham Shui Po": ("Sham Shui Po", "general"), "Kwai Chung": ("Kwai Tsing", "general"),
    "Tsuen Wan": ("Tsuen Wan", "general"), "Tseung Kwan O": ("Sai Kung", "general"),
    "Yuen Long": ("Yuen Long", "general"), "Tuen Mun": ("Tuen Mun", "general"),
    "Tung Chung": ("Islands", "general"), "Tai Po": ("Tai Po", "general"), "Sha Tin": ("Sha Tin", "general"),
    "North": ("North", "general"), "Tap Mun": ("Tai Po", "rural"),
    "Causeway Bay": ("Wan Chai", "roadside"), "Central": ("Central and Western", "roadside"),
    "Mong Kok": ("Yau Tsim Mong", "roadside"), "Kowloon City": ("Kowloon City", "general"),
    "Wong Tai Sin": ("Wong Tai Sin", "general"),
}
# Districts without their own general station use the nearest comparable stations (flagged as estimated).
AQHI_PROXY = {"Wan Chai": ["Causeway Bay", "Eastern"], "Yau Tsim Mong": ["Mong Kok", "Sham Shui Po"],
              "Kowloon City": ["Sham Shui Po", "Kwun Tong"], "Wong Tai Sin": ["Kwun Tong", "Sham Shui Po"]}


def aqhi_monthly() -> pd.DataFrame:
    rows = []
    end = now_hkt().strftime("%Y-%m")
    for ym in month_range(START_MONTH, end):
        url = f"https://www.aqhi.gov.hk/epd/ddata/html/history/{ym[:4]}/{ym[:4]}{ym[5:]}_Eng.csv"
        try:
            path = cached_download(url, f"aqhi_{ym}.csv", 24 if ym >= end else 24 * 3650)
        except Exception:
            continue
        text = path.read_bytes().decode("utf-8-sig", "replace")
        if "Date,Hour" not in text:
            path.unlink(missing_ok=True)
            continue
        body = text[text.index("Date,Hour"):]
        df = pd.read_csv(io.StringIO(body), dtype=str)
        for st in df.columns[2:]:
            vals = pd.to_numeric(df[st].astype(str).str.replace("*", "", regex=False).str.strip(), errors="coerce").dropna()
            if vals.empty:
                continue
            district, kind = AQHI_STATIONS.get(st, (None, "general"))
            rows.append({"date": ym, "station": st, "station_type": kind, "district": district,
                         "mean_aqhi": round(vals.mean(), 2), "pct_hours_high_7plus": round((vals >= 7).mean() * 100, 1),
                         "hours": int(vals.size), "source": "EPD Past record of AQHI (hourly)", "source_url": url})
    return pd.DataFrame(rows)


def aqhi_by_district(aq: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for ym, g in aq.groupby("date"):
        g = g.set_index("station")
        for d in DISTRICT_NAMES:
            own = g[(g["district"] == d) & (g["station_type"] == "general")]
            if not own.empty:
                rows.append({"date": ym, "district": d, "mean_aqhi": round(own["mean_aqhi"].mean(), 2),
                             "pct_hours_high_7plus": round(own["pct_hours_high_7plus"].mean(), 1),
                             "stations": ", ".join(own.index), "data_type": "observed"})
                continue
            proxies = [s for s in AQHI_PROXY.get(d, []) if s in g.index]
            if proxies:
                p = g.loc[proxies]
                rows.append({"date": ym, "district": d, "mean_aqhi": round(p["mean_aqhi"].mean(), 2),
                             "pct_hours_high_7plus": round(p["pct_hours_high_7plus"].mean(), 1),
                             "stations": "proxy: " + ", ".join(proxies), "data_type": "estimated"})
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- LCSD facilities
LCSD_FILES = ["ar", "bbp", "bbqs", "bkbc", "bmtc", "bvbc", "cgatp", "cgf", "cgntp", "cpr", "ctg", "dgpg", "fitrm", "fw",
              "gbc", "hbc", "hgatp", "hssp5", "hssp7", "jtft", "mbp", "mcpa", "nbc", "oat", "ottt", "pefac", "rhc",
              "rpatp", "rpntp", "rsr", "rst", "sbg", "sc", "sg", "sp", "sp11atp", "sp11ntp", "sp7atp", "sp7ntp", "tc",
              "tpc", "vbc", "beaches", "bg", "ipfp", "ofe", "scf", "swimming-pools", "wsc"]


def _norm_district(s: str) -> str | None:
    s = (s or "").lower().replace("&", "and").replace("district", "").strip()
    s = re.sub(r"\s+", " ", s)
    for d in DISTRICT_NAMES:
        if s == d.lower() or s.replace(" ", "") == d.lower().replace(" ", ""):
            return d
    alias = {"central/western": "Central and Western", "central and western": "Central and Western",
             "kwai chung": "Kwai Tsing", "tsing yi": "Kwai Tsing", "eastern": "Eastern", "north": "North",
             "shatin": "Sha Tin", "saikung": "Sai Kung", "yau tsim": "Yau Tsim Mong", "outlying islands": "Islands"}
    return alias.get(s)


def lcsd_facilities() -> pd.DataFrame:
    import json
    rows = []
    for code in LCSD_FILES:
        url = f"https://www.lcsd.gov.hk/datagovhk/facility/facility-{code}.json"
        try:
            path = cached_download(url, f"lcsd_{code}.json", 24 * 30)
            data = json.loads(path.read_bytes().decode("utf-8-sig", "replace"))
        except Exception:
            continue
        if not isinstance(data, list):
            continue
        for x in data:
            d = _norm_district(x.get("District_en", ""))
            rows.append({"facility_type": code, "district": d, "name": x.get("Name_en"), "address": x.get("Address_en"),
                         "source_url": url})
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- Crime (territory-wide only)
def crime_territory() -> pd.DataFrame:
    url = "https://www.police.gov.hk/info/doc/crime_details.csv"
    raw = cached_download(url, "crime_details.csv", 24 * 7).read_bytes()
    for enc in ("utf-8-sig", "big5hkscs", "cp950"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    df = pd.read_csv(io.StringIO(text))
    cols = []
    for i, c in enumerate(df.columns):
        eng = c.split("/")[-1].strip() if "/" in c else re.sub(r"[^\x00-\x7f]", "", c).strip()
        if eng.lower().startswith("crime rate"):
            eng = cols[-1] + " - rate per 100,000"
        cols.append(eng or c)
    df.columns = cols
    df = df.rename(columns={cols[0]: "year"})
    df = df[pd.to_numeric(df["year"], errors="coerce") >= 2017]
    df["source"] = "Hong Kong Police Force - Crime Statistics in Detail"
    df["source_url"] = url
    return df.reset_index(drop=True)
