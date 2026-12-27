"""Offline regression tests. Run with Python only, without importing pandapower."""

import json
import math
import sys
import unittest
from pathlib import Path


HERE = Path(__file__).resolve().parent
EXAMPLES = HERE.parent / "examples"
sys.path.insert(0, str(EXAMPLES))
from check_flow import read_case, run_day, solve  # noqa: E402


def example(name):
    return read_case(EXAMPLES / f"{name}.json")


def net(s):
    return s["load"] - s["pv"] + s["charge"] - s["discharge"]


class NewtonChecks(unittest.TestCase):
    def test_against_external_reference(self):
        refs = json.loads((HERE / "reference.json").read_text(encoding="utf-8"))
        self.assertEqual(set(refs["cases"]), {"studio", "original", "shared", "campus"})
        for name, ref in refs["cases"].items():
            result = run_day(example(name))
            self.assertEqual(len(ref["rows"]), len(result["rows"]))
            for key, value in ref["totals"].items():
                self.assertAlmostEqual(result["totals"][key], value, delta=1e-7)
            for row, expected in zip(result["rows"], ref["rows"]):
                with self.subTest(case=name, start=row["start"]):
                    self.assertLess(row["residualsKVA"][-1], 1e-9)
                    self.assertLess(abs(complex(row["balanceKW"], row["balanceKvar"])), 1e-8)
                    for key in ("start", "end", "sourceKW", "sourceKvar", "lossKW"):
                        self.assertAlmostEqual(row[key], expected[key], delta=1e-7)
                    self.assertEqual(len(row["nodes"]), len(expected["nodes"]))
                    for actual, target in zip(row["nodes"], expected["nodes"]):
                        for key, value in target.items():
                            if isinstance(value, (str, bool)):
                                self.assertEqual(actual[key], value)
                            else:
                                self.assertAlmostEqual(actual[key], value, delta=1e-7)

    def test_three_hour_split_keeps_energy_and_downstream_cost(self):
        # The given joint schedule never exports. Prices and wear are scenario assumptions.
        tariff = [0.33]*8 + [0.72]*2 + [1.16]*2 + [0.72]*5 + [1.28]*4 + [0.72]*2 + [0.33]
        original, shared = (example(k)["timeline"]["segments"] for k in ("studio", "shared"))
        target = math.fsum(net(s) for s in original[17:20]) / 3
        for i, (a, b) in enumerate(zip(original, shared)):
            if 17 <= i < 20:
                self.assertAlmostEqual(net(b), target, delta=1e-10)
                self.assertAlmostEqual(a["load"] - a["pv"] - target, b["discharge"], delta=1e-10)
            else:
                self.assertEqual(a, b)
        for rows in (original, shared):
            self.assertTrue(all(s["end"] - s["start"] == 60 and net(s) >= -1e-10 for s in rows))
            energy = math.fsum(s["discharge"] for s in rows[17:20])
            bill = math.fsum(net(s) * p + s["discharge"] * 0.12 for s, p in zip(rows, tariff))
            self.assertAlmostEqual(energy, 73.76961325640795, delta=1e-10)
            self.assertAlmostEqual(bill, 1177.9461068165829, delta=1e-9)

    def test_cutoff_inside_hour(self):
        case = example("original")
        hour = [s for s in case["timeline"]["segments"] if 1020 <= s["start"] < 1080]
        self.assertEqual(len(hour), 2)
        first, tail = (solve(case["grid"], s)["nodes"][0] for s in hour)
        self.assertFalse(first["low"])
        self.assertTrue(tail["low"])
        self.assertAlmostEqual(run_day(case)["totals"]["lowMinutes"], 120 + 1080 - hour[1]["start"])

    def test_known_voltage_boundary_and_reverse_flow(self):
        case = example("studio")
        for kw, low in ((126.316, False), (126.317, True)):
            row = dict(load=kw, pv=0, charge=0, discharge=0)
            n = solve(case["grid"], row)["nodes"][0]
            self.assertEqual(round(n["voltageV"], 2), 380.0)
            self.assertIs(n["low"], low)
        bus = case["grid"]["nodes"][0]
        bus.update(rOhm=0.076, xOhm=0, limitA=100000)
        # 380 V * (400 - 380) V / 0.076 ohm = 100 kW, a point on the high-voltage branch.
        row = dict(load=100, pv=0, charge=0, discharge=0)
        n = solve(case["grid"], row)["nodes"][0]
        self.assertAlmostEqual(n["voltageV"], 380)
        self.assertFalse(n["low"])
        self.assertTrue(solve(case["grid"], dict(row, load=100.01))["nodes"][0]["low"])
        export = solve(case["grid"], dict(row, load=0, pv=160))
        self.assertTrue(export["nodes"][0]["high"])
        self.assertLess(export["sourceKW"], 0)
        self.assertGreater(export["lossKW"], 0)

    def test_grid_battery_and_ideal_link(self):
        case = example("campus")
        grid, row = case["grid"], case["timeline"]["segments"][17]
        grid["batteryNode"] = "grid"
        grid["nodes"][0].update(rOhm=0, xOhm=0)
        grid["nodes"].reverse()
        active = solve(grid, row)
        idle = solve(grid, dict(row, discharge=0))
        self.assertEqual(active["nodes"], idle["nodes"])
        self.assertAlmostEqual(active["nodes"][-1]["voltageV"], 400)
        self.assertAlmostEqual(idle["sourceKW"] - active["sourceKW"], row["discharge"])

    def test_bad_inputs_and_nonconvergence(self):
        for key, bad in (("parent", "B1"), ("parent", "missing"), ("rOhm", -1),
                         ("loadShare", 0.9), ("id", "B1\u202e"), ("pf", 0)):
            case = example("studio")
            case["grid"]["nodes"][0][key] = bad
            with self.assertRaises(ValueError):
                run_day(case)
        for key, bad in (("end", 61), ("start", 0.1), ("discharge", 2),
                         ("pv", float("nan")), ("load", True), ("load", 1000)):
            case = example("studio")
            case["timeline"]["segments"][0][key] = bad
            with self.assertRaises(ValueError):
                run_day(case)


if __name__ == "__main__":
    unittest.main()
