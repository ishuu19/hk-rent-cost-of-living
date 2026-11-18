"""Shared listing fields for the student rent and sublet pipeline.

A card can mention both the whole flat and the room. The room figure wins
there. A listing page also prints sizes of other ads further down, so the
page's own saleable area (or gross area) is the one that is stored.

Square footage is never dropped because the rent per foot is low.
Phone numbers, email addresses and contact names are not stored.
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

MIN_RENT = 1500
MAX_RENT = 8000

NOT_A_HOME = re.compile(
    r"workroom|storage space|office|shop|carpark|parking space|車位",
    re.I,
)
ROOMISH = re.compile(
    r"share rental|shared rental|share hse|flat\s*share|sublet|"
    r"shared (?:room|kitchen|toilet|bath|flat|apartment|house|unit)|"
    r"分租|共用|宿舍|dormitor|bed\s*space|床位|room\s*mate|roommate|"
    r"single room|private room|私人房|per bed|per person|bunk|"
    r"student|學生|university",
    re.I,
)
WHOLE_FLAT = re.compile(r"(\d)\s*bedrooms", re.I)
PHONE = re.compile(r"(?:\+?852[-\s]?)?(?:\d{4}[-\s]?\d{4})")
SPACED_PHONE = re.compile(r"(?:\d\s+){6,7}\d")
EMAIL = re.compile(r"\S+@\S+")
CONTACT = re.compile(r"whats?app|wechat|微信|聯絡人|contact person|agent\s*:", re.I)
LABELLED_AREA = re.compile(r"(Saleable|Gross) Area:?\s*([\d,]+)\s*ft", re.I)
MENTIONED_AREA = re.compile(r"(\d{2,4})\s*(?:sq\.?\s*ft|ft²|呎)", re.I)
SIMILAR_LISTINGS = re.compile(
    r"you may also like|similar propert|people also viewed|推薦樓盤|相關樓盤",
    re.I,
)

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

COLUMNS = (
    "id", "source", "title", "district", "neighbourhood", "rent_hkd",
    "saleable_sqft", "bedrooms", "hkd_per_sqft", "url", "posted", "first_seen",
)


def person_rent(text: str) -> float | None:
    """The rent one person pays. A per-bed price wins over the whole-flat price."""
    found = []
    patterns = [
        r"(?:HK\$|\$)?\s*([\d,]{4,6})\s*(?:yuan|元)?\s*(?:/|per|a)\s*(?:bed|person|pax)",
        r"(?:per|each)\s*(?:bed|person|pax)\s*(?:is|for|:)?\s*(?:HK\$|\$)?\s*([\d,]{4,6})",
        r"(?:from|starting(?:\s+from)?)\s*(?:HK\$|\$)\s*([\d,]{4,6})",
    ]
    for pattern in patterns:
        for match in re.finditer(pattern, text, re.I):
            window = text[max(0, match.start() - 40):match.start()]
            if re.search(r"deposit|按金|訂金", window, re.I):
                continue
            value = float(match.group(1).replace(",", ""))
            if MIN_RENT <= value <= MAX_RENT:
                found.append(value)
    if found:
        return min(found)
    rents = [float(raw.replace(",", "")) for raw in re.findall(r"Rent\s*HK\$\s*([\d,]+)", text, re.I)]
    rents = [value for value in rents if MIN_RENT <= value <= MAX_RENT]
    if rents:
        return rents[-1]
    amounts = []
    for raw in re.findall(r"HK\$\s*([\d,]+)", text):
        value = float(raw.replace(",", ""))
        if MIN_RENT <= value <= MAX_RENT:
            amounts.append(value)
    return amounts[-1] if amounts else None


def _areas(text: str) -> tuple[list[tuple[str, float]], list[float]]:
    labelled = []
    for kind, raw in LABELLED_AREA.findall(text):
        labelled.append((kind.lower(), float(raw.replace(",", ""))))
    mentioned = [float(raw) for raw in MENTIONED_AREA.findall(text)]
    return labelled, mentioned


def card_area(text: str) -> float | None:
    """Area printed on one result card. A room-sized figure wins."""
    labelled, mentioned = _areas(text)
    values = [number for _, number in labelled] + mentioned
    rooms = [number for number in values if 40 <= number <= 250]
    if rooms:
        return rooms[0]
    larger = [number for number in values if 30 <= number <= 3000]
    return larger[0] if larger else None


def detail_area(text: str) -> float | None:
    """Area of this listing. Later ads on the same page are ignored."""
    cut = SIMILAR_LISTINGS.search(text)
    body = text[:cut.start()] if cut else text
    labelled, _mentioned = _areas(body)
    saleable = [number for kind, number in labelled if kind == "saleable" and 30 <= number <= 3000]
    if saleable:
        return saleable[0]
    gross = [number for kind, number in labelled if kind == "gross" and 30 <= number <= 3000]
    if gross:
        return gross[0]
    return card_area(body)


def keep_listing(text: str, on_share_list: bool) -> bool:
    """A share-category page is already the sublet list. A general page needs share language."""
    if NOT_A_HOME.search(text):
        return False
    if on_share_list:
        return True
    if not ROOMISH.search(text):
        return False
    return True


def is_shared_room(text: str, size: float | None) -> bool:
    if not keep_listing(text, on_share_list=False):
        return False
    beds = WHOLE_FLAT.search(text)
    if beds and int(beds.group(1)) >= 3 and size is not None and size > 280:
        if not re.search(r"per bed|床位|bed\s*space|dorm|single room|學生", text, re.I):
            return False
    return True


def safe_title(title: str) -> str:
    title = EMAIL.sub("", title)
    title = CONTACT.sub("", title)
    title = PHONE.sub("", title)
    title = SPACED_PHONE.sub("", title)
    title = re.sub(r"\s{2,}", " ", title).strip(" -|,")
    return title[:180] or "Shared room"


def per_sqft(rent: float, size: float | None) -> float | str:
    if not size:
        return ""
    return round(rent / size, 1)


def sheet_values(row: dict) -> list:
    """Twelve cells for columns A-L. Empty size stays blank. Column M is not included."""
    values = []
    for key in COLUMNS:
        value = row.get(key, "")
        values.append("" if value is None else value)
    return values


def save_rows(path: Path, rows: list[dict], when: datetime) -> bool:
    """Write the crawl. An empty result must not wipe a previous file."""
    if not rows:
        return False
    payload = {"when": when.strftime("%Y-%m-%d %H:%M"), "rows": rows}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return True
