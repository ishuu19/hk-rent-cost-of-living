"""Search student rents and sublets, then append the new ones to the sheet.

Reads the public share and subdivided pages on 28Hse, the Spacious flatshare
page, and the same categories on Squarefoot. Squarefoot's category filter
often returns ordinary luxury lets, so that source stops after three pages
with nothing in the student budget.

Other named sites are opened once and recorded. Listings are uploaded only
from a page this script knows how to read. Phones are not stored. Column M
on Listings_History is not written. The daily 08:00 apartment job is a
different script (run.py).
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

from listings import (
    EXTRA_DISTRICTS,
    card_area,
    detail_area,
    keep_listing,
    per_sqft,
    person_rent,
    safe_title,
    save_rows,
    sheet_values,
)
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
    page_url,
)
from sheet_io import SheetAuthError, append_listing_rows, append_log, existing_ids, service, write_pending

HOSTS = frozenset({
    "www.28hse.com",
    "www.squarefoot.com.hk",
    "www.spacious.hk",
    "www.midland.com.hk",
    "hk.centanet.com",
    "www.ricacorp.com",
    "www.okay.com",
    "www.okay.com.hk",
})

# One public page each. These are not parsed into rows: the run log says
# whether the page opened. Facebook posts carry phone numbers, so that site
# is not requested.
OTHER_SITES = (
    ("Midland", "https://www.midland.com.hk/en/list/rent",
     "Whole-flat search. Student sublets are not a separate list here."),
    ("Centaline", "https://hk.centanet.com/findproperty/en/list/rent",
     "Whole-flat search. No sublet category parsed."),
    ("Ricacorp", "https://www.ricacorp.com/en/property/list/rent",
     "Page opened only. No sublet parser."),
    ("OKAY.com", "https://www.okay.com/en/property-search/rent",
     "Page opened only. No sublet parser."),
)

SHARE_LISTS = (
    ("28Hse room", "https://www.28hse.com/en/rent/apartment/housetype-subdivided_room", 40, True),
    ("28Hse room", "https://www.28hse.com/rent/apartment/housetype-share_rental", 12, True),
    ("28Hse room", "https://www.28hse.com/en/rent/apartment/housetype-share_rental", 12, True),
    ("Squarefoot room", "https://www.squarefoot.com.hk/en/rent/apartment/housetype-subdivided_room", 4, True),
    ("Squarefoot room", "https://www.squarefoot.com.hk/en/rent/apartment/housetype-share_rental", 4, True),
)


def host_ok(url: str) -> bool:
    if not url.startswith("https://"):
        return False
    return urlparse(url).hostname in HOSTS


def open_page(page, url: str) -> str:
    if not host_ok(url):
        raise ValueError(url)
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(1100)
    if not host_ok(page.url):
        raise RuntimeError(f"left the allowed site: {page.url}")
    title = page.title().lower()
    body = page.inner_text("body")[:240].lower()
    if "just a moment" in title or "verify you are human" in body or "verification page" in body:
        raise RuntimeError(f"browser check is showing for {url}")
    return page.content()


def from_card(item, source: str, lookup, now: datetime, on_share_list: bool) -> dict | None:
    link = ""
    for el in item.select("[href]"):
        href = el.get("href") or ""
        if "property-" in href and "/rent/" in href and "i1." not in href:
            link = href
            break
    if not link:
        return None
    if link.startswith("/"):
        host = "https://www.28hse.com" if source.startswith("28Hse") else "https://www.squarefoot.com.hk"
        link = host + link
    if not host_ok(link):
        return None
    pid = re.search(r"property-(\d+)", link)
    if not pid:
        return None
    text = item.get_text(" | ", strip=True)
    rent = person_rent(text)
    if rent is None or not keep_listing(text, on_share_list):
        return None
    size = card_area(text)
    neighbourhood = _card_neighbourhood(item)
    title = safe_title(_card_title(item) or neighbourhood or "Shared room")
    district = district_of(neighbourhood, lookup) or EXTRA_DISTRICTS.get(
        re.sub(r"[^a-z0-9]", "", neighbourhood.lower()), ""
    )
    label = re.search(r"\d+\s+(?:minute|hour|day|week)s?\s+ago", text, re.I)
    prefix = "HSR" if source.startswith("28Hse") else "SQR"
    return _row(
        f"{prefix}-{pid.group(1)}", source, title, district,
        neighbourhood, rent, size or "", 1, per_sqft(rent, size), link.split("?")[0],
        label.group(0) if label else "", now,
    )


def crawl_share_lists(page, lookup, now: datetime, page_cap: int | None) -> tuple[list[dict], list[dict]]:
    found: dict[str, dict] = {}
    notes = []
    for source, base, limit, on_share_list in SHARE_LISTS:
        limit = min(limit, page_cap) if page_cap else limit
        added_here = 0
        zero_run = 0
        seen_pages: set[str] = set()
        stopped = "ok"
        for n in range(1, limit + 1):
            url = page_url(base, n)
            try:
                html = open_page(page, url)
            except RuntimeError as exc:
                stopped = str(exc)[:160]
                print(f"  {source} stopped: {stopped}", flush=True)
                break
            soup = BeautifulSoup(html, "lxml")
            items = soup.select("div.property_item")
            ids = []
            added = 0
            for item in items:
                row = from_card(item, source, lookup, now, on_share_list)
                if not row:
                    continue
                number = row["id"].split("-", 1)[1]
                ids.append(number)
                if number not in found:
                    found[number] = row
                    added += 1
            added_here += added
            print(f"  {source} p{n} cards {len(items)} kept {added}", flush=True)
            if not items:
                break
            if ids and set(ids) <= seen_pages:
                break
            seen_pages = set(ids)
            zero_run = zero_run + 1 if added == 0 else 0
            if source.startswith("Squarefoot") and zero_run >= 3:
                stopped = "category filter is not a student list"
                print(f"  {source} {stopped}", flush=True)
                break
        notes.append({"source": source, "url": base, "kept": added_here, "note": stopped})
    return list(found.values()), notes


def crawl_spacious(page, lookup, now: datetime) -> tuple[list[dict], dict]:
    note = {"source": "Spacious room", "url": "https://www.spacious.hk/en/hong-kong/flat-share", "kept": 0, "note": "ok"}
    try:
        open_page(page, note["url"])
    except RuntimeError as exc:
        note["note"] = str(exc)[:160]
        return [], note
    soup = BeautifulSoup(page.content(), "lxml")
    found = {}
    for anchor in soup.select("a.GTM-tracking-listing-link"):
        href = anchor.get("href") or ""
        if "/en/hong-kong/" not in href:
            continue
        url = "https://www.spacious.hk" + href.split("?")[0]
        if not host_ok(url):
            continue
        ident = re.search(r"/(\d+)-flat", url) or re.search(r"/(\d+)-\d+-bed", url)
        if not ident or ident.group(1) in found:
            continue
        node = anchor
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
        rent = person_rent(card)
        if rent is None or not keep_listing(card + " flat share", on_share_list=True):
            continue
        size = card_area(card)
        loc = re.search(r"Street\s*\|\s*([^|]+)\|\s*([^|]+)", card)
        title = safe_title(loc.group(1).strip() if loc else "Shared room")
        neighbourhood = loc.group(2).strip() if loc else ""
        if neighbourhood.lower() in {"contact", "photos", "map"}:
            neighbourhood = ""
        district = district_of(neighbourhood, lookup) or EXTRA_DISTRICTS.get(
            re.sub(r"[^a-z0-9]", "", neighbourhood.lower()), ""
        )
        found[ident.group(1)] = _row(
            f"SPR-{ident.group(1)}", "Spacious room", title, district,
            neighbourhood, rent, size or "", 1, per_sqft(rent, size), url, "", now,
        )
    note["kept"] = len(found)
    print(f"  Spacious room kept {len(found)}", flush=True)
    return list(found.values()), note


def fill_blank_sizes(page, rows: list[dict], cap: int) -> int:
    """Open the listing itself when the card had no area. Stop if the check page appears."""
    filled = 0
    for row in rows:
        if row.get("saleable_sqft") or filled >= cap:
            continue
        url = row.get("url") or ""
        if not host_ok(url):
            continue
        try:
            open_page(page, url)
        except RuntimeError as exc:
            print(f"  size fill stopped: {exc}", flush=True)
            break
        size = detail_area(page.inner_text("body"))
        if not size:
            continue
        rent = float(row["rent_hkd"])
        row["saleable_sqft"] = size
        row["hkd_per_sqft"] = per_sqft(rent, size)
        filled += 1
        print(f"  size {row['id']} {size}", flush=True)
    return filled


def note_other_sites(page) -> list[dict]:
    notes = [{
        "source": "Facebook",
        "url": "",
        "kept": 0,
        "note": "Not requested. Roommate posts contain phone numbers, which are not stored.",
    }]
    for name, url, reason in OTHER_SITES:
        item = {"source": name, "url": url, "kept": 0, "note": reason}
        if not host_ok(url):
            item["note"] = "host is not on the allowlist"
            notes.append(item)
            continue
        try:
            open_page(page, url)
            item["note"] = reason + " Page opened."
        except Exception as exc:
            item["note"] = f"{reason} {type(exc).__name__}: {exc}"[:180]
        notes.append(item)
        print(f"  {name}: {item['note']}", flush=True)
    return notes


def load_known_ids(path) -> set[str]:
    if path is None or not path.exists():
        return set()
    return {line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()}


def _known_keys(known: set[str]) -> set[str]:
    """Ids already on the sheet, plus the property number so HSE-123 blocks HSR-123."""
    keys = set(known)
    for item in known:
        number = item.split("-", 1)[-1]
        if number:
            keys.add(number)
    return keys


def upload(rows: list[dict], when: datetime, known: set[str]) -> tuple[int, str]:
    keys = _known_keys(known)
    fresh = [row for row in rows if row["id"] not in keys and row["id"].split("-", 1)[-1] not in keys]
    pending = OUT / "pending_sheet_rows.json"
    if not fresh:
        print("  nothing new for the sheet", flush=True)
        return 0, "no new rows"
    try:
        api = service()
        live = existing_ids(api)
        fresh = [row for row in fresh if row["id"] not in live]
        count = append_listing_rows(api, [sheet_values(row) for row in fresh])
        append_log(api, [
            when.strftime("%Y-%m-%d %H:%M"),
            "student-pipeline",
            len(rows),
            count,
            "Student rents and sublets appended to Listings_History columns A-L. "
            "Square footage kept. Phones not stored. Column M not written.",
        ])
        print(f"  uploaded {count}", flush=True)
        return count, "uploaded"
    except SheetAuthError as exc:
        write_pending(pending, fresh)
        print(f"  sheet credentials are not on this machine ({exc.__class__.__name__})", flush=True)
        print(f"  {len(fresh)} new rows saved to {pending}", flush=True)
        return len(fresh), "pending"


def run(page_cap: int | None, known_path, fill_cap: int) -> dict:
    now = now_hkt()
    OUT.mkdir(parents=True, exist_ok=True)
    lookup = load_districts()
    ensure_chrome()
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp(CDP)
        context = browser.contexts[0]
        page = context.new_page()
        rows, notes = crawl_share_lists(page, lookup, now, page_cap)
        spacious_rows, spacious_note = crawl_spacious(page, lookup, now)
        notes.append(spacious_note)
        by_id = {row["id"]: row for row in rows}
        for row in spacious_rows:
            by_id.setdefault(row["id"], row)
        rows = list(by_id.values())
        filled = fill_blank_sizes(page, [row for row in rows if not row.get("saleable_sqft")], fill_cap)
        notes.extend(note_other_sites(page))
        page.close()
        browser.close()
    save_rows(OUT / "student_shares.json", rows, now)
    known = load_known_ids(known_path)
    count, how = upload(rows, now, known)
    report = {
        "when": now.strftime("%Y-%m-%d %H:%M"),
        "kept": len(rows),
        "sizes_filled": filled,
        "upload": how,
        "upload_count": count,
        "sites": notes,
    }
    (OUT / "student_run.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"kept {len(rows)} -> {OUT / 'student_shares.json'} ({how} {count})", flush=True)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Student rents and sublets into the Google Sheet")
    parser.add_argument("--pages", type=int, default=0, help="Cap pages per list. 0 uses the full list.")
    parser.add_argument("--known-ids", default="", help="File of ids already on the sheet, one per line.")
    parser.add_argument("--fill", type=int, default=25, help="How many blank sizes to read from the listing page.")
    args = parser.parse_args()
    known_path = Path(args.known_ids) if args.known_ids else None
    run(args.pages or None, known_path, args.fill)


if __name__ == "__main__":
    main()
