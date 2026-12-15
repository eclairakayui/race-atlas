from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from reference_placements import apply_review


class ReferencePlacementTest(unittest.TestCase):
    def test_confirmed_fields_and_contradictory_later_schedule_are_preserved(self):
        edition = {"year": 2027, "raceId": "fictional", "date": {"state": "known", "value": "2027-11-05"},
                   "scheduledMonth": 11, "venue": {"state": "known", "value": "Example"},
                   "distanceMeters": {"state": "known", "value": 1600}, "sourceUrls": ["https://example.invalid/2027"],
                   "publicationStatus": "confirmed"}
        catalog = {"races": [{"id": "fictional", "name": "Fictional", "organizer": "overseas"}], "editions": [edition]}
        review = {"fictional": {"name": "Fictional",
                  "reference": {"year": 2026, "distanceMeters": 1200, "sourceUrls": ["https://example.invalid/2026"]},
                  "confirmed": {"venue": "Example", "meetingDates": {"start": "2027-10-29", "end": "2027-10-30"},
                                "sourceUrls": ["https://example.invalid/meeting"]}}}
        apply_review(catalog, 2027, review)
        self.assertEqual(edition["date"]["value"], "2027-11-05")
        self.assertEqual(edition["scheduledMonth"], 11)
        self.assertEqual(edition["distanceMeters"]["value"], 1600)
        self.assertEqual(edition["historicalReference"]["distanceMeters"], 1200)
        self.assertNotIn("meetingDates", edition)
