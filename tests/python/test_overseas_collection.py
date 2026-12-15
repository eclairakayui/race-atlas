from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from jra.sources import read_json
from nar_collect import changed, losses
from overseas.catalog import distance, historical_reference, make_records, make_reference_records, merge
from overseas.history import grouped_starts, parse_history, race_key


class OverseasCollectionTest(unittest.TestCase):
    def test_distinguishes_public_metres_from_unit_conversion(self):
        metres, source = distance({"label": "1 ¼ miles", "unit": "mi", "value": 1.25})
        self.assertEqual((metres, source["basis"]), (2012, "converted"))
        metres, source = distance({"label": "1m4f / about 2400m", "unit": "mi", "value": 1.5, "officialMeters": 2400})
        self.assertEqual((metres, source["basis"]), (2400, "official"))
        self.assertEqual(distance({"label": "1000yd", "unit": "yd", "value": 1000})[0], 914)
        self.assertEqual(distance({"label": "6f", "unit": "f", "value": 6})[0], 1207)

    def test_history_is_year_bound_and_deduplicates_starts(self):
        body = """<title>JRA所属馬海外遠征の記録（2022年）</title>
        <table class="historia_list">
        <tr><td>5月1日</td><td>試験馬</td><td>牡3歳</td><td>アメリカ</td><td>試験競走（G1）</td><td>騎手</td><td>調教師</td><td>1着</td></tr>
        <tr><td>5月1日</td><td>取消馬</td><td>牡3歳</td><td>アメリカ</td><td>試験競走（G1）</td><td>騎手</td><td>調教師</td><td>取消</td></tr>
        </table>""".encode()
        url = "https://www.jra.go.jp/keiba/overseas/historia/2022.html"
        rows = parse_history(body, 2022, url)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["affiliation"], "jra")
        self.assertEqual(rows[0]["date"], "2022-05-01")
        groups = grouped_starts(rows * 2, {}, {"US:試験競走": "os-test"})
        self.assertEqual((groups[0]["raceId"], groups[0]["startCount"]), ("os-test", 1))
        with self.assertRaises(ValueError):
            parse_history(body, 2023, url)

    def test_homonyms_remain_distinct(self):
        name = "クイーンエリザベスステークス"
        self.assertNotEqual(race_key("AU", name, "G1"), race_key("AU", name, "G3"))
        self.assertNotEqual(race_key("AU", name, "G1"), race_key("GB", name, "G1"))

    def test_partial_fixture_never_gets_the_previous_distance(self):
        race = {"id": "os-sample", "name": "試験競走", "localName": "Example Stakes", "country": "GB",
                "reason": "Programme", "month": 10, "venue": "Course", "organizer": "Host",
                "routeDistance": 2400, "sources": ["host"]}
        _, edition = make_records(race, 2027, {"host": "https://example.org"})
        self.assertEqual(edition["scheduledMonth"], 10)
        self.assertEqual(edition["date"], {"state": "pending"})
        self.assertEqual(edition["distanceMeters"], {"state": "pending"})
        self.assertNotIn("distanceOrigin", edition)
        with self.assertRaises(ValueError):
            make_records({**race, "date": "2026-10-04"}, 2027, {"host": "https://example.org"})

    def test_an_overseas_removal_is_a_blocked_loss(self):
        before = read_json(ROOT / "data/catalog.json")
        after = {**before, "editions": [e for e in before["editions"] if e["raceId"] != "os-sa-cup"]}
        self.assertTrue(losses(changed(before, after, 2027, {"os-sa-cup"})))

    def test_promotion_keeps_one_edition_and_its_archived_reference(self):
        race = {"id": "os-test", "name": "試験競走", "localName": "Trial Stakes", "country": "GB", "reason": "Archive"}
        historical = {"id": "os-test", "year": 2026, "month": 12, "venue": "Past Course", "grade": "GI",
                      "surface": "turf", "distance": {"label": "2000m", "value": 2000, "unit": "m"},
                      "age": {"min": 3}, "sources": ["past"], "themes": ["theme-os-test"]}
        urls = {"past": "https://example.org/archive", "current": "https://example.org/current"}
        reference = historical_reference(historical, None, 2027, urls)
        imported = make_reference_records(race, reference, 2027)
        current = {"id": "os-test", "date": "2027-11-28", "venue": "Current Course", "grade": "GII",
                   "surface": "turf", "age": {"min": 3}, "distance": {"label": "2400m", "value": 2400, "unit": "m"},
                   "organizer": "Host", "sources": ["current"], "themes": []}
        promoted = make_records({**race, **current}, 2027, urls)
        promoted[1]["historicalReference"] = reference
        catalog = read_json(ROOT / "data/catalog.json")
        rules = read_json(ROOT / "data/routes/rules.json")
        review = {"themes": [{"id": "theme-os-test", "name": "試験路線", "description": "Fixture"}], "historical": [historical], "editions": []}
        ids = {"os-test": race}
        first = merge(catalog, 2027, ids, [imported], review, rules, [])
        self.assertEqual(imported[1]["sourceUrls"], [])
        self.assertEqual(imported[1]["date"], {"state": "pending"})
        self.assertEqual(imported[1]["distanceMeters"], {"state": "pending"})
        review["editions"] = [current]
        second = merge(first, 2027, ids, [promoted], review, rules, [])
        self.assertEqual([r for r in second["editions"] if r["raceId"] == "os-test"], [promoted[1]])
        self.assertEqual(promoted[1]["historicalReference"]["distanceMeters"], 2000)
        self.assertEqual(promoted[1]["distanceMeters"]["value"], 2400)
        self.assertEqual(merge(second, 2027, ids, [promoted], review, rules, []), second)
        self.assertEqual(second["connections"], catalog["connections"])
        membership = next(r for r in second["routes"] if r["id"] == "theme-os-test")["memberships"][0]
        self.assertEqual(membership["classification"]["status"], "confirmed")

    def test_month_is_omitted_when_archived_start_months_differ(self):
        group = {"starts": [
            {"year": 2025, "date": "2025-11-01"},
            {"year": 2026, "date": "2026-10-31", "grade": "G1", "sourceUrl": "https://example.org/archive"},
        ]}
        reference = historical_reference({"id": "os-test"}, group, 2027, {})
        self.assertNotIn("month", reference)
        self.assertEqual(reference["grade"], "GI")
        with self.assertRaises(ValueError):
            historical_reference({"id": "os-test", "year": 2027}, group, 2027, {})


if __name__ == "__main__":
    unittest.main()
