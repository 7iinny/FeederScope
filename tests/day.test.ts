import assert from 'node:assert/strict'
import test from 'node:test'
import { solve } from '../src/core/flow.ts'
import {
  at,
  demand,
  experiment,
  flagged,
  importLimit,
  placements,
  readExperiment,
  readTimeline,
  runDay,
  stress,
} from '../src/core/study.ts'
import type { Bus, Frame, Grid, Segment, Timeline } from '../src/types.ts'

const branch: Bus = {
  id: 'A',
  parent: 'grid',
  rOhm: 0.1,
  xOhm: 0,
  limitA: 100,
  loadShare: 1,
  pvShare: 1,
  pf: 1,
}
const grid: Grid = {
  voltageV: 400,
  floorPct: 95,
  ceilPct: 105,
  batteryNode: 'A',
  nodes: [branch],
}
const empty: Frame = { load: 0, pv: 0, charge: 0, discharge: 0 }
function dayOf(powers: Partial<Frame> = {}): Timeline {
  return {
    label: 'Test',
    source: 'demo',
    segments: Array.from({ length: 24 }, (_, i) => ({
      start: i * 60,
      end: (i + 1) * 60,
      ...empty,
      ...powers,
    })),
  }
}
function firstHour(...segments: (Pick<Segment, 'start' | 'end'> & Partial<Segment>)[]): Timeline {
  const timeline = dayOf()
  timeline.segments.splice(0, 1, ...segments.map((s) => ({ ...empty, ...s })))
  return timeline
}
function near(actual: number | null, expected: number) {
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`)
}

test('integrates fractional segments and uses left-closed, right-open intervals', () => {
  const ideal = { ...grid, nodes: [{ ...branch, rOhm: 0 }] }
  const timeline = firstHour(
    { start: 0, end: 15.5, load: 80, pv: 30, charge: 12 },
    { start: 15.5, end: 60, load: 20, pv: 30, discharge: 6, clipped: true },
  )
  const day = runDay(ideal, timeline)
  near(day.chargeKWh, 3.1)
  near(day.dischargeKWh, 4.45)
  near(day.receivedKWh, 4.15)
  near(day.sourceKWh, 4.15)
  near(day.lossKWh, 0)
  assert.equal(day.firstEvent, null)
  assert.equal(day.rows.length, 25)
  assert.equal(at(day, 15.49999), day.rows[0])
  assert.equal(at(day, 15.5), day.rows[1])
  assert.equal(at(day, 15.5).segment.clipped, true)
  assert.equal(at(day, 60), day.rows[2])
  assert.equal(at(day, 1439.99), day.rows.at(-1))
  near(demand(at(day, 15.5).segment), -16)
})

test('counts simultaneous undervoltage, overvoltage and overload once in the daily union', () => {
  const two = {
    ...grid,
    nodes: [
      { ...branch, pvShare: 0 },
      { ...branch, id: 'B', loadShare: 0 },
    ],
  }
  const timeline = firstHour(
    { start: 0, end: 10.5 },
    { start: 10.5, end: 55, load: 100, pv: 120 },
    { start: 55, end: 60 },
  )
  const day = runDay(two, timeline)
  assert.deepEqual(
    [day.lowMinutes, day.highMinutes, day.ampMinutes, day.flaggedMinutes],
    [44.5, 44.5, 44.5, 44.5],
  )
  assert.equal(day.lowest?.id, 'A')
  assert.equal(day.highest?.id, 'B')
  assert.equal(day.firstEvent, 10.5)
  assert.equal(day.failedMinutes, 0)
  near(day.lossKWh, (day.rows[1].flow!.lossKW * 44.5) / 60)
  near(day.sourceKWh, day.receivedKWh + day.lossKWh!)
  assert.ok(day.maxErrorKW < 1e-8)
})

test('an unresolved segment is unknown and prevents incomplete energy totals', () => {
  const day = runDay(
    grid,
    firstHour(
      { start: 0, end: 7.25, load: 410 },
      { start: 7.25, end: 31.75, load: 100 },
      { start: 31.75, end: 60, load: 10 },
    ),
  )
  assert.equal(day.rows[0].flow, null)
  assert.equal(day.rows[0].failure?.length, 256)
  assert.equal(day.failedMinutes, 7.25)
  assert.equal(day.firstEvent, 0)
  assert.equal(day.flaggedMinutes, 24.5)
  assert.equal(day.lowest?.minute, 7.25)
  assert.equal(day.lossKWh, null)
  assert.equal(day.sourceKWh, null)
  near(day.receivedKWh, (410 * 7.25 + 100 * 24.5 + 10 * 28.25) / 60)
  const allFailed = runDay(grid, dayOf({ load: 1600 }))
  assert.equal(allFailed.failedMinutes, 1440)
  assert.equal(allFailed.flaggedMinutes, 0)
  assert.deepEqual([allFailed.lowest, allFailed.highest, allFailed.busiest], [null, null, null])
  assert.ok(allFailed.rows.every((row) => row.flow === null && row.failure?.length === 1))
})

test('one-bus import caps agree with analytic voltage and current limits and the actual solver', () => {
  const V = grid.voltageV
  const U = (V * grid.floorPct) / 100
  const R = 0.06
  const X = 0.02
  const d = V ** 2 - U ** 2
  const pVolt = d / (R + Math.sqrt(R ** 2 + ((R ** 2 + X ** 2) * d) / U ** 2)) / 1000
  const j = Math.sqrt(3) * 100
  const pAmp = (j * Math.sqrt(V ** 2 - (X * j) ** 2) - R * j ** 2) / 1000
  const trials: [number, number, number, string, number][] = [
    [R, X, 250, 'voltage', pVolt],
    [R, X, 100, 'current', pAmp],
    [0.1, 0, 200, 'voltage', 76],
    [0.1, 0, 100 / Math.sqrt(3), 'current', 39],
    [0, 0, 100, 'current', (j * V) / 1000],
    [0, X, 5000, 'voltage', (U * Math.sqrt(d)) / X / 1000],
  ]
  for (const [rOhm, xOhm, limitA, binding, exact] of trials) {
    const trial = { ...grid, nodes: [{ ...branch, rOhm, xOhm, limitA }] }
    const limit = importLimit(trial)!
    assert.equal(limit.binding, binding)
    near(limit.exact, exact)
    assert.ok(limit.kw <= exact + 1e-10 && limit.kw > exact - 0.001 - 1e-10)
    assert.equal(flagged(solve(trial, { ...empty, load: limit.kw })), false)
    assert.equal(flagged(solve(trial, { ...empty, load: limit.exact + 0.001 })), true)
  }
  assert.deepEqual(importLimit({ ...grid, floorPct: 100 }), { kw: 0, exact: 0, binding: 'voltage' })
  const tinyDrop = {
    ...grid,
    voltageV: 35000,
    floorPct: 100,
    nodes: [{ ...branch, rOhm: 0, xOhm: 1e-9, limitA: 0.1 }],
  }
  assert.deepEqual(importLimit(tinyDrop), { kw: 0, exact: 0, binding: 'voltage' })
})

test('only the supported one-bus, unity-pf, local-battery case returns a scheduler cap', () => {
  assert.equal(importLimit({ ...grid, batteryNode: 'grid' }), null)
  assert.equal(importLimit({ ...grid, nodes: [{ ...branch, pf: 0.999 }] }), null)
  assert.equal(
    importLimit({ ...grid, nodes: [branch, { ...branch, id: 'B', loadShare: 0, pvShare: 0 }] }),
    null,
  )
})

test('placement rank prioritizes unresolved time, then violations, then losses', () => {
  const hard = placements(grid, dayOf({ load: 420, discharge: 360 }))
  assert.deepEqual(
    hard.map((s) => [s.id, s.day.failedMinutes]),
    [
      ['A', 0],
      ['grid', 1440],
    ],
  )
  const charge = placements(grid, dayOf({ load: 10, charge: 100 }))
  assert.deepEqual(
    charge.map((s) => [s.id, s.day.flaggedMinutes]),
    [
      ['grid', 0],
      ['A', 1440],
    ],
  )
  const easy = placements(grid, dayOf({ load: 60, discharge: 25 }))
  assert.deepEqual(
    easy.map((s) => [s.id, s.day.flaggedMinutes]),
    [
      ['A', 0],
      ['grid', 0],
    ],
  )
  assert.ok(easy[0].day.lossKWh! < easy[1].day.lossKWh!)
  assert.equal(grid.batteryNode, 'A')
})

test('stress respects all subsegments, retained cutoffs and available versus used PV', () => {
  const base = firstHour(
    { start: 0, end: 18, pv: 10, availablePv: 20, charge: 5 },
    { start: 18, end: 60, load: 12, pv: 8, discharge: 4, clipped: true },
  )
  base.segments[2].pv = 1
  base.context = { test: true }
  const original = structuredClone(base)
  const when = { hour: 0, duration: 1, percent: 25 }
  const cloud = stress(base, { ...when, kind: 'cloud' })
  assert.deepEqual(
    cloud.segments.slice(0, 3).map((s) => [s.pv, s.availablePv]),
    [
      [7.5, 15],
      [6, 6],
      [1, undefined],
    ],
  )
  assert.equal(cloud.segments[1].clipped, true)
  assert.equal(cloud.context, undefined)
  const load = stress(base, { ...when, kind: 'load' })
  assert.equal(load.segments[1].load, 15)
  const outage = stress(base, { ...when, kind: 'battery' })
  assert.ok(outage.segments.every((s) => s.charge === 0 && s.discharge === 0))
  assert.deepEqual(base, original)
})

test('day input round-trips and rejects gaps, overlaps, hour crossings and invalid metadata', () => {
  const valid = experiment(grid, dayOf({ load: 5 }))
  assert.deepEqual(readExperiment(JSON.parse(JSON.stringify(valid))), valid)
  for (const x of [
    null,
    {},
    { ...valid, kind: 'Other' },
    { ...valid, version: '1' },
    { ...valid, grid: { ...grid, batteryNode: 'missing' } },
  ]) {
    assert.throws(() => readExperiment(x))
  }
  const invalid = [
    firstHour({ start: 0, end: 40 }, { start: 41, end: 60 }),
    firstHour({ start: 0, end: 41 }, { start: 40, end: 60 }),
    firstHour({ start: 0, end: 0 }, { start: 0, end: 60 }),
    dayOf({ charge: 1e-200, discharge: 1e-200 }),
    { ...dayOf(), source: 'unverified' },
    { ...dayOf(), label: '\u202e' },
    { ...dayOf(), capacityKWh: -1 },
    { ...dayOf(), segments: dayOf().segments.slice(1) },
  ]
  const crossing = dayOf()
  crossing.segments[0].end = crossing.segments[1].start = 61
  const short = dayOf()
  short.segments.at(-1)!.end = 1439
  const excessPV = dayOf({ pv: 100 })
  excessPV.segments[0].availablePv = 99
  for (const item of [...invalid, crossing, short, excessPV]) {
    assert.throws(() => readTimeline(item))
  }
  const maximum = {
    ...dayOf(),
    segments: Array.from({ length: 288 }, (_, i) => ({
      ...empty,
      start: 5 * i,
      end: 5 * (i + 1),
    })),
  }
  assert.equal(readTimeline(maximum).segments.length, 288)
  maximum.segments.splice(0, 1, { ...empty, start: 0, end: 1 }, { ...empty, start: 1, end: 5 })
  assert.throws(() => readTimeline(maximum))
})
