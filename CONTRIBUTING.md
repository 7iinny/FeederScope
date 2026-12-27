# Contributing to FeederScope

Issues, small reproducible experiments and targeted fixes are welcome. Please use synthetic data. An issue about a numerical result should include the source voltage, per-phase impedance, load power factor, storage location, the interval and an expected result with units. Check exported files for private names, IDs and rates before attaching them.

## Set up a local checkout

Use Node.js 24, pnpm 11 and a current browser. Python 3.13 was used for classroom checks. The web app runs entirely in the browser and the core tests use Node's built-in TypeScript support.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm test
```

The default development server binds to loopback. The development URL only hosts FeederScope. Use the four-project tests below to exercise the message channels.

## Verify a build

On Windows the browser tests use the installed Edge by default. On other platforms install Chromium with `pnpm exec playwright install chromium`. The optional `BROWSER_CHANNEL` environment variable picks another installed Chromium channel.

```sh
pnpm verify
python -X utf8 -B verification/test_newton.py -v
python -X utf8 -B verification/test_trials.py -v
pnpm study
```

- `pnpm build` runs TypeScript and Vite, creates the static site in `dist/`, and embeds the JS, CSS, font, icon and notices in `release/FeederScope.html`.
- `pnpm verify` builds, runs Node tests, and opens the offline file in fresh browser contexts for interactions and layout checks. The layout suite covers eight viewport widths in two languages and two themes. Use `node tests/browser.mjs URL` and `node tests/layout.mjs URL` to check a hosted build.
- `pnpm study` needs a current build, Python and Node. It generates CSVs, assembles the classroom ZIP, extracts it, runs its independent tests and writes the two checksums. Run this after the final build.
- `pnpm screenshots` updates the README previews from that same local HTML. Use `pnpm format` for TypeScript, JavaScript, CSS and the entry HTML.
- [Validation](docs/validation.md) covers the optional pandapower comparison. The normal tests use the committed reference. Recompute the reference only after independently explaining any difference.

## Data handoffs

For cross-site tests, check out [EnergyStorageLab](https://github.com/7iinny/EnergyStorageLab), [WattShift](https://github.com/7iinny/WattShift), [PackReplay](https://github.com/7iinny/PackReplay) and FeederScope as siblings under their repository names. Install the locked dependencies and build each application. Run these commands inside FeederScope.

```sh
pnpm test:interop
node tests/interop-live.mjs --offline
node tests/interop-live.mjs https://7iinny.github.io
```

The first command serves the four local builds from memory through intercepted requests. The second moves files between portable HTML builds with networking disabled. The last opens the live sites in an isolated browser and uses synthetic inputs. [Interoperability](docs/interop.md) describes the older-version test and the v2 cap format.

The five committed JSON examples can be regenerated with `node scripts/fixtures.mjs` in this sibling layout. This command rewrites the examples. Run it in a clean working tree and inspect the diff, including the dispatch context, cutoff times and meter boundaries. Ordinary development requires only the FeederScope checkout.

## Code map and invariants

| Area | Responsibility |
| --- | --- |
| [flow.ts](src/core/flow.ts) | Validate a radial tree and solve balanced three-phase AC power flow. Complex voltages are line-to-line equivalents, power is three-phase and impedance is per phase. |
| [study.ts](src/core/study.ts) | Validate time coverage, integrate by duration, compare storage sites, derive a single-line receiving limit. |
| [compare.ts](src/core/compare.ts) | Resolve an hourly cell to a real segment and compare new flags at matched instants. |
| [bridge](src/bridge) | Validate external records and exchange them with the other sites. Keep scheduling and battery-group simulation upstream. |
| [examples](examples) and [verification](verification) | Independent calculations, study material and reference results. |

Preserve sub-hour cutoffs. Compute flags before display rounding. Distinguish missing results from zero. Include the affected input in regression tests, update public examples or course notes as needed, and check both Chinese and English labels in light and dark themes. Keep local caches, generated release artifacts and credentials outside the source tree.
