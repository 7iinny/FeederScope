"""Run pandapower AC power flow and compare all four FeederScope example days."""

import argparse
import json
import math
import sys
from pathlib import Path

import pandapower as pp


HERE = Path(__file__).resolve().parent
EXAMPLES = HERE.parent / "examples"
sys.path.insert(0, str(EXAMPLES))
from check_flow import read_case, run_day  # noqa: E402


class PandapowerCase:
    """Model each positive series impedance as a 1 km line without shunt admittance."""

    def __init__(self, grid):
        self.net = net = pp.create_empty_network(sn_mva=1.0, f_hz=50)
        self.bus = {name: pp.create_bus(net, vn_kv=grid["voltageV"] / 1000, name=name)
                    for name in ["grid"] + [b["id"] for b in grid["nodes"]]}
        pp.create_ext_grid(net, self.bus["grid"], vm_pu=1, va_degree=0)
        self.line, self.loads, self.pv = {}, {}, {}
        for b in grid["nodes"]:
            name = b["id"]
            if b["rOhm"] == b["xOhm"] == 0:
                raise ValueError("the external solver requires nonzero line impedances")
            self.line[name] = pp.create_line_from_parameters(
                net, self.bus[b["parent"]], self.bus[name], length_km=1.0,
                r_ohm_per_km=b["rOhm"], x_ohm_per_km=b["xOhm"],
                c_nf_per_km=0, g_us_per_km=0, max_i_ka=b["limitA"] / 1000)
            self.loads[name] = pp.create_load(net, self.bus[name], p_mw=0, q_mvar=0)
            self.pv[name] = pp.create_sgen(net, self.bus[name], p_mw=0, q_mvar=0)
        at = self.bus[grid["batteryNode"]]
        self.charge = pp.create_load(net, at, p_mw=0)
        self.discharge = pp.create_sgen(net, at, p_mw=0)

    def __call__(self, grid, row):
        net = self.net
        total_load = sum(b["loadShare"] for b in grid["nodes"])
        total_pv = sum(b["pvShare"] for b in grid["nodes"])
        for b in grid["nodes"]:
            name = b["id"]
            mw = row["load"] * b["loadShare"] / total_load / 1000
            net.load.at[self.loads[name], "p_mw"] = mw
            net.load.at[self.loads[name], "q_mvar"] = mw * math.sqrt(1 / b["pf"]**2 - 1)
            net.sgen.at[self.pv[name], "p_mw"] = row["pv"] * b["pvShare"] / total_pv / 1000
        net.load.at[self.charge, "p_mw"] = row["charge"] / 1000
        net.sgen.at[self.discharge, "p_mw"] = row["discharge"] / 1000
        pp.runpp(net, algorithm="nr", init="flat", calculate_voltage_angles=True,
                 voltage_depend_loads=False, numba=False, lightsim2grid=False,
                 tolerance_mva=1e-12, max_iteration=30)
        if not net.converged:
            raise ValueError("pandapower did not converge")
        nodes = []
        for b in grid["nodes"]:
            name = b["id"]
            bus = net.res_bus.loc[self.bus[name]]
            line = net.res_line.loc[self.line[name]]
            # pandapower counts power entering the line at either end.
            nodes.append(dict(
                id=name, voltageV=bus.vm_pu * grid["voltageV"], angleDeg=bus.va_degree,
                currentA=line.i_ka * 1000, loadingPct=line.loading_percent,
                sendKW=line.p_from_mw * 1000, sendKvar=line.q_from_mvar * 1000,
                receiveKW=-line.p_to_mw * 1000, receiveKvar=-line.q_to_mvar * 1000,
                lossKW=line.pl_mw * 1000, low=bool(bus.vm_pu * 100 < grid["floorPct"] - 1e-9),
                high=bool(bus.vm_pu * 100 > grid["ceilPct"] + 1e-9),
                overloaded=bool(line.loading_percent > 100 + 1e-9),
            ))
        source = net.res_ext_grid.iloc[0]
        return dict(nodes=nodes, sourceKW=source.p_mw * 1000, sourceKvar=source.q_mvar * 1000,
                    lossKW=net.res_line.pl_mw.sum() * 1000)


def compare(actual, expected, errors, path="", field=""):
    """Require every external field. Allow the local solver to add diagnostics."""
    if isinstance(expected, dict):
        for key, value in expected.items():
            compare(actual[key], value, errors, f"{path}.{key}", key)
    elif isinstance(expected, list):
        if len(actual) != len(expected):
            raise ValueError(f"{path}: length mismatch")
        for i, (a, b) in enumerate(zip(actual, expected)):
            compare(a, b, errors, f"{path}[{i}]")
    elif isinstance(expected, (str, bool)):
        if actual != expected:
            raise ValueError(f"{path}: {actual!r} != {expected!r}")
    else:
        diff = abs(actual - expected)
        if not diff <= 1e-7:
            raise ValueError(f"{path}: {actual} vs {expected}")
        errors[field] = max(diff, errors.get(field, 0))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="replace reference.json after checks")
    args = parser.parse_args()
    target = HERE / "reference.json"
    reference = dict(solver="pandapower", version=pp.__version__, algorithm="nr", cases={})
    print(f"pandapower {pp.__version__} | balanced AC, Newton-Raphson")
    errors = {}
    for name in ("original", "studio", "shared", "campus"):
        case = read_case(EXAMPLES / f"{name}.json")
        local = run_day(case)
        external = run_day(case, PandapowerCase(case["grid"]))
        compare(local, external, errors, name)
        reference["cases"][name] = external
        t = external["totals"]
        print(f"{name:8s} {len(local['rows'])} segments | {t['minV']:.6f} V min | "
              f"{t['lossKWh']:.6f} kWh loss | {t['lowMinutes']:.6f} min low")
    print("Max absolute difference vs rectangular Newton")
    for key in ("voltageV", "angleDeg", "currentA", "sourceKW", "sourceKvar", "lossKWh"):
        print(f"  {key:12s} {errors[key]:.3g}")
    if args.write:
        target.write_bytes((json.dumps(reference, indent=2, allow_nan=False) + "\n").encode("utf-8"))
        print("Wrote verification/reference.json")
    else:
        compare(json.loads(target.read_text(encoding="utf-8")), reference, {})
        print("PASS verification/reference.json")


if __name__ == "__main__":
    main()
