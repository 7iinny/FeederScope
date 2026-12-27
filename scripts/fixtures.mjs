// Regenerate from the three public sibling repositories. No solver is copied.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { replay } from '../../PackReplay/src/core/replay.ts'
import { parseDispatch, parsePackCSV, parseResult } from '../../PackReplay/src/bridge/index.ts'
import { solve } from '../../WattShift/src/core/planner.ts'
const here = import.meta.url
const read = (name) => readFile(new URL('../../' + name, here), 'utf8')
const pack = (name) => read('PackReplay/examples/' + name)
const save = (name, value) =>
  writeFile(new URL('../examples/' + name + '.json', here), JSON.stringify(value, null, 2) + '\n')
const source = parsePackCSV(await pack('EnergyStorageLab-pack.csv'))
const curve = (await read('EnergyStorageLab/examples/park.csv'))
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((row) => row.split(',').map(Number))
const line = {
  voltageV: 400,
  floorPct: 95,
  ceilPct: 105,
  batteryNode: 'B1',
  nodes: [
    {
      id: 'B1',
      parent: 'grid',
      rOhm: 0.06,
      xOhm: 0.02,
      limitA: 250,
      loadShare: 1,
      pvShare: 1,
      pf: 1,
    },
  ],
}
const campus = {
  ...line,
  batteryNode: 'B3',
  nodes: [
    ['B1', 'grid', 0.021, 0.008, 240, 0, 0, 1],
    ['B2', 'B1', 0.046, 0.016, 165, 0.15, 0.85, 0.98],
    ['B3', 'B1', 0.039, 0.017, 166, 0.6, 0.05, 0.97],
    ['B4', 'B3', 0.036, 0.011, 100, 0.25, 0.1, 0.98],
  ].map(([id, parent, rOhm, xOhm, limitA, loadShare, pvShare, pf]) => ({
    id,
    parent,
    rOhm,
    xOhm,
    limitA,
    loadShare,
    pvShare,
    pf,
  })),
}
for (const revised of [false, true]) {
  const suffix = revised ? '-replanned' : ''
  const archive = JSON.parse(await pack('studio' + suffix + '.json'))
  const plan = parseResult(await pack('WattShift' + suffix + '-result.json'))
  assert.equal(source.capacityKWh, plan.study.scenario.battery.capacity)
  assert.equal(curve.length, 24)
  plan.study.scenario.hours.forEach(({ load, pv, price }, i) =>
    assert.deepEqual(curve[i], [i, load, pv, price]),
  )
  const joint = solve(plan.study).plans.joint
  assert.deepEqual(joint.starts, plan.starts)
  assert.ok(Math.abs(joint.cost - plan.cost) < 1e-8)
  const rows = joint.simulation.rows
  const snapshot = (dispatch, label, grid) => {
    const sim = replay({ ...archive.input, hours: parseDispatch(dispatch).hours })
    if (revised) assert.equal(sim.limits.length, 0)
    const segments = []
    for (const r of sim.hours) {
      const { hour, charge, discharge, limit } = r
      const { load, pv: availablePv } = rows[hour]
      const start = hour * 60,
        end = start + 60,
        cutoff = limit?.minute ?? end
      const use = (a, b, c, d, clipped = false) => {
        if (b - a <= 1e-9) return
        segments.push({
          start: a,
          end: b,
          load,
          pv: Math.min(availablePv, load + c),
          availablePv,
          charge: c,
          discharge: d,
          ...(clipped ? { clipped: true } : {}),
        })
      }
      use(start, cutoff, charge, discharge)
      use(cutoff, end, 0, 0, true)
    }
    return {
      kind: 'FeederScope',
      version: 1,
      grid,
      timeline: { source: 'demo', label, capacityKWh: source.capacityKWh, segments },
    }
  }
  if (!revised) {
    await save('original', snapshot(plan, 'Original replay', line))
    continue
  }
  await save('studio', snapshot(plan, 'Replanned', line))
  await save('campus', snapshot(plan, 'Replanned', campus))
  await save('dispatch', plan)
  // Manual counterfactual. No claim of optimality. Same price and AC energy.
  const three = rows.slice(17, 20)
  const mean = three.reduce((sum, r) => sum + r.load - r.pv - r.discharge, 0) / 3
  const manual = structuredClone(plan)
  for (const row of three) {
    assert.equal(row.price, 1.28)
    manual.hours[row.hour].discharge = row.load - row.pv - mean
  }
  await save('shared', snapshot(manual, 'Three-hour split', line))
}
console.log('Created four reproducible cases and the original scheduling context.')
