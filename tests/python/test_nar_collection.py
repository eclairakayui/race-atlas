from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from jra.catalog import merge_year
from jra.sources import read_json
from nar.extract import annual_html
from nar_collect import changed, losses, run
from route_catalog import known


def annual_fixture(months):
    return ("<div id='list'>" + "".join(
        f"<div class='month'><h3>2027年 {month}月</h3><ul>"
        f"<li class='js-item' data-cate='age_3' data-subcate='[mare]'>"
        f"<p>{month}月5日（金）</p><h4 class='jpn2'>テスト{month}</h4><p>大井 右1700m</p></li></ul></div>"
        for month in months
    ) + "</div>").encode()


class NarCollectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = read_json(ROOT / "data/catalog.json")
        cls.races = {race["id"]: race for race in cls.catalog["races"]}
        cls.editions = {edition["raceId"]: edition for edition in cls.catalog["editions"]}

    def test_annual_parser_rejects_partial_or_wrong_year(self):
        row = annual_html(annual_fixture(range(1, 13)), 2027)[0]
        self.assertEqual((row["date"], row["grade"], row["distanceMeters"], row["femaleOnly"]),
                         ("2027-01-05", "JpnII", 1700, True))
        for months, year in ((range(1, 11), 2027), (range(1, 13), 2026)):
            with self.assertRaises(ValueError):
                annual_html(annual_fixture(months), year)

    def test_central_regeneration_preserves_local_entities_and_both_route_collections(self):
        jra_races = [race for race in self.races.values() if race["organizer"] == "jra"]
        jra_editions = [self.editions[race["id"]] for race in jra_races]
        self.assertEqual(merge_year(self.catalog, jra_races, jra_editions, 2027), self.catalog)

    def test_published_plan_keeps_grade_and_host_facts_separate(self):
        self.assertEqual(known(self.editions["nar-0046"], "grade"), "GI")
        self.assertEqual(known(self.editions["nar-0040"], "grade"), "JpnI")
        self.assertEqual(known(self.editions["nar-0040"], "venue"), "大井")
        self.assertEqual(known(self.editions["nar-0040"], "distanceMeters"), 2000)
        self.assertEqual(self.editions["nar-0040"]["eligibility"]["state"], "pending")
        self.assertEqual(self.editions["nar-0040"]["organizerName"], "特別区競馬組合")
        self.assertEqual(known(self.editions["nar-0002"], "sexes"), ["female"])
        self.assertTrue(self.editions["nar-0002"]["gradeProvisional"])
        self.assertEqual(self.editions["jra-0010"]["gradeReview"]["requestedGrade"], "GII")

    def test_candidate_loss_is_detected(self):
        proposal = deepcopy(self.catalog)
        row = next(entry for entry in proposal["editions"] if entry["raceId"] == "nar-0040")
        row["distanceMeters"] = {"state": "pending"}
        diff = changed(self.catalog, proposal, 2027, {"nar-0040"})
        self.assertTrue(losses(diff))

    def test_failed_coverage_cannot_overwrite_an_existing_catalog(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            published = folder / "catalog.json"
            published.write_bytes((ROOT / "data/catalog.json").read_bytes())
            snapshot = folder / "snapshot.json"
            snapshot.write_text("{}", encoding="utf-8")
            args = SimpleNamespace(action="build", apply=True, allow_loss=False, year=2027,
                                   catalog=published, output=folder / "out", snapshot=snapshot, cache=folder / "cache")
            before = published.read_bytes()
            with patch("nar_collect.assemble", return_value=(None, {"errors": {"missingFromAnnualList": ["試験競走"]}})):
                self.assertEqual(run(args), 1)
            self.assertEqual(published.read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
