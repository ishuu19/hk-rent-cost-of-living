"""One-off: apartments posted in the last 10 days from 28Hse, Squarefoot, and Spacious.

28Hse stops printing "N days ago" on the list after about four days. Those older cards
are dated from the listing page itself. The daily job stays on the last 24 hours.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

from scrape_portals import (
    CDP,
    OUT,
    STARTS,
    _spacious_feed,
    ensure_chrome,
    load_districts,
    now_hkt,
    open_html,
    page_url,
    parse_portal_cards,
    parse_spacious,
    within_window,
)

DAYS = 10
ROOT = Path(__file__).resolve().parent


def detail_labels(page, urls: list[str]) -> list[str]:
    if not urls:
        return []
    return page.evaluate(
        """async (urls) => {
            const labels = [];
            for (let i = 0; i < urls.length; i += 6) {
                const batch = urls.slice(i, i + 6);
                const part = await Promise.all(batch.map(async (url) => {
                    try {
                        const response = await fetch(url, {credentials: 'include'});
                        const html = await response.text();
                        const match = html.match(/(\\d+\\s+(?:minute|hour|day|week)s?\\s+ago)\\s+posted/i);
                        return match ? match[1] : '';
                    } catch (error) {
                        return '';
                    }
                }));
                labels.push(...part);
            }
            return labels;
        }""",
        urls,
    )


def with_label(card_html: str, label: str) -> str:
    return card_html.replace("</div>", f"<span>{label} posted</span></div>", 1)


def crawl_lists(page, lookup, now) -> tuple[list[dict], list[dict]]:
    found: dict[str, dict] = {}
    log = []
    for source, urls in (("28Hse", STARTS["28Hse"]), ("Squarefoot", STARTS["Squarefoot"])):
        added = 0
        note = "ok"
        try:
            for base in urls:
                for n in range(1, 45):
                    html = open_html(page, page_url(base, n))
                    rows, stop = parse_portal_cards(html, source, lookup, now, DAYS)
                    from bs4 import BeautifulSoup

                    soup = BeautifulSoup(html, "lxml")
                    known = {row["url"] for row in rows}
                    pending_html = []
                    pending_urls = []
                    host = "https://www.28hse.com" if source == "28Hse" else "https://www.squarefoot.com.hk"
                    for item in soup.select("div.property_item"):
                        link = ""
                        for el in item.select("[href]"):
                            href = el.get("href") or ""
                            if "property-" in href and "i1." not in href and "/rent/apartment/" in href:
                                link = href
                                break
                        if not link:
                            continue
                        if link.startswith("/"):
                            link = host + link
                        if link in known:
                            continue
                        pending_urls.append(link)
                        pending_html.append(str(item))
                    labels = detail_labels(page, pending_urls)
                    fresh_details = 0
                    old_details = 0
                    for card_html, label in zip(pending_html, labels):
                        flag = within_window(label, now, DAYS)
                        if flag is not True:
                            if flag is False:
                                old_details += 1
                            continue
                        extra, _ = parse_portal_cards(with_label(card_html, label), source, lookup, now, DAYS)
                        rows.extend(extra)
                        fresh_details += 1
                    for row in rows:
                        if row["id"] not in found:
                            found[row["id"]] = row
                            added += 1
                    print(f"  {source} p{n} +{len(rows)} details {fresh_details} old {old_details}", flush=True)
                    if not soup.select("div.property_item"):
                        break
                    if rows == [] and old_details > 0 and fresh_details == 0:
                        break
                    if stop and not pending_urls:
                        break
        except Exception as exc:
            note = str(exc)[:180]
            print(f"  {source} ERROR {note}", flush=True)
        log.append({"source": source, "added": added, "note": note})
    return list(found.values()), log


def crawl_spacious(page, lookup, now) -> tuple[list[dict], dict]:
    found: dict[str, dict] = {}
    note = "ok"
    try:
        for n in range(1, 351):
            html = _spacious_feed(page, n, DAYS)
            rows, stop = parse_spacious(html, lookup, now, DAYS)
            for row in rows:
                found.setdefault(row["id"], row)
            print(f"  Spacious p{n} +{len(rows)}", flush=True)
            if stop or (n > 3 and len(rows) == 0 and len(found) > 0):
                # The feed is not strictly newest-first, but a run of empty pages
                # means the 10-day window has been passed.
                empty = getattr(page, "_empty_pages", 0) + 1 if len(rows) == 0 else 0
                page._empty_pages = empty
                if stop or empty >= 3:
                    break
            else:
                page._empty_pages = 0
    except Exception as exc:
        note = str(exc)[:180]
        print(f"  Spacious ERROR {note}", flush=True)
    return list(found.values()), {"source": "Spacious", "added": len(found), "note": note}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    lookup = load_districts()
    now = now_hkt()
    ensure_chrome()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(CDP)
        page = browser.contexts[0].pages[0]
        listed, log = crawl_lists(page, lookup, now)
        spacious, spacious_log = crawl_spacious(page, lookup, now)
        browser.close()
    rows = listed + spacious
    payload = {
        "when": now.strftime("%Y-%m-%d %H:%M"),
        "days": DAYS,
        "rows": rows,
        "log": log + [spacious_log],
    }
    path = ROOT / "out" / "last10.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"kept {len(rows)} listings -> {path}", flush=True)


if __name__ == "__main__":
    main()
