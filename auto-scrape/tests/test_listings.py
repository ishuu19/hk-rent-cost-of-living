import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from listings import (
    card_area,
    detail_area,
    is_shared_room,
    keep_listing,
    per_sqft,
    person_rent,
    safe_title,
    save_rows,
    sheet_values,
)


class ListingTests(unittest.TestCase):
    def test_person_rent_uses_the_per_bed_price(self):
        sample = "Nam Pont. Rent HK$20,000. Each room has two beds, 5000 yuan per bed per month."
        self.assertEqual(person_rent(sample), 5000)
        self.assertEqual(person_rent("Rent HK$3,200. Deposit HK$6,400"), 3200)
        self.assertEqual(person_rent("Deposit HK$6,400 then Rent HK$4,500"), 4500)
        self.assertIsNone(person_rent("A whole flat Rent HK$25,000 with a sea view"))

    def test_card_area_prefers_the_room_on_that_card(self):
        self.assertEqual(card_area("Saleable Area: 468 ft Room D is 60 sq ft"), 60)
        self.assertEqual(card_area("Saleable Area: 468 ft"), 468)

    def test_detail_area_is_this_listing_not_the_rail(self):
        page = (
            "Saleable Area: 559 ft Kingland Apartments Rental 559 ft² "
            "you may also like 130 ft² 287 ft²"
        )
        self.assertEqual(detail_area(page), 559)
        self.assertEqual(detail_area("Gross Area: 280 ft² you may also like 100 ft²"), 280)

    def test_low_rent_per_foot_is_still_stored(self):
        self.assertEqual(per_sqft(2600, 300), 8.7)
        self.assertEqual(per_sqft(5100, 559), 9.1)
        self.assertEqual(per_sqft(5000, None), "")

    def test_share_list_keeps_a_subdivided_suite_and_drops_parking(self):
        suite = "landlord Apartment Subdivided Unit Saleable Area: 60 ft Rent HK$4,000"
        self.assertTrue(keep_listing(suite, on_share_list=True))
        self.assertFalse(is_shared_room(suite, 60))
        self.assertFalse(keep_listing("Premium parking spaces Rent HK$4,000", on_share_list=True))
        self.assertFalse(keep_listing("Office workroom Rent HK$4,000", on_share_list=True))
        self.assertTrue(is_shared_room("Share Rental student dormitory single room Saleable Area: 80 ft", 80))
        self.assertTrue(is_shared_room("Village house for shared rental", 200))
        self.assertFalse(is_shared_room("3 Bedrooms apartment Saleable Area: 600 ft luxury", 600))

    def test_titles_drop_phones(self):
        self.assertEqual(safe_title("Room call 9123 4567"), "Room call")
        self.assertNotIn("9 3 7 9 8 2 0", safe_title("Suite | Excellent Value | 9 3 7 9 8 2 0"))

    def test_sheet_row_is_twelve_columns(self):
        row = {"id": "HSR-1", "source": "28Hse room", "title": "Room", "district": "Eastern",
               "neighbourhood": "North Point", "rent_hkd": 5000, "saleable_sqft": 100,
               "bedrooms": 1, "hkd_per_sqft": 50, "url": "https://www.28hse.com/en/rent/apartment/property-1",
               "posted": "", "first_seen": "2026-11-14 16:00"}
        values = sheet_values(row)
        self.assertEqual(len(values), 12)
        self.assertEqual(values[0], "HSR-1")
        self.assertEqual(values[6], 100)

    def test_empty_save_does_not_wipe_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "student_shares.json"
            path.write_text("keep", encoding="utf-8")
            when = datetime(2026, 11, 14, tzinfo=timezone.utc)
            self.assertFalse(save_rows(path, [], when))
            self.assertEqual(path.read_text(encoding="utf-8"), "keep")
            self.assertTrue(save_rows(path, [{"id": "HSR-1"}], when))
            self.assertIn("HSR-1", path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
