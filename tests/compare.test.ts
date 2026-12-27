import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { additionalIssues, firstAdditional, gridHours } from '../src/core/compare.ts'
import { at, readExperiment, runDay, stress } from '../src/core/study.ts'
import type { Grid, Segment, Timeline } from '../src/types.ts'

const grid: Grid = {
  voltageV: 400,
  floorPct: 95,
  ceilPct: 105,
  batteryNode: 'A',
  nodes: [
    {
      id: 'A',
      parent: 'grid',
      rOhm: 0.1,
      xOhm: 0,
      limitA: 100,
      loadShare: 1,
      pvShare: 1,
      pf: 1,
    },
  ],
}

function example(name: string) {
  return readExperiment(
    JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8')),
  )
}

function segment(start: number, end: number, kw: number): Segment {
  return { start, end, load: Math.max(kw, 0), pv: Math.max(-kw, 0), charge: 0, discharge: 0 }
}

// [end minute in the first hour, signed net kW]. Later hours have zero demand.
function plan(...parts: [number, number][]): Timeline {
  const first = parts.map(([end, kw], i) => segment(i ? parts[i - 1][0] : 0, end, kw))
  const rest = Array.from({ length: 23 }, (_, i) => segment((i + 1) * 60, (i + 2) * 60, 0))
  return { label: 'Comparison', source: 'demo', segments: [...first, ...rest] }
}

function near(actual: number | undefined, target: number) {
  assert.ok(actual !== undefined && Math.abs(actual - target) < 1e-8, `${actual} vs ${target}`)
}

test('hourly extremes retain exact event rows and sum only the relevant subintervals', () => {
  const day = runDay(grid, plan([3.125, 95], [21.5, 110], [42.75, -200], [58.5, 0], [60, 110]))
  const low = gridHours(day, grid, 'minV')[0][0]
  const high = gridHours(day, grid, 'maxV')[0][0]
  const peak = gridHours(day, grid, 'peak')[0][0]

  // For a purely resistive line at unity PF, P = U(E - U) / R.
  const voltage = (kw: number) => (400 + Math.sqrt(400 ** 2 - 4 * 0.1 * 1000 * kw)) / 2
  near(low.value, voltage(110))
  near(high.value, voltage(-200))
  near(peak.value, (200000 / (Math.sqrt(3) * voltage(-200)) / 100) * 100)
  assert.equal(low.row, day.rows[1]) // The first of two identical minima.
  assert.equal(high.row, day.rows[2])
  assert.equal(peak.row, day.rows[2])
  assert.equal(peak.flow, day.rows[2].flow!.nodes[0])
  assert.ok(low.flag && high.flag && peak.flag)
  near(low.duration, 23)
  near(high.duration, 21.25)
  near(peak.duration, 44.25)
  near(day.flaggedMinutes, 44.25)
  const quiet = gridHours(day, grid, 'peak')[0][1]
  assert.equal(quiet.row.segment.start, 60)
  assert.deepEqual([quiet.value, quiet.flag, quiet.duration], [0, false, 0])
})

test('original replay locates the short 17:00 cutoff and distinguishes voltage from overload', () => {
  const input = example('original')
  const day = runDay(input.grid, input.timeline)
  const low = gridHours(day, input.grid, 'minV')[0][17]
  const high = gridHours(day, input.grid, 'maxV')[0][17]
  const peak = gridHours(day, input.grid, 'peak')[0][17]
  near(low.row.segment.start, 1075.3272099423)
  assert.equal(low.row.segment.clipped, true)
  near(low.value, 378.5383018427)
  near(low.duration, 4.6727900577)
  assert.ok(low.flag)
  assert.equal(high.row.segment.start, 1020)
  near(high.value, 391.5623585716)
  assert.equal(peak.row, low.row)
  near(peak.value, 82.361320861)
  for (const cell of [high, peak]) assert.deepEqual([cell.flag, cell.duration], [false, 0])
})

test('exact limits are inclusive and the last subsecond belongs to hour 23', () => {
  const exact = { ...grid, nodes: [{ ...grid.nodes[0], limitA: 200 / Math.sqrt(3) }] }
  const timeline = plan([15, 76], [60, -84])
  timeline.segments.splice(-1, 1, segment(1380, 1439.99, 0), segment(1439.99, 1440, 100))
  const day = runDay(exact, timeline)
  for (const metric of ['minV', 'maxV', 'peak'] as const) {
    const line = gridHours(day, exact, metric)[0]
    near(line[0].value, { minV: 380, maxV: 420, peak: 100 }[metric])
    assert.equal(line[0].flag, false)
    assert.equal(line[0].duration, 0)
    if (metric !== 'maxV') {
      assert.equal(line[23].flag, true)
      assert.equal(line[23].row.segment.start, 1439.99)
      near(line[23].duration, 0.01)
    }
  }
})

test('one unresolved portion overrides known violations for the entire hour, across metrics', () => {
  const day = runDay(grid, plan([10, 110], [10.01, 410], [20, -200], [60, 1600]))
  assert.equal(day.rows[0].flow?.nodes[0].low, true)
  assert.equal(day.rows[2].flow?.nodes[0].high, true)
  assert.equal(day.rows[1].flow, null)
  assert.equal(day.rows[3].flow, null)
  for (const metric of ['minV', 'maxV', 'peak'] as const) {
    const [unknown, next] = gridHours(day, grid, metric)[0]
    assert.equal(unknown.row, day.rows[1])
    assert.equal(unknown.flow, undefined)
    assert.equal(unknown.value, undefined)
    assert.ok(next.flow && !next.flag)
  }
  // The interval ledger still knows the solved portion of the hour.
  near(day.flaggedMinutes, 19.99)
  near(day.failedMinutes, 40.01)
  assert.throws(
    () => gridHours({ ...day, rows: day.rows.slice(0, -1) }, grid, 'peak'),
    /Missing hour/,
  )
})

test('32 bus rows by 24 hours handle 288 intervals and reordered bus IDs', () => {
  const full: Grid = {
    ...grid,
    batteryNode: 'grid',
    nodes: Array.from({ length: 32 }, (_, i) => ({
      ...grid.nodes[0],
      id: `branch-${i}`,
      rOhm: 0,
      limitA: i + 1,
      loadShare: 1 / 32,
      pvShare: 1 / 32,
    })),
  }
  const timeline: Timeline = {
    label: 'Five-minute data',
    source: 'demo',
    segments: Array.from({ length: 288 }, (_, i) =>
      segment(i * 5, i * 5 + 5, 32 * (Math.floor(i / 12) + (i % 12) + 1)),
    ),
  }
  const day = runDay(full, timeline)
  const view = { ...full, nodes: full.nodes.toReversed() }
  const peaks = gridHours(day, view, 'peak')
  const volts = gridHours(day, view, 'minV')
  assert.equal(peaks.length, 32)
  peaks.forEach((line, i) => {
    const bus = view.nodes[i]
    assert.equal(line.length, 24)
    line.forEach((cell, hour) => {
      const ratio = (kw: number) => ((1000 * kw) / (400 * Math.sqrt(3)) / bus.limitA) * 100
      const violations = Array.from({ length: 12 }, (_, j) => ratio(hour + j + 1) > 100)
      assert.equal(cell.flow?.id, bus.id)
      near(cell.value, ratio(hour + 12))
      near(cell.duration, 5 * violations.filter(Boolean).length)
      assert.equal(cell.flag, violations.some(Boolean))
      assert.equal(cell.row.segment.start, hour * 60 + 55)
      assert.equal(volts[i][hour].row.segment.start, hour * 60)
      assert.equal(volts[i][hour].value, 400)
    })
  })
})

test('a campus cloud adds two low-voltage flags without increasing the daily union', () => {
  const { grid: site, timeline } = example('campus')
  const base = runDay(site, timeline)
  const trial = runDay(
    site,
    stress(timeline, { kind: 'cloud', hour: 11, duration: 2, percent: 55 }),
  )
  assert.equal(base.flaggedMinutes, 660)
  assert.equal(trial.flaggedMinutes, 660)
  const expected = ['B3', 'B4'].map((id) => ({ id, low: true, high: false, overloaded: false }))
  assert.deepEqual(firstAdditional(base, trial), {
    minute: 660,
    issues: expected,
    incomplete: false,
  })
  const before = at(base, 660)
  const after = at(trial, 660)
  assert.ok(before.flow!.nodes.find((n) => n.id === 'B3')!.overloaded)
  assert.ok(after.flow!.nodes.find((n) => n.id === 'B3')!.overloaded)
  assert.deepEqual(additionalIssues(before, after), expected)
  assert.deepEqual(additionalIssues(after, before), [])
  const shuffled = { ...after, flow: { ...after.flow!, nodes: after.flow!.nodes.toReversed() } }
  assert.deepEqual(additionalIssues(before, shuffled), expected.toReversed())
})

test('an additional violation may start at the exact sub-hour cutoff inside an existing violation', () => {
  const { grid: line, timeline } = example('original')
  const base = runDay(line, timeline)
  const trial = runDay(line, stress(timeline, { kind: 'load', hour: 17, duration: 1, percent: 30 }))
  const cutoff = timeline.segments.find((s) => s.start > 1020 && s.start < 1080)!.start
  assert.equal(at(base, cutoff).flow?.nodes[0].low, true)
  assert.deepEqual(firstAdditional(base, trial), {
    minute: cutoff,
    issues: [{ id: 'B1', low: false, high: false, overloaded: true }],
    incomplete: false,
  })
})

test('a three-hour battery outage distinguishes the first new event from the worst one', () => {
  const { grid: line, timeline } = example('shared')
  const baseline = runDay(line, timeline)
  const outage = runDay(
    line,
    stress(timeline, { kind: 'battery', hour: 17, duration: 3, percent: 100 }),
  )
  assert.equal(baseline.flaggedMinutes, 0)
  assert.equal(outage.lowMinutes, 180)
  assert.equal(outage.lowest?.minute, 1080)
  assert.deepEqual(firstAdditional(baseline, outage), {
    minute: 1020,
    issues: [{ id: 'B1', low: true, high: false, overloaded: false }],
    incomplete: false,
  })
  assert.deepEqual(
    gridHours(outage, line, 'minV')[0]
      .slice(16, 21)
      .map((cell) => cell.duration),
    [0, 60, 60, 60, 0],
  )
})

test('unchanged or improved cases do not repeat existing flags, while a new flag type counts', () => {
  const base = runDay(grid, plan([60, 110]))
  const none = { minute: null, issues: [], incomplete: false }
  assert.deepEqual(firstAdditional(base, base), none)
  assert.deepEqual(firstAdditional(base, runDay(grid, plan([60, 0]))), none)
  const reverse = runDay(grid, plan([60, -200]))
  assert.deepEqual(firstAdditional(base, reverse), {
    minute: 0,
    issues: [{ id: 'A', low: false, high: true, overloaded: false }],
    incomplete: false,
  })
})

test('a gap in solvability before the first verified new issue changes the time claim', () => {
  const base = runDay(grid, plan([12.5, 0], [60, 0]))
  const invalid = runDay(grid, plan([12.5, 1600], [60, 0]))
  const changed = runDay(grid, plan([12.5, 1600], [60, 100]))
  assert.equal(additionalIssues(base.rows[0], invalid.rows[0]), null)
  assert.equal(additionalIssues(invalid.rows[0], base.rows[0]), null)
  assert.deepEqual(firstAdditional(base, invalid), { minute: null, issues: [], incomplete: true })
  assert.deepEqual(firstAdditional(base, changed), {
    minute: 12.5,
    incomplete: true,
    issues: [{ id: 'A', low: true, high: false, overloaded: true }],
  })
  const laterGap = runDay(grid, plan([12.5, 100], [60, 1600]))
  assert.equal(firstAdditional(base, laterGap).minute, 0)
  assert.equal(firstAdditional(base, laterGap).incomplete, false)
})

test('different node sets or unmatched intervals cannot silently produce a clean comparison', () => {
  const baseline = runDay(grid, plan([60, 0]))
  const renamed = { ...grid, batteryNode: 'B', nodes: [{ ...grid.nodes[0], id: 'B' }] }
  const larger = {
    ...grid,
    nodes: [...grid.nodes, { ...renamed.nodes[0], pvShare: 0, loadShare: 0 }],
  }
  for (const item of [larger, renamed]) {
    const different = runDay(item, plan([60, 0]))
    assert.equal(additionalIssues(baseline.rows[0], different.rows[0]), null)
    assert.equal(additionalIssues(different.rows[0], baseline.rows[0]), null)
    assert.equal(firstAdditional(baseline, different).incomplete, true)
  }
  const early = plan([60, 100])
  early.segments.splice(-1, 1, segment(1380, 1400, 0), segment(1400, 1440, 0))
  const differentCount = runDay(grid, early)
  const shifted = structuredClone(early)
  shifted.segments.at(-2)!.end = shifted.segments.at(-1)!.start = 1410
  shifted.segments[0].load = 0
  const sameCount = runDay(grid, shifted)
  assert.equal(additionalIssues(sameCount.rows.at(-1)!, differentCount.rows.at(-1)!), null)
  assert.equal(additionalIssues(sameCount.rows.at(-2)!, differentCount.rows.at(-2)!), null)
  // Detect a mismatch at the end of the day before accepting the new flag at midnight.
  for (const before of [baseline, sameCount]) {
    assert.throws(() => firstAdditional(before, differentCount), /matching intervals/)
  }
})
