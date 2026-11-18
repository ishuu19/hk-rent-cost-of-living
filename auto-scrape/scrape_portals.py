"""Pull new rental listings from the portals that block plain HTTP.

28Hse, Squarefoot and Spacious sit behind a browser check. This uses a normal
Chrome profile (auto-scrape/chrome-profile) that has already passed that check,
reads the public result pages, and keeps listings posted in the last 24 hours.

It never stores agent names or phone numbers.
"""
from __future__ import annotations

import csv
import json
import re
import subprocess
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
PROFILE = ROOT / "chrome-profile"
OUT = ROOT / "out"
MAP_CSV = ROOT.parent / "output" / "maps" / "Map_Neighbourhood.csv"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
CDP = "http://127.0.0.1:9222"
HKT = timezone(timedelta(hours=8))

ALLOWED_HOSTS = ("www.28hse.com", "www.squarefoot.com.hk", "www.spacious.hk")

STARTS = {
    "28Hse": [
        "https://www.28hse.com/en/rent/a1",
        "https://www.28hse.com/en/rent/a2",
        "https://www.28hse.com/en/rent/a3",
        "https://www.28hse.com/en/rent/a170",
    ],
    "Squarefoot": [
        "https://www.squarefoot.com.hk/en/rent/apartment",
    ],
    "Spacious": [
        "https://www.spacious.hk/en/hong-kong/for-rent",
    ],
}


def now_hkt() -> datetime:
    return datetime.now(HKT)


def within_window(label: str | None, now: datetime, days: int) -> bool | None:
    """True / False when the label has a relative time. None when it does not."""
    if not label:
        return None
    if re.search(r"yesterday", label, re.I):
        return True
    m = re.search(r"(\d+)\s*(minute|hour|day|week)", label, re.I)
    if not m:
        return None
    n = int(m.group(1))
    unit = m.group(2).lower()
    if unit.startswith("minute"):
        return True
    if unit.startswith("hour"):
        return n < days * 24
    if unit.startswith("day"):
        # A 24-hour run keeps "1 day ago" out. A longer run includes it.
        return n < 1 if days <= 1 else n <= days
    if unit.startswith("week"):
        return n * 7 <= days
    return False


def money(text: str) -> float | None:
    m = re.search(r"HK\$\s*([\d,]+)", text)
    if not m:
        return None
    value = float(m.group(1).replace(",", ""))
    if 2000 <= value <= 1_000_000:
        return value
    return None


def load_districts() -> dict[str, str]:
    lookup: dict[str, str] = {}
    if not MAP_CSV.exists():
        return lookup
    with MAP_CSV.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            name = (row.get("neighbourhood") or "").strip()
            district = (row.get("district") or "").strip()
            if name and district:
                lookup.setdefault(_key(name), district)
    return lookup


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


# Names the portals use that the neighbourhood map does not list on their own.
DISTRICT_ALIASES = {
    "soho": "Central and Western",
    "poho": "Central and Western",
    "yuenlong": "Yuen Long",
    "tsuenwan": "Tsuen Wan",
    "westkowloon": "Yau Tsim Mong",
    "olympic": "Yau Tsim Mong",
    "tuenmun": "Tuen Mun",
    "tuenmuncastlepeakroad": "Tuen Mun",
    "taipo": "Tai Po",
    "cyberport": "Southern",
    "chakwoling": "Kwun Tong",
}


def district_of(name: str, lookup: dict[str, str]) -> str:
    if not name:
        return ""
    key = _key(name)
    return lookup.get(key) or DISTRICT_ALIASES.get(key, "")


def ensure_chrome() -> None:
    import socket
    sock = socket.socket()
    try:
        sock.settimeout(0.4)
        if sock.connect_ex(("127.0.0.1", 9222)) == 0:
            return
    finally:
        sock.close()
    PROFILE.mkdir(parents=True, exist_ok=True)
    subprocess.Popen(
        [CHROME, "--remote-debugging-port=9222", f"--user-data-dir={PROFILE}",
         "--window-size=1100,800", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for _ in range(20):
        time.sleep(0.5)
        sock = socket.socket()
        try:
            if sock.connect_ex(("127.0.0.1", 9222)) == 0:
                return
        finally:
            sock.close()
    raise RuntimeError("Chrome did not open its debug port")


def _host_ok(url: str) -> bool:
    host = url.split("/")[2] if url.startswith("https://") else ""
    return host in ALLOWED_HOSTS


def open_html(page, url: str) -> str:
    if not _host_ok(url):
        raise ValueError(url)
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(1500)
    title = page.title().lower()
    body = page.inner_text("body")[:240].lower()
    if "just a moment" in title or "verify you are human" in body or "verification page" in body:
        raise RuntimeError(f"browser check is showing again for {url}")
    if "/rent/" in url:
        try:
            page.wait_for_selector("div.property_item", timeout=8000)
        except Exception:
            pass
    return page.content()


def page_url(base: str, n: int) -> str:
    base = re.sub(r"/page-\d+$", "", base.rstrip("/"))
    base = re.sub(r"[?&]page=\d+", "", base)
    if n <= 1:
        return base
    if "spacious.hk" in base:
        joiner = "&" if "?" in base else "?"
        return f"{base}{joiner}page={n}"
    return f"{base}/page-{n}"


def _sane_size(rent: float, size: float | None) -> float | None:
    if size is None or not (80 <= size <= 20000):
        return None
    per = rent / size
    if per < 8 or per > 400:
        return None
    return size


def _card_title(item) -> str:
    texts = []
    for a in item.select("a.detail_page"):
        text = a.get_text(" ", strip=True)
        if text and not re.fullmatch(r"\d+\s*Golden", text, re.I):
            texts.append(text)
    if texts:
        return max(texts, key=len)
    meta = item.select_one(".meta")
    if meta and meta.get_text(strip=True):
        return meta.get_text(" ", strip=True)
    return ""


def _card_neighbourhood(item) -> str:
    area = item.select_one(".district_area a")
    if area and area.get_text(strip=True):
        return area.get_text(strip=True)
    header = item.select_one(".header")
    if header:
        for child in header.children:
            if getattr(child, "name", None) is None:
                text = str(child).strip()
                if text:
                    return text
    return ""


def parse_portal_cards(html: str, source: str, lookup: dict[str, str], now: datetime, days: int = 1) -> tuple[list[dict], bool]:
    """Return (fresh rows, stop). stop is True when this page has nothing from the last 24 hours."""
    soup = BeautifulSoup(html, "lxml")
    items = soup.select("div.property_item")
    rows = []
    fresh = 0
    seen_time = 0
    for item in items:
        link = None
        for el in item.select("[href]"):
            href = el.get("href") or ""
            if "property-" in href and "i1." not in href and "/rent/apartment/" in href:
                link = el
                break
        if not link:
            continue
        url = link["href"]
        if url.startswith("/"):
            host = "https://www.28hse.com" if source == "28Hse" else "https://www.squarefoot.com.hk"
            url = urljoin(host, url)
        pid = re.search(r"property-(\d+)", url)
        if not pid:
            continue
        text = item.get_text(" | ", strip=True)
        posted_label = ""
        m = re.search(r"\d+\s+(?:minute|hour|day|week)s?\s+ago", text, re.I)
        if m:
            posted_label = m.group(0)
            seen_time += 1
        fresh_flag = within_window(posted_label, now, days)
        if fresh_flag is not True:
            continue
        fresh += 1
        rent = money(text)
        if rent is None:
            continue
        size_m = re.search(r"Saleable Area:\s*([\d,]+)\s*ft", text) or re.search(r"([\d,]+)\s*ft²", text)
        size = _sane_size(rent, float(size_m.group(1).replace(",", "")) if size_m else None)
        beds_m = re.search(r"(\d+)\s*Bedrooms", text, re.I) or re.search(r"ft²\s*\|\s*(\d+)\s*\|", text)
        beds = int(beds_m.group(1)) if beds_m else ""
        neighbourhood = _card_neighbourhood(item)
        title = _card_title(item) or neighbourhood
        prefix = "HSE" if source == "28Hse" else "SQ"
        per = round(rent / size, 1) if size else ""
        rows.append(_row(f"{prefix}-{pid.group(1)}", source, title, district_of(neighbourhood, lookup),
                         neighbourhood, rent, size or "", beds, per, url, posted_label, now))
    stop = bool(items) and seen_time > 0 and fresh == 0
    return rows, stop


def _fresh_datetime(value: str | None, now: datetime, days: int) -> bool:
    if not value:
        return False
    try:
        posted = datetime.strptime(value.strip(), "%Y-%m-%d %H:%M:%S %z")
    except ValueError:
        return False
    span = timedelta(hours=24) if days <= 1 else timedelta(days=days)
    return now - span <= posted <= now + timedelta(hours=1)


def parse_spacious(html: str, lookup: dict[str, str], now: datetime, days: int = 1) -> tuple[list[dict], bool]:
    soup = BeautifulSoup(html, "lxml")
    rows = []
    seen = set()
    for card in soup.select("div.cell--listings--row--card"):
        link = card.select_one("a.GTM-tracking-listing-link[href]")
        if not link:
            continue
        url = urljoin("https://www.spacious.hk", link["href"].split("?")[0])
        ident = re.search(r"/(\d+)-\d+-beds", url)
        if not ident or ident.group(1) in seen:
            continue
        clock = card.select_one("time")
        stamp = clock.get("datetime") if clock else None
        if not _fresh_datetime(stamp, now, days):
            continue
        posted_at = datetime.strptime(stamp.strip(), "%Y-%m-%d %H:%M:%S %z")
        label = posted_at.astimezone(HKT).strftime("%Y-%m-%d %H:%M")
        text = card.get_text(" | ", strip=True)
        rent = money(text)
        if rent is None:
            continue
        size_m = re.search(r"(\d[\d,]*)\s*/\s*\d[\d,]*\s*Sqft", text, re.I) or re.search(r"(\d[\d,]*)\s*Sqft", text, re.I)
        size = _sane_size(rent, float(size_m.group(1).replace(",", "")) if size_m else None)
        beds_m = re.search(r"(\d+)\s*bed", text, re.I)
        beds = int(beds_m.group(1)) if beds_m else ""
        loc = re.search(r"Sqft\s*\|\s*([^|]+)\|\s*([^|]+)", text)
        title = loc.group(1).strip() if loc else ""
        neighbourhood = loc.group(2).strip() if loc else ""
        if neighbourhood.lower() in {"added", "contact", "featured", "just added"}:
            neighbourhood = ""
        seen.add(ident.group(1))
        per = round(rent / size, 1) if size else ""
        rows.append(_row(f"SP-{ident.group(1)}", "Spacious", title or neighbourhood or "Spacious listing",
                         district_of(neighbourhood, lookup), neighbourhood, rent, size or "", beds, per,
                         url, label, now))
    # Spacious does not list newest-first, so keep going until the feed page is empty.
    stop = len(soup.select("div.cell--listings--row--card")) == 0
    return rows, stop


def _spacious_feed(page, page_no: int, days: int = 1) -> str:
    """The for-rent page hides dates in a same-origin feed. Ask that feed for the recent window."""
    html = open_html(page, STARTS["Spacious"][0]) if page_no == 1 else ""
    if page_no == 1:
        match = re.search(r'(/en/partials/visible_listings\?[^"\']+)', html)
        if not match:
            raise RuntimeError("Spacious listing feed was not on the page")
        feed = "https://www.spacious.hk" + match.group(1).replace("&amp;", "&")
        age = 86400 if days <= 1 else days * 86400
        feed = re.sub(r"listing_search%5Bage%5D=\d+", f"listing_search%5Bage%5D={age}", feed)
        page._spacious_feed = feed
    feed = getattr(page, "_spacious_feed", "")
    if not feed:
        raise RuntimeError("Spacious listing feed was not on the page")
    url = re.sub(r"([?&])page=\d+", rf"\1page={page_no}", feed)
    if re.search(r"[?&]page=", url) is None:
        url += f"&page={page_no}"
    if "www.spacious.hk/en/partials/visible_listings" not in url:
        raise ValueError(url)
    return page.evaluate(
        """async (url) => {
            const response = await fetch(url, {headers: {'X-Requested-With': 'XMLHttpRequest', 'Accept': 'text/html'}});
            if (!response.ok) throw new Error('Spacious feed HTTP ' + response.status);
            return await response.text();
        }""",
        url,
    )


def _row(listing_id, source, title, district, neighbourhood, rent, size, beds, per, url, posted, now) -> dict:
    return {
        "id": listing_id,
        "source": source,
        "title": title[:180],
        "district": district,
        "neighbourhood": neighbourhood[:80],
        "rent_hkd": rent,
        "saleable_sqft": size if size != "" else "",
        "bedrooms": beds if beds != "" else "",
        "hkd_per_sqft": per if per != "" else "",
        "url": url,
        "posted": posted,
        "first_seen": now.strftime("%Y-%m-%d %H:%M"),
    }


def scrape(max_pages: int = 12, days: int = 1) -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    lookup = load_districts()
    now = now_hkt()
    ensure_chrome()
    found: dict[str, dict] = {}
    log = []
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(CDP)
        ctx = browser.contexts[0]
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        for source, urls in STARTS.items():
            scanned = 0
            added = 0
            note = "ok"
            try:
                if days <= 1:
                    limit = {"Spacious": 40, "Squarefoot": 25}.get(source, max_pages)
                else:
                    limit = {"Spacious": 220, "Squarefoot": 40}.get(source, 40)
                for base in urls:
                    for n in range(1, limit + 1):
                        if source == "Spacious":
                            html = _spacious_feed(page, n, days)
                            rows, stop = parse_spacious(html, lookup, now, days)
                        else:
                            html = open_html(page, page_url(base, n))
                            rows, stop = parse_portal_cards(html, source, lookup, now, days)
                        scanned += len(rows)
                        for row in rows:
                            if row["id"] not in found:
                                found[row["id"]] = row
                                added += 1
                        print(f"  {source} p{n} +{len(rows)} stop={stop}", flush=True)
                        if stop or (source != "Spacious" and not rows):
                            break
                        if source != "Spacious":
                            time.sleep(0.8)
            except Exception as exc:
                note = str(exc)[:180]
                print(f"  {source} ERROR {note}")
            log.append({"source": source, "scanned": scanned, "added": added, "note": note})
        browser.close()
    rows = list(found.values())
    stamp = now.strftime("%Y%m%d-%H%M")
    payload = {"when": now.strftime("%Y-%m-%d %H:%M"), "days": days, "rows": rows, "log": log}
    (OUT / f"new-{stamp}.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "latest.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"kept {len(rows)} listings -> {OUT / 'latest.json'}")
    return payload


if __name__ == "__main__":
    scrape()
