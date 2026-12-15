from copy import deepcopy
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from jra.sources import read_json
from route_audit import audit_routes, markdown_report, route_diff
from route_catalog import build_routes, classify, cohort_for, distance_band


class RouteCollectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data = ROOT / "data"
        cls.catalog = read_json(data / "catalog.json")
        cls.defs = read_json(data / "routes/definitions.json")
        cls.rules = read_json(data / "routes/rules.json")
        cls.review = read_json(data / "routes/2027/reviewed.json")
        cls.official = read_json(data / "routes/2027/official.json")
        cls.history = read_json(data / "routes/2027/history.json")
        cls.output = build_routes(cls.catalog, 2027, cls.defs, cls.rules, cls.review, cls.official, cls.history)

    def test_distance_boundaries_and_adult_age_cohort(self):
        self.assertEqual([distance_band("turf", d, self.rules) for d in (1400, 1401, 1699, 1700, 2400, 2500)],
                         ["sprint", "mile", "mile", "middle", "middle", "long"])
        self.assertEqual(distance_band("dirt", 1700, self.rules), "middle")
        self.assertEqual(cohort_for({"min": 3}), "adult")
        self.assertEqual(cohort_for({"min": 3, "max": 3}), "u3")

    def test_classic_period_and_mixed_races(self):
        args = (self.rules, {}, "2027-05-30")
        self.assertEqual(classify("sample", "u3", "turf", 1800, False, "2027-06-27", "GIII", *args)[0],
                         "basic-u3-turf-middle")
        self.assertEqual(classify("sample", "adult", "turf", 1600, False, "2027-06-06", "GI", *args)[0],
                         "basic-adult-turf-mile")

    def test_replay_preserves_race_facts_and_is_idempotent(self):
        self.assertEqual(self.catalog["races"], self.output["races"])
        self.assertEqual(self.catalog["editions"], self.output["editions"])
        again = build_routes(self.output, 2027, self.defs, self.rules, self.review, self.official, self.history)
        self.assertEqual(again, self.output)
        self.assertFalse(any(any(value.values()) for value in route_diff(again, self.output, 2027).values()))

    def test_removing_trial_from_catalog_detects_missing_official_trial(self):
        catalog = deepcopy(self.output)
        next_edge = next(edge for edge in catalog["connections"] if edge["kind"] == "officialTrial")
        catalog["connections"].remove(next_edge)
        report = audit_routes(catalog, 2027, self.official, self.review["candidates"])
        self.assertIn((next_edge["routeId"], next_edge["fromRaceId"], next_edge["toRaceId"]),
                      report["errors"]["missingOfficialTrials"])

    def test_unknown_date_is_distinct_from_reversed_order(self):
        catalog = deepcopy(self.output)
        edge = next(e for e in catalog["connections"] if e["kind"] == "officialTrial")
        edition = next(e for e in catalog["editions"] if e["raceId"] == edge["fromRaceId"])
        edition["date"] = {"state": "pending"}
        report = audit_routes(catalog, 2027, self.official, self.review["candidates"])
        self.assertTrue(report["chronologyUnavailable"])

    def test_historical_data_is_only_provisional(self):
        late = {row["raceId"] for row in self.review["provisional"]}
        for race_id in late:
            edition = next(e for e in self.output["editions"] if e["raceId"] == race_id)
            self.assertEqual(edition["distanceMeters"], {"state": "pending"})
            member = next(m for r in self.output["routes"] if r["kind"] == "basic" for m in r["memberships"]
                          if m["raceId"] == race_id and m["classification"]["standing"] == "primary")
            self.assertEqual(member["classification"]["status"], "provisional")
            self.assertEqual(member["classification"]["sourceYear"], 2026)

    def test_reviewed_summer_meeting_and_distance_changes(self):
        routes = {r["id"]: {m["raceId"] for m in r["memberships"]} for r in self.output["routes"]}
        self.assertIn("jra-0093", routes["theme-summer-juvenile"])
        self.assertIn("jra-0082", routes["basic-adult-dirt-middle"])
        self.assertNotIn("jra-0082", routes["basic-adult-dirt-mile"])

    def test_report_renders_central_and_local_entry_limits(self):
        report = audit_routes(self.output, 2027, self.official, self.review["candidates"])
        rendered = markdown_report(self.output, 2027, report, self.review["candidates"])
        self.assertIn("地方所属 上位2頭", rendered)
        self.assertIn("JRA所属 3着以内 上位2頭", rendered)


if __name__ == "__main__":
    unittest.main()
