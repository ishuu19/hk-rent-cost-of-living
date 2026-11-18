"""Read ids from Listings_History and append new rows in columns A-L.

Column M is the match_score formula. This module never writes it.
Google application-default credentials are required for a direct upload.
Without them, the new rows are saved for the sheet connection to append.
"""
from __future__ import annotations

import json
from pathlib import Path

SHEET_ID = "1FejnH5Fh_qFlCPnHibU672UZTpaDCu-eQszo_W1z5qM"
LISTINGS_TAB = "Listings_History"
LOG_TAB = "Scrape_Log_HF"
SCOPES = ("https://www.googleapis.com/auth/spreadsheets",)


class SheetAuthError(RuntimeError):
    pass


def service():
    import google.auth
    from googleapiclient.discovery import build

    try:
        creds, _project = google.auth.default(scopes=SCOPES)
    except Exception as exc:
        raise SheetAuthError(str(exc)) from exc
    return build("sheets", "v4", credentials=creds, cache_discovery=False)


def existing_ids(api) -> set[str]:
    result = api.spreadsheets().values().get(
        spreadsheetId=SHEET_ID,
        range=f"{LISTINGS_TAB}!A2:A",
    ).execute()
    found = set()
    for row in result.get("values") or []:
        if row and row[0]:
            found.add(str(row[0]))
    return found


def append_listing_rows(api, values: list[list]) -> int:
    """Append A-L only. insertDataOption inserts rows so column M is not overwritten."""
    written = 0
    for start in range(0, len(values), 90):
        chunk = values[start:start + 90]
        api.spreadsheets().values().append(
            spreadsheetId=SHEET_ID,
            range=f"{LISTINGS_TAB}!A:L",
            valueInputOption="USER_ENTERED",
            insertDataOption="INSERT_ROWS",
            body={"values": chunk},
        ).execute()
        written += len(chunk)
    return written


def append_log(api, cells: list) -> None:
    api.spreadsheets().values().append(
        spreadsheetId=SHEET_ID,
        range=f"{LOG_TAB}!A:E",
        valueInputOption="RAW",
        insertDataOption="INSERT_ROWS",
        body={"values": [cells]},
    ).execute()


def write_pending(path: Path, rows: list[dict]) -> None:
    from listings import sheet_values

    payload = [sheet_values(row) for row in rows]
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
