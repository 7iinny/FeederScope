import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  canReturn,
  isOnline,
  parseFile,
  parseTransfer,
  returnStudy,
  sendStudy,
  validateContext,
} from '../src/bridge/index.ts'
import type { Dispatch } from '../src/bridge/types.ts'
import type { Segment, Timeline } from '../src/types.ts'

const file = (name: string) =>
  JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url), 'utf8'))
const plan = file('dispatch') as Dispatch
function result() {
  const { study, starts, cost, hours } = structuredClone(plan)
  return {
    version: 1,
    study,
    solution: { plans: { joint: { starts, cost, simulation: { rows: hours } } } },
  }
}

test('joint schedule uses base plus active jobs exactly once, with separate available and delivered PV', () => {
  const data = result()
  const parsed = parseFile(JSON.stringify(data))
  assert.equal(parsed.source, 'wattshift')
  assert.equal(parsed.segments.length, 24)
  assert.equal(parsed.segments[11].load, 192)
  assert.equal(parsed.segments[11].discharge, 25)
  assert.equal(
    parsed.segments.reduce((sum, r) => sum + r.load, 0),
    plan.study.scenario.hours.reduce((s, r) => s + r.load, 0) +
      plan.study.jobs.reduce((s, j) => s + j.duration * j.power, 0),
  )
  assert.ok(
    parsed.segments.every(
      (s) => s.pv <= s.availablePv! && s.load + s.charge >= s.pv + s.discharge - 1e-8,
    ),
  )
  assert.deepEqual(validateContext(parsed), parsed)
  assert.ok(canReturn(parsed))
  const changed = structuredClone(parsed)
  changed.segments[11].load++
  assert.equal(canReturn(changed), false)
  assert.throws(() => validateContext(changed))
  assert.throws(() => returnStudy(changed, Array(24).fill(100)))
  const inconsistent = result()
  Object.assign(inconsistent.solution.plans.joint.simulation.rows[11], { load: 127 })
  assert.throws(() => parseFile(JSON.stringify(inconsistent)))
  Object.assign(data.solution.plans.joint, { jobLoad: Array(24).fill(0) })
  assert.throws(() => parseFile(JSON.stringify(data)))
})

test('demo context revalidates without a remote project, caps never loosen and local labels survive', async () => {
  const timeline = { ...file('studio').timeline, context: plan } as Timeline
  assert.equal(canReturn(timeline), true)
  const study = returnStudy(timeline, Array(24).fill(130))
  assert.equal(study.version, 2)
  assert.deepEqual(study.jobs, plan.study.jobs)
  assert.deepEqual(study.packReplay, plan.study.packReplay)
  study.jobs[0].name = 'new name'
  assert.notEqual(study.jobs[0].name, plan.study.jobs[0].name)
  assert.equal(plan.study.importCaps, undefined)
  const old = structuredClone(plan)
  old.study.importCaps = Array(24).fill(150)
  const caps = Array(24).fill(180)
  caps[2] = 100
  const merged = returnStudy({ ...timeline, context: old }, caps)
  assert.equal(merged.importCaps?.[2], 100)
  assert.equal(merged.importCaps?.[1], 150)
  for (const bad of [Array(23).fill(123), Array(24), caps.with(0, -1), caps.with(0, Infinity)]) {
    assert.throws(() => returnStudy(timeline, bad))
  }
  assert.equal(isOnline(), false)
  await assert.rejects(() => sendStudy(study), /offline/)
  await assert.rejects(() => sendStudy(plan.study), /上限/)
})

test('origin-bound payload formats, whitelist, identifiers and limits', () => {
  const data = result()
  data.study.jobs[0].name = 'Private label'
  data.study.jobs[0].id = 'local-label'
  Object.assign(data.study, { metadata: 'discard' })
  const online = parseTransfer('wattshift', data)
  const clean = JSON.stringify(online)
  assert.doesNotMatch(clean, /Private label|local-label|discard/)
  assert.equal((online.context as Dispatch).study.jobs[0].name, 'Job 1')
  assert.equal(
    (parseFile(JSON.stringify(data)).context as Dispatch).study.jobs[0].id,
    'local-label',
  )
  assert.throws(() => parseTransfer('lab', data))
  assert.throws(() => parseTransfer('replay', data))
  assert.throws(() => parseTransfer('wattshift', { ...data, kind: 'PackReplay' }))
  data.study.importCaps = Array(24).fill(0)
  assert.throws(() => parseTransfer('wattshift', data))
  Object.assign(data.solution.plans.joint, { importCapsApplied: true })
  assert.throws(() => parseTransfer('wattshift', data))
  data.study.importCaps = Array(24).fill(200)
  assert.throws(() => parseTransfer('wattshift', data))
  data.version = 2
  assert.ok(canReturn(parseTransfer('wattshift', data)))
  assert.throws(() => parseTransfer('wattshift', { ...result(), version: 2 }))
  assert.throws(() => parseTransfer('wattshift', { ...result(), importCaps: Array(24).fill(200) }))
  data.study.importCaps = Array(24)
  assert.throws(() => parseTransfer('wattshift', data))
  for (const s of ['{', '{}', '[]', ' '.repeat(8_388_609), JSON.stringify({ ...data, version: 2 })])
    assert.throws(() => parseFile(s))
})

function archive() {
  // 100 Ah nameplate, single 50 Ah group. Requests 0.36 kWh, receives
  // 0.18 kWh, then discharges at full power until 01:30.
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    charge: hour === 0 ? 0.36 : 0,
    discharge: hour === 1 ? 0.36 : 0,
  }))
  const pack = {
    series: 1,
    parallel: 20,
    capacityAh: 100,
    capacityKWh: 0.36,
    roundTripEfficiency: 0.83,
  }
  const study = {
    scenario: {
      battery: { capacity: 0.36, power: 1, minSoc: 0, maxSoc: 1, wear: 0, efficiency: 1 },
      hours: hours.map(({ hour }) => ({ load: 0, pv: hour === 0 ? 0.5 : 0, price: 1 })),
    },
    jobs: [{ name: 'sample job', id: 'reader', power: 1, duration: 1, earliest: 1, deadline: 2 }],
    intensity: Array(24).fill(0.4),
    parallel: 1,
    objective: 'cost',
    carbonPrice: 0,
  }
  const limits = [0, 1].map((hour) => ({
    hour,
    minute: hour * 60 + 30,
    direction: hour === 0 ? 'charge' : 'discharge',
    group: 0,
    groups: [0],
    soc: 1 - hour,
  }))
  return {
    kind: 'PackReplay',
    version: 1,
    pack,
    source: 'paired',
    plan: { study, cost: 0.64, minSoc: 0, maxSoc: 1, starts: [1], hours },
    input: {
      series: 1,
      parallel: 20,
      capacityKWh: 0.36,
      efficiency: 1,
      minSoc: 0,
      maxSoc: 1,
      groups: [{ capacityAh: 50, initialSoc: 0 }],
      hours: structuredClone(hours),
    },
    result: {
      limits,
      totals: { actualCharge: 0.18, actualDischarge: 0.18 },
      hours: hours.map((r) => ({
        ...r,
        actualAh: r.hour === 0 ? 50 : 0,
        actualCharge: r.charge / 2,
        missedCharge: r.charge / 2,
        actualDischarge: r.discharge / 2,
        missedDischarge: r.discharge / 2,
        limit: limits[r.hour] ?? null,
      })),
    },
  }
}

test('capped PackReplay archives need v2 and restore their limits for replan', () => {
  const record = archive()
  const limits = Array(24).fill(1)
  assert.throws(() => parseFile(JSON.stringify({ ...record, version: 2 })))
  Object.assign(record.plan.study, { importCaps: limits })
  assert.throws(() => parseFile(JSON.stringify(record)))
  record.version = 2
  const t = parseFile(JSON.stringify(record))
  assert.deepEqual(returnStudy(t, Array(24).fill(2)).importCaps, limits)
})

test('PackReplay cutoffs retain commands up to each event then turn storage off and recalculate PV', () => {
  const data = archive()
  const t = parseFile(JSON.stringify(data))
  assert.equal(t.segments.length, 26)
  for (const [i, s] of t.segments.slice(0, 4).entries()) {
    assert.ok(Math.abs(s.start - i * 30) < 1e-8)
    assert.ok(Math.abs(s.end - (i + 1) * 30) < 1e-8)
    assert.equal(!!s.clipped, i % 2 === 1)
  }
  assert.equal(t.segments[0].charge, 0.36)
  assert.equal(t.segments[1].charge, 0)
  assert.equal(t.segments[0].pv, 0.36)
  assert.equal(t.segments[1].pv, 0)
  assert.equal(t.segments[1].availablePv, 0.5)
  assert.equal(t.segments[2].discharge, 0.36)
  assert.equal(t.segments[3].discharge, 0)
  assert.equal(t.segments[3].load, 1)
  const energy = (field: 'charge' | 'discharge') =>
    t.segments.reduce((sum, s: Segment) => sum + (s[field] * (s.end - s.start)) / 60, 0)
  assert.ok(Math.abs(energy('charge') - 0.18) < 1e-8)
  assert.ok(Math.abs(energy('discharge') - 0.18) < 1e-8)
  assert.ok(canReturn(t))
  assert.deepEqual(validateContext(t), t)
  const next = returnStudy(t, Array(24).fill(1))
  assert.deepEqual(next.packReplay?.groups, data.input.groups)
  assert.equal(next.packReplay?.pack.roundTripEfficiency, 0.83)
  assert.equal(next.scenario.battery.efficiency, 1)
  assert.equal(next.jobs[0].id, 'reader')
  assert.doesNotMatch(JSON.stringify(parseTransfer('replay', data)), /reader|sample job/)
})

test('PackReplay rejects inconsistent AC commands, timestamps, capacity or delivered energy', () => {
  const edits: Array<(data: ReturnType<typeof archive>) => void> = [
    (d) => {
      d.input.hours[1].discharge = 0
    },
    (d) => {
      d.input.efficiency = 0.9
    },
    (d) => {
      d.result.hours[0].actualCharge = 0.36
    },
    (d) => {
      d.result.hours[1].limit!.minute = 80
    },
    (d) => {
      d.result.limits.length = 0
    },
    (d) => {
      d.pack.capacityKWh = 0.5
    },
    (d) => {
      d.input.groups[0].capacityAh = 55
    },
    (d) => {
      d.result.totals.actualCharge = 0
    },
    (d) => {
      d.result.hours[2].limit = d.result.limits[0]
    },
  ]
  for (const edit of edits) {
    const data = archive()
    edit(data)
    assert.throws(() => parseFile(JSON.stringify(data)))
  }
})

test('EnergyStorageLab inputs keep scaling separate from AC results, idle battery when commands are absent', () => {
  const rows = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    load: 20,
    pv: 15,
    price: 0.1,
    grid: 5,
    charge: 0,
    discharge: 0,
    energy: 0,
    soc: 0,
    curtailed: 0,
    loss: 0,
    cost: 0.5,
  }))
  const profile = {
    version: 1,
    lab: {
      hours: rows,
      preset: 4,
      loadScale: 1.2,
      pvScale: 2,
      battery: { capacity: 0, power: 0, efficiency: 0.9, minSoc: 0, maxSoc: 1, wear: 0 },
    },
    task: { earliest: 0, deadline: 24, duration: 4, power: 15 },
    strategy: 'optimal',
  }
  const t = parseFile(JSON.stringify(profile))
  assert.equal(canReturn(t), false)
  assert.equal(validateContext(t), t)
  assert.equal(t.segments[0].load, 24)
  assert.equal(t.segments[0].availablePv, 30)
  assert.equal(t.segments[0].pv, 24)
  assert.ok(t.segments.every((s) => s.charge === 0 && s.discharge === 0))
  const header = 'hour,load_kw,pv_kw,price'
  const short = [header, ...rows.map((r) => [r.hour, 20, 15, 0.1].join(','))].join('\r\n')
  const detailed = [
    header +
      ',grid_kw,charge_kw,discharge_kw,end_kwh,end_soc_fraction,curtailed_kw,loss_kwh,cost_cny',
    ...rows.map((r) => Object.values(r).join(',')),
  ].join('\n')
  const envelope = { kind: 'EnergyStorageLab-dispatch', version: 1, capacityKWh: 0, rows }
  assert.deepEqual(parseFile('\uFEFF' + short).segments, parseFile(detailed).segments)
  assert.deepEqual(parseTransfer('lab', envelope).segments, parseFile(detailed).segments)
  rows[0].grid = 6
  assert.throws(() => parseTransfer('lab', envelope))
  assert.throws(() => parseFile(short.replace('1,20', '2,20')))
  assert.throws(() => parseFile(detailed.replace('0,20', '0,-20')))
  assert.throws(() => parseFile(short.replace('0,20', '0,=20')))
})
