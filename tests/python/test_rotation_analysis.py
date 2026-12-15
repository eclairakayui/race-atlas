from copy import deepcopy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from rotation_analysis import analyze, threshold_scenarios
from rotation_jra_profile import profile_rows


CATALOG = {"races": [{"id": race} for race in ("race-a", "race-b", "race-c")]}


class RotationTests(unittest.TestCase):
    def setUp(self):
        self.data = {"schemaVersion": 1, "kind": "synthetic", "asOf": "2027-01-31", "events": [], "starts": [],
                     "adjacencies": [], "sources": [
                         {"id": "fixture", "url": "https://example.invalid/fixture", "retrievedAt": "2027-01-31T12:00:00+09:00"},
                     ]}

    def event(self, key, date, race=None, *, country="JP", name="架空競走", status="final"):
        event = {"id": f"fixture:{key}", "date": date, "country": country, "name": name, "venue": "架空場",
                 "distanceMeters": 1800, "surface": "dirt", "status": status, "sourceId": "fixture"}
        if race:
            event["catalogMatch"] = {"raceId": race, "basis": "テスト上の永続競走ID", "sourceId": "fixture"}
        self.data["events"].append(event)

    def start(self, horse, event, status="finished", affiliation="jra", verification="verified"):
        row = {"horseId": f"fixture:{horse}", "horseName": "同名の架空馬", "eventId": f"fixture:{event}", "status": status,
               "finish": 1 if status == "finished" else None, "affiliation": affiliation, "sourceId": "fixture",
               "verification": verification}
        self.data["starts"].append(row)
        return row

    def link(self, horse, start, end):
        self.data["adjacencies"].append({"horseId": f"fixture:{horse}", "fromEventId": f"fixture:{start}",
                                        "toEventId": f"fixture:{end}", "sourceId": "fixture", "basis": "テストで隣接を確認"})

    def analyze(self, start=2022, end=2026):
        return analyze(self.data, CATALOG, start, end)

    def test_repeated_horse_distinct_horses_calendar_years_and_missing_denominators(self):
        for key, timing, race in (("a22", "2022-12-20", "race-a"), ("b23", "2023-01-03", "race-b"),
                                  ("a24", "2024-01-01", "race-a"), ("b24", "2024-01-21", "race-b"),
                                  ("outside", "2024-02-01", None)):
            self.event(key, timing, race)
        for horse, start, end in (("one", "a22", "b23"), ("one", "a24", "b24"), ("two", "a24", "b24")):
            self.start(horse, start)
            self.start(horse, end)
            self.link(horse, start, end)
        self.start("missing", "b24")
        self.start("different", "a24")
        self.start("different", "outside")
        self.link("different", "a24", "outside")
        result = self.analyze()
        edge, = result["connections"]
        self.assertEqual((edge["instances"], edge["uniqueHorses"], edge["yearCount"], edge["years"]), (3, 2, 2, [2023, 2024]))
        self.assertEqual((edge["meanDays"], edge["medianDays"]), (18, 20))
        self.assertEqual((edge["previous"]["numerator"], edge["previous"]["denominator"], edge["previous"]["share"]), (3, 3, 1))
        self.assertEqual((edge["previous"]["unknown"], edge["previous"]["confirmationRate"]), (1, 0.75))
        self.assertEqual((edge["next"]["numerator"], edge["next"]["denominator"], edge["next"]["share"]), (3, 4, 0.75))
        base = dict(name="baseline", minInstances=2, minYears=2, minPreviousShare=0, minNextShare=0, minConfirmation=0.5)
        self.assertEqual([s["matchingConnections"] for s in threshold_scenarios(result["connections"],
                         [base, {**base, "minConfirmation": 0.9}, {**base, "minNextShare": 0.8}])], [1, 0, 0])

    def test_cancellations_exclusions_after_start_and_reviewed_identity(self):
        self.event("a", "2024-01-01", "race-a")
        self.event("withdrawn", "2024-01-05")
        self.event("excluded", "2024-01-10")
        self.event("stopped", "2024-01-20", "race-b")
        first = self.start("one", "a")
        self.data["horseAliases"] = [{"sourceHorseId": "nar:other-code", "horseId": "fixture:one", "sourceId": "fixture"}]
        self.data["starts"].append({**first, "horseId": "nar:other-code", "horseName": "Other spelling"})
        self.start("one", "withdrawn", "cancelled")
        self.start("one", "excluded", "excluded")
        self.start("one", "stopped", "didNotFinish", affiliation="local")
        self.link("one", "a", "stopped")
        result = self.analyze()
        self.assertEqual((result["input"]["uniqueRows"], result["input"]["verifiedActualStarts"]), (4, 2))
        self.assertEqual(result["connections"][0]["medianDays"], 19)
        self.data["starts"].append({**first, "finish": 2})
        with self.assertRaisesRegex(ValueError, "Conflicting duplicate"):
            self.analyze()

    def test_unmapped_intermediate_and_incomplete_histories_do_not_create_links(self):
        self.event("a", "2024-01-01", "race-a")
        self.event("c", "2024-01-10")
        self.event("b", "2024-01-20", "race-b")
        for event in ("a", "c", "b"):
            self.start("intervening", event)
        self.link("intervening", "a", "c")
        self.link("intervening", "c", "b")
        for event in ("a", "b"):
            self.start("gap", event)
        result = self.analyze()
        self.assertEqual(result["connections"], [])
        self.assertEqual(result["coverage"]["previous"]["unknown"], 3)
        self.link("intervening", "a", "b")
        with self.assertRaisesRegex(ValueError, "contradicts"):
            self.analyze()

    def test_unconfirmed_row_blocks_an_apparent_adjacent_pair(self):
        self.event("a", "2024-01-01", "race-a")
        self.event("uncertain", "2024-01-10")
        self.event("b", "2024-01-20", "race-b")
        self.start("one", "a")
        self.start("one", "uncertain", "unknown", verification="unverified")
        self.start("one", "b")
        self.link("one", "a", "b")
        with self.assertRaisesRegex(ValueError, "contradicts"):
            self.analyze()

    def test_window_boundaries_zero_denominator_and_renamed_overseas_race(self):
        self.event("before", "2021-12-29", "race-a")
        self.event("inside", "2022-01-05", "race-b", name="改称前")
        self.event("extended", "2023-01-02", "race-b", country="US", name="改称後")
        self.start("one", "before")
        self.start("one", "inside", affiliation="local")
        self.start("one", "extended", "disqualifiedAfterStart", affiliation="overseas")
        self.link("one", "before", "inside")
        self.link("one", "inside", "extended")
        first, second = self.analyze(2022, 2022)["connections"]
        self.assertEqual((first["previous"]["share"], first["next"]["denominator"], first["next"]["share"]), (1, 0, None))
        self.assertEqual((second["previous"]["share"], second["next"]["share"], second["years"]), (0, 1, [2023]))
        self.assertEqual(self.analyze(2022, 2023)["connections"][1]["previous"]["share"], 0.5)

    def test_confirmed_career_end_and_debut_in_denominators(self):
        self.event("a", "2025-01-01", "race-a")
        self.event("b", "2025-01-20", "race-b")
        self.start("one", "a")
        self.start("one", "b")
        self.link("one", "a", "b")
        self.start("two", "a")
        self.start("three", "b")
        self.data["boundaries"] = [
            {"horseId": "fixture:two", "eventId": "fixture:a", "kind": "careerEnd", "sourceId": "fixture", "basis": "引退済み"},
            {"horseId": "fixture:three", "eventId": "fixture:b", "kind": "debut", "sourceId": "fixture", "basis": "初出走確認"},
        ]
        edge, = self.analyze()["connections"]
        self.assertEqual(edge["previous"]["share"], 0.5)
        self.assertEqual(edge["next"]["share"], 0.5)
        self.assertEqual(edge["next"]["confirmedNoAdjacent"], 1)

    def test_reproducible_and_rejects_results_after_snapshot_date(self):
        self.event("a", "2026-01-01", "race-a")
        self.event("b", "2026-01-20", "race-b")
        self.start("one", "a")
        self.start("one", "b")
        self.link("one", "a", "b")
        shuffled = deepcopy(self.data)
        shuffled["events"].reverse()
        shuffled["starts"].reverse()
        self.assertEqual(analyze(shuffled, CATALOG), self.analyze())
        self.data["asOf"] = "2026-01-15"
        with self.assertRaisesRegex(ValueError, "Invalid source retrieval|Invalid event date"):
            self.analyze()

    def test_jra_profile_adapter_uses_local_synthetic_html_and_preserves_cancellation(self):
        header = "".join(f"<th>{text}</th>" for text in ("年月日", "場", "レース名", "距離", "馬場", "頭数", "人気", "着順"))
        body = (f"<h1>競走馬情報 架空馬</h1><table><caption>出走レース</caption><thead><tr>{header}</tr></thead>"
                "<tbody><tr><td>2026年1月5日</td><td>東京</td><td>架空賞</td><td>芝1600</td><td>良</td>"
                "<td>10</td><td></td><td>取消</td></tr></tbody></table>").encode("cp932")
        heading, (row,) = profile_rows(body)
        self.assertIn("架空馬", heading)
        self.assertEqual(row, ("2026-01-05", "東京", "架空賞", "turf", 1600, "", "cancelled", None))
