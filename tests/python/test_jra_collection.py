from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from jra.audit import audit, difference, hard_failures
from jra.catalog import Registry, build_records, eligibility_value, merge_year, resolve_documents
from jra.extract import graded_html
from jra.sources import source_bytes


def race(name, aliases=(), previous=()):
    return {"name": name, "shortName": name, "aliases": list(aliases), "formerNames": list(previous)}


def fictional_html():
    return """<h2>重賞レース一覧 2027年</h2><table>
    <tr><td class="date">1月4日<span>月曜</span></td>
    <td class="race"><span class="grade_icon">GⅢ</span>試験競走</td>
    <td class="place">中山</td><td class="age">3歳牡・牝</td>
    <td class="course"><span>芝</span>2,000メートル</td></tr></table>""".encode()


class CollectionTest(unittest.TestCase):
    def test_html_and_sex_restriction(self):
        row, = graded_html(fictional_html(), 2027)
        self.assertEqual(row["fields"]["sexes"], ["female", "male"])
        self.assertEqual(row["fields"]["distanceMeters"], 2000)
        with self.assertRaises(ValueError):
            graded_html(fictional_html(), 2028)

    def test_id_resolution_requires_an_explicit_matching_name(self):
        registry = Registry({"jra-1": race("試験一", ["試験"], ["旧名"]),
                             "jra-2": race("試験二", ["試験"])})
        self.assertEqual(registry.resolve("旧名"), "jra-1")
        self.assertIsNone(registry.resolve("試験"))
        self.assertIsNone(registry.resolve("試験三"))

    def test_duplicate_official_rows_are_reported(self):
        row, = graded_html(fictional_html(), 2027)
        registry = Registry({"jra-1": race("試験競走")})
        _, failures, duplicates = resolve_documents({"graded-html": [row, row]}, registry)
        self.assertFalse(failures)
        self.assertEqual(duplicates[0]["raceId"], "jra-1")
        self.assertTrue(duplicates[0]["required"])

    def test_prior_year_hint_never_becomes_a_current_date_without_seasonal_evidence(self):
        registry = Registry({"jra-1": race("試験競走")})
        documents = {key: {} for key in ("graded-html", "graded-reference", "graded-calendar")}
        documents["listed-reference"] = {
            "jra-1": {"category": "listed", "location": "p1",
                      "fields": {"grade": "L"}, "scheduleHint": {"date": "2027-10-05", "venue": "東京"}},
        }
        urls = {"listed-reference": "https://www.jra.go.jp/example"}
        records, editions, *_ = build_records(registry, documents, {"importantOp": {}, "corrections": {}},
                                              {}, urls, 2027)
        self.assertEqual(len(records), 1)
        self.assertEqual(editions[0]["date"], {"state": "pending"})
        self.assertEqual(editions[0]["publicationStatus"], "provisional")

    def test_comparison_detects_swapped_identity_even_when_counts_match(self):
        first, second = "jra-1", "jra-2"
        base = {"races": [{**race("試験一"), "id": first, "organizer": "jra"},
                          {**race("試験二"), "id": second, "organizer": "jra"}],
                "editions": [{"raceId": second, "year": 2027, "publicationStatus": "confirmed",
                              "grade": {"state": "known", "value": "GI"}}]}
        lists = {source: {first: "flatGraded"} for source in
                 ("graded-html", "graded-reference", "graded-calendar")}
        lists["listed-reference"] = {}
        report = audit(base, 2027, lists, dict.fromkeys(lists, {}), {}, {})
        coverage = report["coverage"]["flatGraded"]
        self.assertEqual(coverage["officialOrSelectedCount"], coverage["registeredCount"])
        self.assertEqual(coverage["missingIds"], [first])
        self.assertEqual(coverage["unexpectedIds"], [second])
        self.assertEqual(report["withoutSources"], [second])

    def test_update_preserves_other_year_and_organizer(self):
        catalog = {"races": [{"id": "jra-1", "organizer": "jra"}, {"id": "local-1", "organizer": "local"}],
                   "editions": [{"raceId": "jra-1", "year": 2026},
                                {"raceId": "jra-1", "year": 2027},
                                {"raceId": "local-1", "year": 2027}]}
        after = merge_year(catalog, [], [], 2027)
        self.assertEqual(after["editions"], [catalog["editions"][0], catalog["editions"][2]])
        self.assertEqual(difference(catalog, after, 2027)["editions"]["removed"], ["jra-1"])

    def test_snapshot_rejects_modified_bytes(self):
        with TemporaryDirectory() as folder:
            cache = Path(folder)
            content = b"official snapshot"
            digest = sha256(content).hexdigest()
            path = cache / digest
            path.write_bytes(content)
            snapshot = {"test": {"sha256": digest}}
            self.assertEqual(source_bytes(cache, snapshot, "test"), content)
            path.write_bytes(b"modified")
            with self.assertRaisesRegex(ValueError, "Hash mismatch"):
                source_bytes(cache, snapshot, "test")

    def test_eligibility_combines_clauses_and_flags_conflicting_designations(self):
        self.assertEqual(eligibility_value(["国際・指定", "未出走馬・未勝利馬を除く"]),
                         "国際・指定 / 未出走馬・未勝利馬を除く")
        self.assertIsNone(eligibility_value(["指定", "特指"]))
        self.assertEqual(eligibility_value(["指定", "国際・特指"], "特指"), "国際・特指")

    def test_seasonal_failure_blocks_release(self):
        clean = {"unresolvedNames": [], "duplicateSourceRows": [], "coverage": {}, "referenceDifferences": {},
                 "duplicateRaceIds": [], "duplicateEditionIds": [], "suspectedDuplicateIds": [],
                 "missingRequiredFields": [], "withoutSources": [], "failedSeasonalSources": []}
        self.assertFalse(hard_failures(clean))
        self.assertTrue(hard_failures({**clean, "failedSeasonalSources": [{"source": "spring-test"}]}))


if __name__ == "__main__":
    unittest.main()
