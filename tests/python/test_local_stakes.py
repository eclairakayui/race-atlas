from argparse import Namespace
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from local_stakes import index_rows, make_row, national_html, reconcile
from local_stakes_catalog import reconcile_ids, registry_proposal
from local_stakes_collect import run


class LocalStakesTests(unittest.TestCase):
    def test_reads_local_grades_and_turf_from_nar_html(self):
        body = """
        <meta charset="utf-8"><div class="scheduleArea_title"><h3>重賞競走一覧（2027年）</h3></div>
        <div class="chartBody"><div class="cellCol" id="month_07"><ul class="race">
          <li class="age_3 GDJ"><span class="name">架空芽生賞</span><span class="area">盛岡</span>
          <span class="date">7月5日</span><span class="course">芝1700</span>
          <span class="class"><span class="icon --other">M2</span></span>
          <span class="mare"><span class="icon">牝</span></span></li>
        </ul></div></div>
        """.encode()
        row, = national_html(body, 2027, "fixture")
        self.assertEqual((row["date"], row["surface"], row["distanceMeters"], row["grade"]), ("2027-07-05", "turf", 1700, "M2"))
        self.assertEqual(row["sexes"], ["female"])
        self.assertEqual(row["series"], ["グランダム・ジャパン"])

    def test_distinguishes_same_names_across_districts_and_stops_duplicates(self):
        kochi = make_row(2027, "高知", "3月1日", "架空同名賞", "重賞", "1300", "test")
        saga = make_row(2027, "佐賀", "3月4日", "架空同名賞", "重賞", "1800", "test")
        self.assertEqual(set(index_rows([kochi, saga], "fixture")), {"kochi:架空同名賞", "saga:架空同名賞"})
        with self.assertRaisesRegex(ValueError, "Duplicate official identities"):
            index_rows([kochi, kochi], "fixture")

    def test_reports_field_conflicts_and_missing_official_rows(self):
        first = make_row(2027, "高知", "3月1日", "架空試験賞", "重賞", "1300", "html")
        second = {**first, "distanceMeters": 1400, "sources": ["pdf"]}
        primary = index_rows([first], "primary")
        self.assertEqual(reconcile(primary, index_rows([second], "secondary"), "pdf", True)[0]["field"], "distanceMeters")
        self.assertEqual(first["distanceMeters"], 1300)
        self.assertEqual(reconcile({}, primary, "pdf", True)[0]["field"], "missing")

    def test_retains_id_when_a_reference_is_confirmed_and_keeps_a_reviewed_change(self):
        past = make_row(2026, "高知", "3月1日", "架空旧称賞", "重賞", "1300", "past")
        current = make_row(2027, "高知", "3月2日", "架空新称賞", "重賞", "1400", "current")
        archive = index_rows([past], "archive")
        registry = registry_proposal([], reconcile_ids(archive, {}, {}))
        confirmed = reconcile_ids(archive, index_rows([current], "current"), {"aliases": {"kochi:架空新称賞": "kochi:架空旧称賞"}})
        official, reference, published = confirmed["kochi:架空旧称賞"]
        self.assertTrue(published)
        self.assertEqual((official["date"], reference["date"]), ("2027-03-02", "2026-03-01"))
        self.assertEqual(registry_proposal(registry, confirmed), registry)

    def test_blocks_publication_when_source_coverage_fails(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            annual = root / "data/local/2027"
            annual.mkdir(parents=True)
            (annual / "sources.json").write_text(json.dumps({"year": 2027, "sources": []}))
            (annual / "reviewed.json").write_text(json.dumps({"year": 2027, "sourceHashes": {}}))
            (annual.parent / "race-ids.json").write_text("[]")
            (annual / "source-snapshot.json").write_text("{}")
            (root / "data/routes").mkdir()
            (root / "data/routes/rules.json").write_text("{}")
            catalog = root / "data/catalog.json"
            original = b'{"races": [{"id": "existing"}]}\n'
            catalog.write_bytes(original)
            args = Namespace(year=2027, action="build", cache=root / "cache", output=root / "output",
                             snapshot=annual / "source-snapshot.json", catalog=catalog, apply=True, allow_loss=False)
            with patch("local_stakes_collect.ROOT", root), patch("local_stakes_collect.assemble", return_value=(
                None, {"sourceDiscrepancies": [{"field": "missing"}]}, [],
            )):
                with self.assertRaisesRegex(ValueError, "Review coverage"):
                    run(args)
            self.assertEqual(catalog.read_bytes(), original)
