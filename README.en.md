# FeederScope

**[Open the lab](https://7iinny.github.io/FeederScope/?lang=en) · [Offline HTML](https://github.com/7iinny/FeederScope/releases/latest/download/FeederScope.html) · [Study kit](https://github.com/7iinny/FeederScope/releases/latest/download/FeederScope-study.zip) · [简体中文](README.md)**

**Can a site overload a cable while its net demand is zero?** In the [11:00 campus example](https://7iinny.github.io/FeederScope/?lang=en&case=campus&at=11:00), 167 kW of solar and 25 kW of battery discharge cover 192 kW of demand. Select B2, open **Details** and check **Sending end**. The negative sign on −109.655 kW indicates upstream flow. Close the dialog and select B3. Its cable carries 179.49 A against a 166 A limit. The source supplies 7.83 kW of line losses.

[![FeederScope showing branch directions, bus voltages and loading at the compute hall](docs/images/campus-en.png)](https://7iinny.github.io/FeederScope/?lang=en&theme=dark)

FeederScope is an interactive, bilingual lab for steady-state studies of storage on radial distribution networks. The solver runs in the browser. Download a single HTML file to use it without a network connection or account.

## Five things to try

| Question | Experiment |
| --- | --- |
| When did a line exceed its limit? | Inspect [the hourly heatmap](https://7iinny.github.io/FeederScope/?lang=en#ledger). Arrow keys move through buses and hours. Open the exact sub-hour interval behind a cell. |
| Can two equal-cost schedules produce different voltage drops? | Compare [replanning and a manual three-hour split](https://7iinny.github.io/FeederScope/?lang=en&lab=split#experiments) at 18:00, then locate the daily minimum. |
| Where should the battery connect? | Hold dispatch fixed in [Siting](https://7iinny.github.io/FeederScope/?lang=en&lab=site#experiments). Use the [network editor](https://7iinny.github.io/FeederScope/?lang=en#network) to change the topology, impedances, load shares, PV shares and connection point. |
| What changes when solar output drops? | [Reduce PV by 55%](https://7iinny.github.io/FeederScope/?lang=en&lab=shock#experiments). Compare new branch violations at 11:00 with the full-day totals. |
| Did the solver converge? | Change the [impedance scale at 15:00](https://7iinny.github.io/FeederScope/?lang=en&at=15:00&lab=solver#experiments) from 100% to 500% and export the sweep history. |

<details>
<summary>See the stress test and branch-by-branch comparison</summary>

![Baseline and stressed voltages, solar settings and changes on each branch](docs/images/stress.png)

</details>

## An equal-cost comparison

Use a 400 V source, one line with 0.06 + j0.02 Ω per phase, and 108 kWh of storage at its receiving end. Discharging 73.769613 kWh between 17:00 and 20:00 costs the same under the example tariff in both schedules. Both schedules cost 1,177.95 CNY per day, including 1,165.34 CNY for electricity and 12.61 CNY for battery wear, before adding feeder losses.

| Schedule | Peak at receiving end | Daily minimum | Time below 380 V | Daily line loss |
| --- | ---: | ---: | ---: | ---: |
| [Replanned](https://7iinny.github.io/FeederScope/?lang=en&case=studio) | 150 kW | 375.9832 V | 120 min | 62.5016 kWh |
| [Manual three-hour split](https://7iinny.github.io/FeederScope/?lang=en&case=shared) | 120 kW | 381.0555 V | 0 min | 60.2913 kWh |

Current changes with the discharge timing. Line loss scales as **3I²R**. Charging the additional losses at the hourly energy price lowers the second case's source-side cost by about 2.83 CNY relative to the first. Its daily minimum moves to 21:00.

## Work with the other three projects

1. [EnergyStorageLab 1.4](https://github.com/7iinny/EnergyStorageLab) supplies demand and solar data or a microgrid ledger.
2. [WattShift 1.2](https://github.com/7iinny/WattShift) jointly schedules jobs and storage. Its full result carries the objective, rates and constraints.
3. [PackReplay 1.1](https://github.com/7iinny/PackReplay) checks the battery groups and returns delivered AC power. FeederScope splits interrupted hours at their actual cutoffs.
4. FeederScope checks voltages, currents and losses on each branch. Eligible single-line cases can send a receiving-end import cap back to WattShift.

Open the [single-line example](https://7iinny.github.io/FeederScope/?lang=en&case=studio) and choose **Return to WattShift**. Confirm the 126.316 kW cap, replan, check the groups in PackReplay and send the actual power back to FeederScope. Set **Network for this check** to **Example single line** in the preview and choose **Confirm load**. In this example the new plan delivers all commands, stays within the line limits and reaches a minimum of 380.00012 V. This feedback experiment is independent of the manual split above.

A single cap requires one line, unity load power factor and all demand, PV and storage at its receiving end. A multi-branch feeder needs a separate check of every branch. Limit-bearing v2 files require WattShift 1.2+ and PackReplay 1.1+. Direct transfers use the four same-origin Pages sites. Offline builds exchange files. Inspect downloads before sharing because files can retain job labels, IDs, demand and rates.

## Reproduce the results

Extract the [study kit](https://github.com/7iinny/FeederScope/releases/latest/download/FeederScope-study.zip) and open `START-HERE.html`. The kit includes four synthetic cases, branch CSVs, a [notebook](examples/FeederScope.ipynb) and independent checks. The [bilingual handout](docs/study-pack.md) gives a ten-minute starting exercise.

```sh
node scripts/flow.mjs --demo studio --limit
node scripts/flow.mjs --demo campus --compare-sites
python examples/check_flow.py examples/shared.json
python verification/test_newton.py -v
```

The browser uses a backward/forward sweep. A separate Python standard-library solver uses Newton's method in rectangular coordinates. Across 98 intervals and 170 branch records the largest line-voltage difference between the TypeScript implementation and the saved [pandapower](https://pandapower.readthedocs.io/en/latest/powerflow/ac.html) reference is 6.68 × 10⁻¹¹ V. This measures agreement under the same model assumptions.

The independent [lessons](https://7iinny.github.io/FeederScope/?lang=en#guide) draw on [Zhejiang University's 2026 Energy Storage Science and Engineering curriculum](https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm). They connect introductory Python, calculus and linear algebra to numerical methods, circuit analysis and steady-state power systems.

## Development

Use Node.js 24 and pnpm 11. Run `pnpm install --frozen-lockfile` and `pnpm dev` from the repository root. The UI uses React, TypeScript, SVG, [D3 step curves](https://d3js.org/d3-shape/curve), [Lucide](https://github.com/lucide-icons/lucide) and [Radix Colors](https://www.radix-ui.com/colors).

[Contributing and tests](CONTRIBUTING.md) · [Validation](docs/validation.md) · [Power flow](docs/flow.md) · [Interoperability](docs/interop.md) · [Releases and checksums](https://github.com/7iinny/FeederScope/releases/latest) · [MIT license](LICENSE) · [Sample notices](docs/sample-license.txt)

**Scope** — Balanced three-phase radial network, a fixed source, constant-power loads, per-phase series impedance and user-defined thresholds. Failed intervals have unknown status. The model omits unbalance, protection, fault transients, tap control and inverter dynamics. It is educational software and cannot establish equipment safety, protection settings or interconnection approval.
