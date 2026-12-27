"""Standard-library tests for the two experiment CSV layouts."""

import csv
import io
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
sys.path.insert(0, str(EXAMPLES))
from summarize_trials import summarize  # noqa: E402


DAY = "case storage_at start_min end_min loss_kw min_v low high overload converged".split()
SWEEPS = "start_min end_min impedance_pct sweep max_voltage_change_v case_converged".split()


def csv_file(header, rows):
    file = io.StringIO()
    writer = csv.writer(file)
    writer.writerow(header)
    writer.writerows(rows)
    file.seek(0)
    return file


def regular(bus="B1"):
    return [["site", bus, i, i + 60, 2, 395, 0, 0, 0, 1] for i in range(0, 1440, 60)]


class TrialTests(unittest.TestCase):
    def test_cut_and_simultaneous_flags(self):
        rows = regular()
        rows[:1] = [
            ["site", "B1", 0, 12.5, 12, 379.999999, 1, 0, 1, 1],
            ["site", "B1", 12.5, 60, 0, 400, 0, 1, 0, 1],
        ]
        line = summarize(csv_file(DAY, rows))[0]
        self.assertIn("25 段，线损 48.500000 kWh", line)  # 12 * 12.5/60 + 23 * 2
        self.assertIn("379.999999 V，已知越限 60 分钟", line)

    def test_group_by_both_case_and_bus(self):
        baseline = regular()
        for row in baseline:
            row[0] = "baseline"
        result = summarize(csv_file(DAY, regular() + regular("A,B") + baseline))
        self.assertEqual(len(result), 3)
        self.assertIn("A,B", result[1])

    def test_failed_interval_is_not_zero_loss(self):
        rows = regular()
        rows[0][6] = 1
        rows[-1][4:] = ["", "", "", "", "", 0]
        line = summarize(csv_file(DAY, rows))[0]
        self.assertIn("全天线损和最低电压未知", line)
        self.assertIn("已知越限 60 分钟，未收敛 60 分钟", line)

    def test_gaps_duplicates_crossing_and_short_days(self):
        rows = regular()
        for bad in (rows[1:], rows[:-1], rows[:1] + rows, rows[:2][::-1] + rows[2:]):
            with self.assertRaises(ValueError):
                summarize(csv_file(DAY, bad))
        rows[0][3] = rows[1][2] = 61
        with self.assertRaises(ValueError):
            summarize(csv_file(DAY, rows))

    def test_missing_nonfinite_and_inconsistent_values(self):
        for index, value in [(4, ""), (4, "inf"), (5, "NaN"), (5, -1), (8, ""), (9, 0), (9, 2)]:
            rows = regular()
            rows[0][6] = 1  # An earlier true flag cannot hide a later missing flag.
            rows[0][index] = value
            with self.subTest(index=index, value=value), self.assertRaises(ValueError):
                summarize(csv_file(DAY, rows))

    def test_csv_shape(self):
        rows = regular()
        for header, data in [(DAY, []), (DAY[:-1], [r[:-1] for r in rows]),
                             (DAY, [rows[0][:-1]]), (DAY + DAY[:1], rows)]:
            with self.assertRaises(ValueError):
                summarize(csv_file(header, data))

    def test_sweeps_convergence_and_failure(self):
        rows = [[660, 720, 100, 1, 0.02, 1], [660, 720, 100, 2, 1e-10, 1]]
        self.assertIn("2 轮，末轮最大电压变化 1.000000e-10 V，已收敛",
                      summarize(csv_file(SWEEPS, rows))[0])
        failed = [[900, 960, 500, i, i / 2, 0] for i in range(1, 257)]
        self.assertIn("256 轮，末轮最大电压变化 1.280000e+02 V，未收敛",
                      summarize(csv_file(SWEEPS, failed))[0])

    def test_broken_history(self):
        for index, value in [(0, 10), (2, 200), (3, 3), (4, ""), (4, "inf"), (4, 1e-9), (5, 0)]:
            rows = [[0, 60, 100, 1, 0.02, 1], [0, 60, 100, 2, 1e-11, 1]]
            rows[1][index] = value
            with self.subTest(index=index, value=value), self.assertRaises(ValueError):
                summarize(csv_file(SWEEPS, rows))

    def test_cli_reads_browser_bom_and_rejects_missing_rows(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "FeederScope-site.csv"
            command = [sys.executable, "-B", "-X", "utf8", str(EXAMPLES / "summarize_trials.py")]
            for rows in (regular(), regular()[:-1]):
                source.write_bytes(csv_file(DAY, rows).getvalue().encode("utf-8-sig"))
                result = subprocess.run(command + [str(source)], capture_output=True, encoding="utf-8")
                self.assertEqual(result.returncode, 0 if len(rows) == 24 else 2)
                self.assertNotIn("Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()
