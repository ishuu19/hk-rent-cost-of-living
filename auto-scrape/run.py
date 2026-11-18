"""Daily entry point. Scrapes the blocked portals and writes out/latest.json.

Appending into the Google Sheet is done by push_sheet.py when a token exists,
and by the same JSON file when this machine's sheet connection is used.
"""
from scrape_portals import scrape

if __name__ == "__main__":
    scrape()
