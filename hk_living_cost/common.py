"""Shared configuration, HTTP session and geographic helpers."""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone, timedelta
from functools import lru_cache
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "output"
RAW.mkdir(exist_ok=True)
OUT.mkdir(exist_ok=True)

HKT = timezone(timedelta(hours=8))
START_MONTH = "2021-01"

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")

# C&SD District Council codes (also the first letter of EAC constituency codes).
DISTRICTS = {
    "A": ("Central and Western", "Hong Kong Island"),
    "B": ("Wan Chai", "Hong Kong Island"),
    "C": ("Eastern", "Hong Kong Island"),
    "D": ("Southern", "Hong Kong Island"),
    "E": ("Yau Tsim Mong", "Kowloon"),
    "F": ("Sham Shui Po", "Kowloon"),
    "G": ("Kowloon City", "Kowloon"),
    "H": ("Wong Tai Sin", "Kowloon"),
    "J": ("Kwun Tong", "Kowloon"),
    "K": ("Tsuen Wan", "New Territories"),
    "L": ("Tuen Mun", "New Territories"),
    "M": ("Yuen Long", "New Territories"),
    "N": ("North", "New Territories"),
    "P": ("Tai Po", "New Territories"),
    "Q": ("Sai Kung", "New Territories"),
    "R": ("Sha Tin", "New Territories"),
    "S": ("Kwai Tsing", "New Territories"),
    "T": ("Islands", "New Territories"),
}
DISTRICT_NAMES = [v[0] for v in DISTRICTS.values()]
REGION_OF = {v[0]: v[1] for v in DISTRICTS.values()}


def now_hkt() -> datetime:
    return datetime.now(HKT)


def month_range(start: str, end: str) -> list[str]:
    y, m = map(int, start.split("-"))
    ey, em = map(int, end.split("-"))
    out = []
    while (y, m) <= (ey, em):
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


class Http:
    """requests.Session with retries and a per-host minimum delay."""

    def __init__(self, min_delay: float = 0.5):
        self.s = requests.Session()
        self.s.headers.update({"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
        self.min_delay = min_delay
        self._last: dict[str, float] = {}

    def get(self, url: str, *, delay: float | None = None, tries: int = 3, **kw) -> requests.Response:
        host = url.split("/")[2]
        wait = (self.min_delay if delay is None else delay) - (time.time() - self._last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        kw.setdefault("timeout", 90)
        err = None
        for attempt in range(tries):
            try:
                r = self.s.get(url, **kw)
                self._last[host] = time.time()
                if r.status_code in (429, 500, 502, 503, 504):
                    raise requests.HTTPError(f"{r.status_code} for {url}")
                return r
            except (requests.ConnectionError, requests.Timeout, requests.HTTPError) as e:
                err = e
                time.sleep(2 * (attempt + 1))
        raise err

    def json(self, url: str, **kw):
        r = self.get(url, **kw)
        r.raise_for_status()
        return r.json()


http = Http()


def cached_download(url: str, name: str, max_age_hours: float = 24 * 7) -> Path:
    path = RAW / name
    if path.exists() and (time.time() - path.stat().st_mtime) < max_age_hours * 3600:
        return path
    r = http.get(url)
    r.raise_for_status()
    path.write_bytes(r.content)
    return path


@lru_cache(maxsize=1)
def _district_index():
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.ops import unary_union
    from shapely.strtree import STRtree

    path = cached_download("https://www.eac.hk/datagovhk/dc2019/DCCA2019.json", "DCCA2019.json", 24 * 365)
    feats = json.loads(path.read_text(encoding="utf-8-sig"))
    by_code: dict[str, list] = {}
    for f in feats:
        by_code.setdefault(f["CACODE"][0], []).append(shape(f["json_geometry"]).buffer(0))
    codes = sorted(by_code)
    polys = [unary_union(by_code[c]) for c in codes]
    tree = STRtree(polys)
    to_hk80 = Transformer.from_crs("EPSG:4326", "EPSG:2326", always_xy=True)
    return codes, polys, tree, to_hk80


def district_of(lat, lon) -> str | None:
    """Return the District Council district containing a WGS84 point (nearest within 300 m for coastal points)."""
    if lat is None or lon is None:
        return None
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return None
    if not (22.1 < lat < 22.6 and 113.8 < lon < 114.5):
        return None
    from shapely.geometry import Point
    codes, polys, tree, to_hk80 = _district_index()
    x, y = to_hk80.transform(lon, lat)
    p = Point(x, y)
    for i in tree.query(p):
        if polys[i].contains(p):
            return DISTRICTS[codes[i]][0]
    i = tree.nearest(p)
    if polys[i].distance(p) < 300:
        return DISTRICTS[codes[i]][0]
    return None
