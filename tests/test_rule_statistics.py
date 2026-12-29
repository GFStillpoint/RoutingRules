from datetime import date, timedelta
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from rule_statistics import BEGIN, END, duplicate_count, refresh, replace_section, roll
from pipeline.charts import GROUPS, figure, ticks, total


def sample(day, offset=0):
    counts = dict(zip(GROUPS, (30 + offset, 4, 14, 8)))
    return {"date": day.isoformat(), "counts": counts, "loon": 53 + offset, "singbox": 56 + offset}


class TestRuleStatistics(unittest.TestCase):
    def setUp(self):
        self.day = date(2026, 12, 31)
        self.state = {"release_id": "v1", "days": [sample(self.day - timedelta(days=1)), sample(self.day)]}

    def test_reruns_do_not_count_the_same_release_twice(self):
        tomorrow = self.day + timedelta(days=1)
        same = roll(self.state, sample(self.day), tomorrow, "v1", False)
        self.assertEqual(same, self.state)
        updated = roll(same, sample(self.day, 2), self.day, "v2", False)
        self.assertEqual([total(row) for row in updated["days"]], [56, 58])
        self.assertEqual(updated, roll(updated, sample(self.day, 2), self.day, "v2", True))

    def test_year_boundary_and_flat_schedule(self):
        day = self.day + timedelta(days=1)
        rows = roll(self.state, sample(day), day, "v1", True)["days"]
        self.assertEqual(rows[-1]["date"], "2027-01-01")
        self.assertEqual(total(rows[-1]), total(rows[-2]))
        self.assertIn("1/1", figure(rows, False, False))

    def test_gap_keeps_previous_totals_and_limits_history(self):
        day = self.day + timedelta(days=24)
        rows = roll(self.state, sample(day, -4), day, "v2", True)["days"]
        self.assertEqual(len(rows), 11)
        self.assertTrue(all(d["carried"] for d in rows[:-1]))
        self.assertNotIn("carried", rows[-1])
        self.assertEqual(total(rows[-1]) - total(rows[0]), -4)
        with self.assertRaises(ValueError):
            roll(self.state, sample(day), self.day - timedelta(days=1), "v2", True)

    def test_only_generated_block_is_replaced(self):
        old = "intro\n" + BEGIN + "\nold\n" + END + "\nend\n"
        self.assertEqual(replace_section(old, "new"), old.replace("old", "new"))
        for text in ("", old + BEGIN, END + BEGIN, old + END):
            with self.assertRaises(ValueError):
                replace_section(text, "new")

    def test_mixed_changes_and_flat_series(self):
        self.assertGreater(len(ticks(0, 0)), 1)
        rows = self.state["days"]
        for change in (True, False):
            for dark in (True, False):
                ET.fromstring(figure(rows, change, dark))
        rows[-1]["counts"].update(US=24, Direct=11)
        svg = figure(rows, True, False)
        self.assertIn(">-3</text>", svg)
        self.assertIn(">+3</text>", figure([rows[1], rows[0]], True, False))
        self.assertNotIn('height="-', svg)
        self.assertNotIn("script", svg)

    def test_pairwise_duplicates_counted_once_per_extra_membership(self):
        pairs = [("A", "B"), ("A", "C"), ("B", "C")]
        peers = [{"categories": pair, "rule": {"value": "shared"}} for pair in pairs]
        self.assertEqual(duplicate_count({"retained_exact_duplicates": peers}), 2)

    def test_published_inputs_regenerate_identical_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "reports").mkdir()
            for name in ("release", "statistics", "validation", "conflicts"):
                f = Path("reports") / (name + ".json")
                (root / f).write_bytes((ROOT / f).read_bytes())
            (root / "subscriptions").symlink_to(ROOT / "subscriptions", target_is_directory=True)
            readme = root / "README.md"
            readme.write_bytes((ROOT / "README.md").read_bytes())
            day = date.fromisoformat(json.loads((root / "reports/statistics.json").read_text())["days"][-1]["date"])
            refresh(root, day)
            self.assertEqual(readme.read_bytes(), (ROOT / "README.md").read_bytes())
            md = readme.read_text().split(BEGIN)[1].split(END)[0]
            paths = re.findall(r'(?:src|srcset)="([^"]+)"', md)
            self.assertEqual(len(set(paths)), 4)
            for path in paths:
                self.assertEqual((root / path).read_bytes(), (ROOT / path).read_bytes())
                ET.parse(root / path)
            self.assertIn("<details>", md)
            self.assertTrue(all(group in md for group in GROUPS))
            self.assertNotIn("DOMAIN-SUFFIX", md)
            self.assertNotIn("http", md)

    def test_reject_failed_probes_before_writing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "reports").mkdir()
            (root / "reports/validation.json").write_text('{"passed":true,"probes":[{"passed":false}]}')
            with self.assertRaisesRegex(ValueError, "failed validation"):
                refresh(root, self.day)
            self.assertFalse((root / "README.md").exists())
            self.assertFalse((root / "reports/figures").exists())
