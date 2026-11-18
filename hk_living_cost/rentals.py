"""Live rental listing scrapers: Midland Realty (full market, JSON API) and Centaline (latest 24 per neighbourhood, HTML cards)."""
from __future__ import annotations

import re

import pandas as pd
from bs4 import BeautifulSoup

from .common import DISTRICT_NAMES, RAW, district_of, http, now_hkt
from .official import rvd_class_of

MIDLAND_PAGE = "https://www.midland.com.hk/en/list/rent"
MIDLAND_API = ("https://data.midland.com.hk/search/v2/properties?ad=true&hash=true&lang=en&currency=HKD&unit=feet"
               "&search_behavior=normal&tx_type=L&page={page}&limit=100")
CENTALINE_LIST = "https://hk.centanet.com/findproperty/en/list/rent?hmas={hma}"
ALS_URL = "https://www.als.gov.hk/lookup"

LISTING_COLUMNS = [
    "listing_id", "source", "date_collected", "district", "neighbourhood", "neighbourhood_id", "source_district",
    "estate", "building_name", "latitude", "longitude", "monthly_rent", "size_sqft", "area_basis", "rent_per_sqft",
    "rvd_class", "bedrooms", "bathrooms", "furnished", "property_type", "features", "listing_updated", "source_url",
]


def _num(s):
    try:
        return float(str(s).replace(",", ""))
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- Midland
def midland_token() -> str:
    html = http.get(MIDLAND_PAGE).text
    m = re.search(r"eyJhbGci[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+", html)
    if not m:
        raise RuntimeError("Midland guest token not found in page")
    return m.group(0)


def midland_row(x: dict, collected: str) -> dict:
    loc = x.get("location") or {}
    area = x.get("net_area") or None
    basis = "saleable" if area else ""
    if not area and x.get("area"):
        area, basis = x["area"], "gross"
    rent = x.get("rent_hkd") or x.get("rent") or None
    misc = ", ".join(m.get("name", "") for m in (x.get("misc") or {}).get("rent", []))
    sm = x.get("int_sm_district") or {}
    return {
        "listing_id": "MID-" + x["serial_no"], "source": "Midland Realty", "date_collected": collected,
        "district": district_of(loc.get("lat"), loc.get("lon")),
        "neighbourhood": sm.get("name"), "neighbourhood_id": "MID-" + str(sm.get("id", "")),
        "source_district": (x.get("int_district") or {}).get("name"),
        "estate": (x.get("estate") or {}).get("name"),
        "building_name": (x.get("phase") or {}).get("name") or (x.get("building") or {}).get("name"),
        "latitude": loc.get("lat"), "longitude": loc.get("lon"),
        "monthly_rent": rent, "size_sqft": area, "area_basis": basis,
        "rent_per_sqft": round(rent / area, 1) if rent and area else None,
        "rvd_class": rvd_class_of(area) if basis == "saleable" else None,
        "bedrooms": x.get("bedroom"), "bathrooms": x.get("bathroom"),
        "furnished": "Yes" if "furnish" in misc.lower() else "",
        "property_type": "HOS" if x.get("hos") else "Private residential",
        "features": misc, "listing_updated": (x.get("update_date") or "")[:10], "source_url": x.get("url_desc"),
    }


def _midland_headers() -> dict:
    return {"authorization": "Bearer " + midland_token(), "referer": "https://www.midland.com.hk/",
            "accept": "application/json"}


def discover_midland_dists(headers: dict) -> pd.DataFrame:
    """Midland district ids (`dist_ids` filter), cached in raw/midland_dists.csv.

    The API refuses pages beyond 100 (10,000 listings), so the full market must be fetched district by district.
    Ids are found by sampling the first 100 pages, then probing the next codes in each numbered group.
    """
    cache = RAW / "midland_dists.csv"
    if cache.exists():
        return pd.read_csv(cache, dtype={"dist_id": str})
    seen = {}
    for page in range(1, 101):
        res = http.json(MIDLAND_API.format(page=page), headers=headers, delay=0.3).get("result") or []
        if not res:
            break
        for x in res:
            di = x.get("district") or {}
            if di.get("id"):
                seen.setdefault(di["id"], (di.get("name"), (x.get("region") or {}).get("name")))
    probes = {f"{k[:4]}{int(k[4:]) + i:02d}" for k in seen for i in (1, 2)}
    probes |= {f"{k[:2]}{int(k[2:4]) + 1:02d}01" for k in seen}
    for k in sorted(probes - set(seen)):
        d = http.json(MIDLAND_API.format(page=1) + "&dist_ids=" + k, headers=headers, delay=0.3)
        res = d.get("result") or []
        if d.get("count") and res:
            seen[k] = ((res[0].get("district") or {}).get("name"), (res[0].get("region") or {}).get("name"))
    rows = []
    for k, (name, region) in sorted(seen.items()):
        count = http.json(MIDLAND_API.format(page=1) + "&dist_ids=" + k, headers=headers, delay=0.3).get("count")
        rows.append({"dist_id": k, "name": name, "region": region, "count": count})
    df = pd.DataFrame(rows)
    df.to_csv(cache, index=False)
    return df


def scrape_midland(max_pages: int | None = None) -> pd.DataFrame:
    headers = _midland_headers()
    collected = now_hkt().strftime("%Y-%m-%d %H:%M")
    total = http.json(MIDLAND_API.format(page=1), headers=headers, delay=0.6).get("count", 0)
    rows = []
    for dist in discover_midland_dists(headers)["dist_id"]:
        page = 1
        while True:
            d = http.json(MIDLAND_API.format(page=page) + "&dist_ids=" + dist, headers=headers, delay=0.6)
            res = d.get("result") or []
            rows += [midland_row(x, collected) for x in res if x.get("serial_no")]
            if not res or page * 100 >= d.get("count", 0) or (max_pages and page >= max_pages):
                break
            page += 1
    df = pd.DataFrame(rows, columns=LISTING_COLUMNS).drop_duplicates("listing_id")
    print(f"  midland: {len(df)} unique listings (site total {total})")
    return df


# ---------------------------------------------------------------- Centaline (server-rendered listing cards)
def parse_centaline_cards(html: str, hma_id: str, collected: str) -> list[dict]:
    soup = BeautifulSoup(html, "lxml")
    rows = []
    for card in soup.select("div.list"):
        a = card.select_one('a[href*="/findproperty/en/detail/"]')
        if not a:
            continue
        href = a["href"].split("?")[0]
        ref = href.rsplit("_", 1)[-1]
        text = card.get_text(" | ", strip=True)
        rent = re.search(r"Rent \| \$ \| ([\d,]+)", text)
        if not rent:
            continue
        sa = re.search(r"S\.A\.(?: \| S\.A\.)? \| ([\d,]+) ?ft²", text)
        gfa = re.search(r"GFA(?: \| GFA)? \| ([\d,]+) ?ft²", text)
        area, basis = (_num(sa.group(1)), "saleable") if sa else ((_num(gfa.group(1)), "gross") if gfa else (None, ""))
        rooms = re.search(r"(\d+) Rooms?", text)
        title = card.select_one(".title-lg")
        hma = card.select_one(".area")
        r = _num(rent.group(1))
        full_title = title.get_text(strip=True) if title else None
        rows.append({
            "listing_id": "CEN-" + ref, "source": "Centaline Property", "date_collected": collected,
            "district": None, "neighbourhood": hma.get_text(strip=True) if hma else None, "neighbourhood_id": "CEN-" + hma_id,
            "source_district": None, "estate": full_title.split("・")[0].strip() if full_title else None,
            "building_name": full_title, "latitude": None, "longitude": None,
            "monthly_rent": r, "size_sqft": area, "area_basis": basis,
            "rent_per_sqft": round(r / area, 1) if r and area else None,
            "rvd_class": rvd_class_of(area) if basis == "saleable" else None,
            "bedrooms": int(rooms.group(1)) if rooms else (0 if "Studio" in text else None), "bathrooms": None,
            "furnished": "", "property_type": "Private residential",
            "features": ", ".join(t.get_text(strip=True) for t in card.select(".tag span")),
            "listing_updated": "", "source_url": "https://hk.centanet.com" + href,
        })
    return rows


def als_district(query: str) -> tuple[str | None, float | None, float | None]:
    """Official district + lat/lon for a building or place name via the government Address Lookup Service."""
    try:
        d = http.json(ALS_URL, params={"q": query, "n": 1}, headers={"Accept": "application/json"}, delay=0.3)
        a = d["SuggestedAddress"][0]["Address"]["PremisesAddress"]
    except (KeyError, IndexError, ValueError, OSError):
        return None, None, None
    raw = a.get("EngPremisesAddress", {}).get("EngDistrict", {}).get("DcDistrict", "")
    key = raw.upper().replace(" DISTRICT", "").replace("&", "AND").strip()
    name = next((n for n in DISTRICT_NAMES if n.upper() == key), None)
    geo = (a.get("GeospatialInformation") or [{}])
    geo = geo[0] if isinstance(geo, list) else geo
    return name, _num(geo.get("Latitude")), _num(geo.get("Longitude"))


def estate_key(name) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name).lower()) if name else ""


GENERIC_NAME = re.compile(r"^(block|blk|tower|phase|house|stage|wing|seat|villa|garden|court|building)[a-z0-9]{0,4}$")


def building_table(midland: pd.DataFrame) -> pd.DataFrame:
    """Building/estate name -> district, lat, lon from Midland listings (districts come from coordinates).

    Names like "Block 1" or "Phase 2" exist in hundreds of estates, so generic names are skipped, and a name is only
    kept when at least 95% of its listings fall in one district.
    """
    named = pd.concat([midland.assign(name=midland["estate"]), midland.assign(name=midland["building_name"])])
    named = named.dropna(subset=["name", "district"])
    named["estate_key"] = named["name"].map(estate_key)
    named = named[(named["estate_key"] != "") & ~named["estate_key"].str.match(GENERIC_NAME)]
    named = named.drop_duplicates(["estate_key", "listing_id"])
    out = named.groupby("estate_key").agg(
        estate=("name", lambda s: s.mode().iat[0]), district=("district", lambda s: s.mode().iat[0]),
        purity=("district", lambda s: s.value_counts(normalize=True).iat[0]),
        latitude=("latitude", "median"), longitude=("longitude", "median"), listings=("listing_id", "count"),
    ).reset_index()
    out = out[out["purity"] >= 0.95].drop(columns="purity")
    return out.round({"latitude": 5, "longitude": 5})


def estate_lookup(midland: pd.DataFrame) -> dict:
    t = building_table(midland)
    return {k: (d, la, lo) for k, d, la, lo in zip(t["estate_key"], t["district"], t["latitude"], t["longitude"])}


# Neighbourhoods whose few listings were all in buildings elsewhere, so the building vote gave the wrong district.
MANUAL_HMA_DISTRICT = {
    "HMA086": "Yuen Long",  # Hung Shui Kiu South New Development Area: 2 cards, both Tseung Kwan O buildings
    "HMA122": "Yuen Long",  # Deep Bay: 2 cards, 1 Kowloon City building
}


def apply_manual_hma_districts(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    fix = df["hma_id"].isin(MANUAL_HMA_DISTRICT)
    df.loc[fix, "district"] = df.loc[fix, "hma_id"].map(MANUAL_HMA_DISTRICT)
    df.loc[fix, ["latitude", "longitude"]] = None
    df.loc[fix, "district_method"] = "manual_override"
    return df


def discover_centaline_hmas(estates: dict, first: int = 1, last: int = 260) -> pd.DataFrame:
    """One-off scan of Centaline neighbourhood (HMA) codes, cached in raw/centaline_hmas.csv.

    An unknown code returns a single featured card, so a code is real when it returns 2+ cards that mostly share one
    neighbourhood name. District = majority vote of the cards' buildings, matched to Midland buildings first and to
    the government Address Lookup Service only when no Midland match exists (its fuzzy matches are less reliable).
    """
    cache = RAW / "centaline_hmas.csv"
    if cache.exists():
        return pd.read_csv(cache)
    found = []
    for i in range(first, last + 1):
        hma = f"HMA{i:03d}"
        cards = parse_centaline_cards(http.get(CENTALINE_LIST.format(hma=hma), delay=1.1).text, hma, "")
        names = [c["neighbourhood"] for c in cards if c["neighbourhood"]]
        if len(names) < 2:
            continue
        name = max(set(names), key=names.count)
        if names.count(name) < len(names) / 2:
            continue
        mine = [c for c in cards if c["neighbourhood"] == name]
        hits = [estates[estate_key(c["estate"])] for c in mine if estate_key(c["estate"]) in estates]
        method = "midland_building_match"
        if not hits:
            hits = [h for h in (als_district(f'{c["estate"]}, {name}') for c in mine[:5]) if h[0]]
            method = "address_lookup_service"
        dists = [h[0] for h in hits]
        district = max(set(dists), key=dists.count) if dists else None
        pts = [h for h in hits if h[0] == district]
        found.append({"hma_id": hma, "hma": name, "district": district,
                      "latitude": round(sum(p[1] for p in pts) / len(pts), 5) if pts else None,
                      "longitude": round(sum(p[2] for p in pts) / len(pts), 5) if pts else None,
                      "district_votes": f"{dists.count(district)}/{len(dists)}" if dists else "0/0",
                      "district_method": method if dists else "none", "listings_seen": len(cards)})
        print("  centaline", hma, name, district, found[-1]["district_votes"], method)
    df = pd.DataFrame(found)
    if df.empty:
        raise RuntimeError("Centaline scan found no neighbourhoods - page layout may have changed")
    df = apply_manual_hma_districts(df)
    df.to_csv(cache, index=False)
    return df


def scrape_centaline(hmas: pd.DataFrame) -> pd.DataFrame:
    collected = now_hkt().strftime("%Y-%m-%d %H:%M")
    rows = []
    for hma in hmas["hma_id"]:
        try:
            html = http.get(CENTALINE_LIST.format(hma=hma), delay=1.1).text
        except Exception as e:
            print("  centaline error", hma, e)
            continue
        rows += parse_centaline_cards(html, hma, collected)
    print(f"  centaline: {len(rows)} listings from {len(hmas)} neighbourhoods")
    return pd.DataFrame(rows, columns=LISTING_COLUMNS).drop_duplicates("listing_id")


def assign_centaline_districts(cen: pd.DataFrame, estates: dict, hmas: pd.DataFrame) -> pd.DataFrame:
    """District + position per Centaline listing: its building matched to Midland, else its neighbourhood's."""
    cen = cen.copy()
    match = cen["estate"].map(estate_key).map(estates).fillna(cen["building_name"].map(estate_key).map(estates))
    by_hma = hmas.set_index("hma_id")
    hma_ids = cen["neighbourhood_id"].str.replace("CEN-", "")
    cen["district"] = match.str[0].fillna(hma_ids.map(by_hma["district"]))
    cen["latitude"] = match.str[1].fillna(hma_ids.map(by_hma["latitude"]))
    cen["longitude"] = match.str[2].fillna(hma_ids.map(by_hma["longitude"]))
    print(f"  centaline: {match.notna().sum()} of {len(cen)} listings matched to a Midland building")
    return cen


def clean_listings(df: pd.DataFrame) -> pd.DataFrame:
    """Drop listings without usable rent/size and obvious outliers (car parks, mis-keyed prices)."""
    df = df.copy()
    for c in ("monthly_rent", "size_sqft", "rent_per_sqft", "latitude", "longitude"):
        df[c] = pd.to_numeric(df[c], errors="coerce")
    ok = df["monthly_rent"].between(2000, 1_000_000) & (df["size_sqft"].isna() | df["size_sqft"].between(80, 20000))
    ok &= df["rent_per_sqft"].isna() | df["rent_per_sqft"].between(8, 250)
    return df[ok].reset_index(drop=True)
