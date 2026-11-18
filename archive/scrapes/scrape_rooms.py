"""Current shared-room and flatshare listings.

28Hse has a share-rental category. Spacious has a flatshare page.
Squarefoot has no separate room category. Whole apartments are left out.
"""
from __future__ import annotations

import json
import re

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

from scrape_portals import (
    CDP,
    OUT,
    _card_neighbourhood,
    _card_title,
    _row,
    district_of,
    ensure_chrome,
    load_districts,
    now_hkt,
    open_html,
    page_url,
)

PHONE = re.compile(r"(?:\+?852[-\s]?)?(?:\d{4}[-\s]?\d{4})")
NOT_A_HOME = re.compile(r"workroom|storage space|office|shop", re.I)
ROOM_WORD = re.compile(
    r"subdivid|studio|dorm|capsule|bedspace|bed space|share hse|single room|ensuite|private room|套房|床位|\broom\b",
    re.I,
)
WHOLE_FLAT = re.compile(r"one[- ]bedroom apartment|\d-bedroom apartment|serviced apartment", re.I)
EXTRA_DISTRICTS = {
    "fortresshill": "Eastern",
    "westernmidlevels": "Central and Western",
    "midlevels": "Central and Western",
    "taiwo": "Tai Po",
    "shekkipmei": "Sham Shui Po",
    "tsuenwanshamtseng": "Tsuen Wan",
    "shamtseng": "Tsuen Wan",
    "thelohas": "Sai Kung",
    "lohaspark": "Sai Kung",
    "hanghau": "Sai Kung",
    "tiukengleng": "Sai Kung",
    "shatin": "Sha Tin",
    "princeedward": "Sham Shui Po",
    "tinshuiwai": "Yuen Long",
    "fanling": "North",
}


def room_rent(text: str) -> float | None:
    amounts = []
    for raw in re.findall(r"HK\$\s*([\d,]+)", text):
        value = float(raw.replace(",", ""))
        if 1000 <= value <= 80_000:
            amounts.append(value)
    return amounts[-1] if amounts else None


def is_room(text: str, size: float | None) -> bool:
    if NOT_A_HOME.search(text):
        return False
    if size is not None:
        return size <= 300
    if WHOLE_FLAT.search(text):
        return False
    return ROOM_WORD.search(text) is not None


def room_size(rent: float, raw: float | None) -> float | None:
    if raw is None or not (30 <= raw <= 2000):
        return None
    per = rent / raw
    if per < 8 or per > 250:
        return None
    return raw


def clean_title(title: str) -> str:
    title = PHONE.sub("", title)
    title = re.sub(r"\s{2,}", " ", title).strip(" -|,")
    return title[:180]


def from_28_card(item, lookup, now) -> dict | None:
    link = ""
    for el in item.select("[href]"):
        href = el.get("href") or ""
        if "property-" in href and "/rent/" in href and "i1." not in href:
            link = href
            break
    if not link:
        return None
    if link.startswith("/"):
        link = "https://www.28hse.com" + link
    pid = re.search(r"property-(\d+)", link)
    if not pid:
        return None
    text = item.get_text(" | ", strip=True)
    rent = room_rent(text)
    if rent is None:
        return None
    size_m = re.search(r"Saleable Area:\s*([\d,]+)\s*ft", text)
    raw = float(size_m.group(1).replace(",", "")) if size_m else None
    if not is_room(text, raw):
        return None
    size = room_size(rent, raw)
    beds_m = re.search(r"(\d+)\s*Bedrooms", text, re.I)
    beds = int(beds_m.group(1)) if beds_m else ""
    label_m = re.search(r"\d+\s+(?:minute|hour|day|week)s?\s+ago", text, re.I)
    neighbourhood = _card_neighbourhood(item)
    title = clean_title(_card_title(item) or neighbourhood or "Shared room")
    district = district_of(neighbourhood, lookup) or EXTRA_DISTRICTS.get(re.sub(r"[^a-z0-9]", "", neighbourhood.lower()), "")
    per = round(rent / size, 1) if size else ""
    return _row(
        f"HSR-{pid.group(1)}", "28Hse room", title, district,
        neighbourhood, rent, size or "", beds, per, link, label_m.group(0) if label_m else "", now,
    )


def crawl_28(page, lookup, now) -> list[dict]:
    base = "https://www.28hse.com/en/rent/apartment/housetype-share_rental"
    found = {}
    for n in range(1, 16):
        html = open_html(page, page_url(base, n))
        soup = BeautifulSoup(html, "lxml")
        items = soup.select("div.property_item")
        added = 0
        for item in items:
            row = from_28_card(item, lookup, now)
            if row and row["id"] not in found:
                found[row["id"]] = row
                added += 1
        print(f"  28Hse room p{n} cards {len(items)} kept {added}", flush=True)
        if not items:
            break
    return list(found.values())


def crawl_spacious(page, lookup, now) -> list[dict]:
    page.goto("https://www.spacious.hk/en/hong-kong/flat-share", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(2500)
    try:
        page.wait_for_selector("a.GTM-tracking-listing-link", timeout=8000)
    except Exception:
        pass
    html = page.content()
    soup = BeautifulSoup(html, "lxml")
    found = {}
    for a in soup.select("a.GTM-tracking-listing-link"):
        href = a.get("href") or ""
        if "/en/hong-kong/" not in href:
            continue
        url = "https://www.spacious.hk" + href.split("?")[0]
        ident = re.search(r"/(\d+)-flat", url) or re.search(r"/(\d+)-\d+-bed", url)
        if not ident or ident.group(1) in found:
            continue
        node = a
        card = None
        for _ in range(8):
            if node.parent is None:
                break
            node = node.parent
            trial = node.get_text(" | ", strip=True)
            if "HK$" in trial and "Sqft" in trial and len(trial) < 500:
                card = trial
                break
        if not card:
            continue
        rent = room_rent(card)
        if rent is None:
            continue
        size_m = re.search(r"(\d[\d,]*)\s*Sqft", card, re.I)
        raw = float(size_m.group(1).replace(",", "")) if size_m else None
        if not is_room(card, raw):
            continue
        size = room_size(rent, raw)
        beds_m = re.search(r"(\d+)\s*bed", card, re.I)
        beds = int(beds_m.group(1)) if beds_m else ""
        loc = re.search(r"Street\s*\|\s*([^|]+)\|\s*([^|]+)", card)
        title = clean_title(loc.group(1).strip() if loc else "Shared room")
        neighbourhood = loc.group(2).strip() if loc else ""
        if neighbourhood.lower() in {"contact", "photos", "map"}:
            neighbourhood = ""
        district = district_of(neighbourhood, lookup) or EXTRA_DISTRICTS.get(
            re.sub(r"[^a-z0-9]", "", neighbourhood.lower()), ""
        )
        per = round(rent / size, 1) if size else ""
        row = _row(
            f"SPR-{ident.group(1)}", "Spacious room", title, district,
            neighbourhood, rent, size or "", beds, per, url, "", now,
        )
        found[ident.group(1)] = row
    print(f"  Spacious room kept {len(found)}", flush=True)
    return list(found.values())


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    lookup = load_districts()
    now = now_hkt()
    ensure_chrome()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(CDP)
        page = browser.contexts[0].pages[0] if browser.contexts[0].pages else browser.contexts[0].new_page()
        rows = crawl_28(page, lookup, now) + crawl_spacious(page, lookup, now)
        browser.close()
    payload = {"when": now.strftime("%Y-%m-%d %H:%M"), "rows": rows}
    path = OUT / "rooms.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"kept {len(rows)} shared rooms -> {path}", flush=True)


if __name__ == "__main__":
    main()
