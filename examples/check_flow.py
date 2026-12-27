"""Recompute a FeederScope v1 day by rectangular Newton, Python standard library only."""

import argparse
import cmath
import json
import math
import re
import sys
from pathlib import Path


ROOT3 = math.sqrt(3)
KVA = 3 / 1000  # phase VA -> three-phase kVA
POWER_KEYS = ("load", "pv", "charge", "discharge")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def bounded(x, lo, hi):
    return type(x) in (int, float) and lo <= x <= hi


def valid_name(name, max_length):
    return (isinstance(name, str) and name.strip()
            and len(name.encode("utf-16-le")) <= 2 * max_length
            and not re.search(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", name))


def read_case(path):
    raw = sys.stdin.buffer.read() if str(path) == "-" else Path(path).read_bytes()
    case = json.loads(raw.decode("utf-8-sig"))
    require(case["kind"] == "FeederScope" and type(case["version"]) is int
            and case["version"] == 1, "expected FeederScope v1 JSON")
    t = case["timeline"]
    require(t["source"] in ("demo", "lab", "wattshift", "packreplay")
            and valid_name(t["label"], 100), "invalid source or timeline label")
    require(bounded(t.get("capacityKWh", 0), 0, 1e8), "invalid capacityKWh")
    return case


def paths_and_impedances(grid):
    """Derive each root path from parent IDs. A zero-impedance link needs no special case."""
    buses = grid["nodes"]
    require(isinstance(buses, list) and 1 <= len(buses) <= 32, "expected 1-32 buses")
    require(bounded(grid["voltageV"], 100, 35000) and bounded(grid["floorPct"], 80, 100)
            and bounded(grid["ceilPct"], 100, 120), "invalid source or voltage thresholds")
    by_id = {"grid": None}
    impedance = {}
    for bus in buses:
        name = bus["id"]
        require(valid_name(name, 64) and name == name.strip()
                and name not in by_id, "invalid or duplicate bus ID")
        require(bounded(bus["pf"], 0.7, 1) and bounded(bus["limitA"], 0.1, 1e5)
                and all(bounded(bus[k], 0, 100) for k in ("rOhm", "xOhm")), f"invalid {name}")
        by_id[name] = bus["parent"]
        impedance[name] = complex(bus["rOhm"], bus["xOhm"])
    require(grid["batteryNode"] in by_id, "unknown battery bus")
    for key in ("loadShare", "pvShare"):
        shares = [b[key] for b in buses]
        require(all(bounded(x, 0, 1) for x in shares) and abs(sum(shares) - 1) <= 1e-8,
                f"invalid {key} distribution")
    paths = []
    for bus in buses:
        name = bus["id"]
        path = []
        while name != "grid":
            require(name in by_id and name not in path, "missing parent or cycle")
            path.append(name)
            name = by_id[name]
        paths.append(path)
    # A current drawn at j contributes a drop at i along their common supply path.
    z = [[sum(impedance[k] for k in a if k in b) for b in paths] for a in paths]
    return paths, z


def demands(grid, row):
    """Net three-phase PQ in kVA. Only the gross load draws reactive power."""
    require(all(bounded(row[k], 0, 1e7) for k in POWER_KEYS)
            and min(row["charge"], row["discharge"]) == 0, "invalid AC powers")
    demand = {}
    battery = row["charge"] - row["discharge"]
    buses = grid["nodes"]
    load_sum = sum(b["loadShare"] for b in buses)
    pv_sum = sum(b["pvShare"] for b in buses)
    for b in buses:
        p = row["load"] * b["loadShare"] / load_sum
        q = p * math.tan(math.acos(b["pf"]))
        demand[b["id"]] = complex(p - row["pv"] * b["pvShare"] / pv_sum, q)
    demand["grid"] = 0j
    demand[grid["batteryNode"]] += battery
    return demand


def linear_solve(a, rhs):
    """Gaussian elimination with partial pivoting for the real Newton correction."""
    n = len(rhs)
    m = [row + [b] for row, b in zip(a, rhs)]
    for k in range(n):
        pivot = max(range(k, n), key=lambda i: abs(m[i][k]))
        m[k], m[pivot] = m[pivot], m[k]
        require(abs(m[k][k]) > 1e-13, "singular Newton Jacobian")
        for i in range(k + 1, n):
            ratio = m[i][k] / m[k][k]
            for j in range(k + 1, n + 1):
                m[i][j] -= ratio * m[k][j]
    x = [0.0] * n
    for i in reversed(range(n)):
        x[i] = (m[i][n] - sum(m[i][j] * x[j] for j in range(i + 1, n))) / m[i][i]
    return x


def newton(v0, z, s):
    """Solve F_i = V_i conj(I_i) - S_i per phase with bus draw currents as unknowns."""
    def evaluate(currents):
        volts = [v0 - sum(r * i for r, i in zip(row, currents)) for row in z]
        f = [v * i.conjugate() - w / KVA for v, i, w in zip(volts, currents, s)]
        return volts, f, KVA * max(map(abs, f))

    currents = [0j] * len(s)
    history = []
    for _ in range(40):
        volts, f, error = evaluate(currents)
        history.append(error)
        if error <= 1e-11 + 1e-14 * max(map(abs, s)):
            return volts, currents, history
        jac = []
        for i, row in enumerate(z):
            deriv = []
            for j, zij in enumerate(row):
                v = volts[i] if i == j else 0
                drop = zij * currents[i].conjugate()
                deriv.extend((v - drop, -1j * (v + drop)))
            jac.extend(([c.real for c in deriv], [c.imag for c in deriv]))
        delta = linear_solve(jac, [x for r in f for x in (-r.real, -r.imag)])
        step = [complex(x, y) for x, y in zip(delta[::2], delta[1::2])]
        for h in range(14):
            trial = [i + d / 2**h for i, d in zip(currents, step)]
            if evaluate(trial)[2] < error:
                currents = trial
                break
        else:
            raise ValueError("Newton step did not reduce the PQ mismatch")
    raise ValueError("Newton iteration limit reached")


def solve(grid, row):
    paths, z = paths_and_impedances(grid)
    pq = demands(grid, row)
    v0 = grid["voltageV"] / ROOT3
    buses = grid["nodes"]
    volts, draws, history = newton(v0, z, [pq[b["id"]] for b in buses])
    v = {b["id"]: u for b, u in zip(buses, volts)}
    v["grid"] = complex(v0)
    source = pq["grid"] + KVA * v0 * sum(draws).conjugate()
    losses = 0j
    branches = []
    for b in buses:
        name = b["id"]
        current = sum(i for i, path in zip(draws, paths) if name in path)
        send = KVA * v[b["parent"]] * current.conjugate()
        receive = KVA * v[name] * current.conjugate()
        loss = KVA * abs(current)**2 * complex(b["rOhm"], b["xOhm"])
        losses += loss
        voltage = ROOT3 * abs(v[name])
        pct = voltage * 100 / grid["voltageV"]
        loading = abs(current) * 100 / b["limitA"]
        branches.append(dict(
            id=name, voltageV=voltage, angleDeg=math.degrees(cmath.phase(v[name])),
            currentA=abs(current), loadingPct=loading, lossKW=loss.real,
            sendKW=send.real, sendKvar=send.imag, receiveKW=receive.real, receiveKvar=receive.imag,
            low=pct < grid["floorPct"] - 1e-9, high=pct > grid["ceilPct"] + 1e-9,
            overloaded=loading > 100 + 1e-9,
        ))
    balance = source - sum(pq.values()) - losses
    require(abs(balance) <= 1e-8 + 1e-11 * sum(row[k] for k in POWER_KEYS),
            "source, load and loss do not balance")
    return dict(nodes=branches, sourceKW=source.real, sourceKvar=source.imag,
                lossKW=losses.real, balanceKW=balance.real, balanceKvar=balance.imag,
                residualsKVA=history)


def run_day(case, solver=solve):
    """Use every actual segment and the union of violation times across buses."""
    rows = []
    end = 0
    segments = case["timeline"]["segments"]
    require(isinstance(segments, list) and 24 <= len(segments) <= 288, "expected 24-288 segments")
    for segment in segments:
        start, stop = segment["start"], segment["end"]
        require(bounded(start, 0, 1440) and bounded(stop, 0, 1440)
                and start == end and start < stop and stop <= 60 * (1 + math.floor(start / 60)),
                "expected ordered segments without gaps, overlaps or hour crossings")
        if "availablePv" in segment:
            require(bounded(segment["availablePv"], 0, 1e7)
                    and segment["availablePv"] + 1e-8 >= segment["pv"], "invalid availablePv")
        require(type(segment.get("clipped", False)) is bool, "invalid clipped marker")
        rows.append(dict(start=start, end=stop, **solver(case["grid"], segment)))
        end = stop
    require(end == 1440, "expected a complete day")

    def integral(key):
        return math.fsum(r[key] * (r["end"] - r["start"]) / 60 for r in rows)

    def duration(*keys):
        return math.fsum(r["end"] - r["start"] for r in rows
                         if any(n[k] for n in r["nodes"] for k in keys))

    nodes = [n for r in rows for n in r["nodes"]]
    totals = dict(
        minV=min(n["voltageV"] for n in nodes), maxV=max(n["voltageV"] for n in nodes),
        maxLoadingPct=max(n["loadingPct"] for n in nodes), lossKWh=integral("lossKW"),
        sourceKWh=integral("sourceKW"), lowMinutes=duration("low"), highMinutes=duration("high"),
        ampMinutes=duration("overloaded"), flaggedMinutes=duration("low", "high", "overloaded"),
    )
    return dict(totals=totals, rows=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", default=Path(__file__).with_name("studio.json"),
                        help="FeederScope v1 JSON, or - for standard input")
    parser.add_argument("--json", action="store_true", help="include every branch and Newton history")
    args = parser.parse_args()
    try:
        result = run_day(read_case(args.file))
        if args.json:
            print(json.dumps(result, allow_nan=False))
            return 0
        rows, t = result["rows"], result["totals"]
        error = max(r["residualsKVA"][-1] for r in rows)
        print(f"PASS Newton | {len(rows)} segments | max final PQ mismatch {error:.3g} kVA")
        print(f"{t['minV']:.6f} to {t['maxV']:.6f} V | peak loading {t['maxLoadingPct']:.4f}%")
        print(f"Low {t['lowMinutes']:.6f} min | high {t['highMinutes']:.6f} min | "
              f"overload {t['ampMinutes']:.6f} min | any {t['flaggedMinutes']:.6f} min")
        print(f"Net source {t['sourceKWh']:.6f} kWh | line loss {t['lossKWh']:.6f} kWh")
        return 0
    except (ArithmeticError, LookupError, OSError, TypeError, ValueError) as exc:
        print(f"FAIL {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
