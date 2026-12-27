import assert from 'node:assert/strict'
import test from 'node:test'
import { solve, validateGrid } from '../src/core/flow.ts'
import type { Bus, Flow, Frame, Grid } from '../src/types.ts'

function near(actual: number, expected: number, scale = 1): void {
  const tolerance = 1e-8 + 1e-11 * Math.max(Math.abs(expected), scale)
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${expected} ± ${tolerance}, got ${actual}`,
  )
}

/** Recover branch equations from the public result alone, using physical phase quantities. */
function checkTree(grid: Grid, frame: Frame, result: Flow): void {
  const gross = frame.load + frame.pv + frame.charge + frame.discharge
  const battery = frame.charge - frame.discharge
  const buses = new Map(result.nodes.map((n) => [n.id, n]))
  const phaseVoltage = (id: string) => {
    const n = buses.get(id)
    if (!n) {
      assert.equal(id, 'grid')
      return [grid.voltageV / Math.sqrt(3), 0]
    }
    const angle = (n.angleDeg * Math.PI) / 180
    return [
      (n.voltageV * Math.cos(angle)) / Math.sqrt(3),
      (n.voltageV * Math.sin(angle)) / Math.sqrt(3),
    ]
  }
  function outgoing(id: string) {
    return grid.nodes.filter((b) => b.parent === id).map((b) => buses.get(b.id)!)
  }

  assert.deepEqual(
    result.nodes.map((n) => n.id),
    grid.nodes.map((b) => b.id),
  )
  assert.equal(buses.size, grid.nodes.length)
  assert.equal(result.minV, Math.min(...result.nodes.map((n) => n.voltageV)))
  assert.equal(result.maxV, Math.max(...result.nodes.map((n) => n.voltageV)))
  assert.equal(result.maxLoadingPct, Math.max(...result.nodes.map((n) => n.loadingPct)))
  assert.equal(result.iterations, result.residuals.length)
  assert.ok(result.residuals.every((r) => Number.isFinite(r) && r >= 0))
  assert.ok(result.residuals.at(-1)! <= 1e-10)

  let realLoss = 0
  let reactiveLoss = 0
  let totalQ = 0
  for (const b of grid.nodes) {
    const n = buses.get(b.id)!
    const p =
      frame.load * b.loadShare - frame.pv * b.pvShare + (b.id === grid.batteryNode ? battery : 0)
    const q = frame.load * b.loadShare * Math.tan(Math.acos(b.pf))
    totalQ += q
    const children = outgoing(b.id)
    near(
      n.receiveKW,
      children.reduce((sum, c) => sum + c.sendKW, p),
      gross,
    )
    near(
      n.receiveKvar,
      children.reduce((sum, c) => sum + c.sendKvar, q),
      gross,
    )

    const [vr, vi] = phaseVoltage(b.id)
    const [upR, upI] = phaseVoltage(b.parent)
    const current = (1000 * Math.hypot(n.receiveKW, n.receiveKvar)) / (Math.sqrt(3) * n.voltageV)
    const angle = (n.angleDeg * Math.PI) / 180 - Math.atan2(n.receiveKvar, n.receiveKW)
    const ir = current * Math.cos(angle)
    const ii = current * Math.sin(angle)
    near(n.currentA, current)
    near(n.loadingPct, (100 * current) / b.limitA)
    near(upR - vr, b.rOhm * ir - b.xOhm * ii)
    near(upI - vi, b.rOhm * ii + b.xOhm * ir)

    const loss = (3 * current ** 2 * b.rOhm) / 1000
    const kvar = (3 * current ** 2 * b.xOhm) / 1000
    near(n.lossKW, loss, gross)
    near(n.sendKW - n.receiveKW, loss, gross)
    near(n.sendKvar - n.receiveKvar, kvar, gross)
    realLoss += loss
    reactiveLoss += kvar
  }
  const first = outgoing('grid')
  near(
    result.sourceKW,
    first.reduce((sum, n) => sum + n.sendKW, grid.batteryNode === 'grid' ? battery : 0),
    gross,
  )
  near(
    result.sourceKvar,
    first.reduce((sum, n) => sum + n.sendKvar, 0),
    gross,
  )
  near(result.lossKW, realLoss, gross)
  near(result.sourceKW, frame.load - frame.pv + battery + realLoss, gross)
  near(result.sourceKvar, totalQ + reactiveLoss, gross)
  near(result.balanceKW, 0, gross)
}

const base: Bus = {
  id: '端点',
  parent: 'grid',
  rOhm: 0.02,
  xOhm: 0.01,
  limitA: 240,
  loadShare: 0,
  pvShare: 0,
  pf: 0.9,
}

test('mixed directions in a fork, unsorted Unicode names, no mutation and no stale state', () => {
  const grid: Grid = {
    voltageV: 400,
    floorPct: 95,
    ceilPct: 105,
    batteryNode: '中间站',
    nodes: [
      { ...base, id: '__proto__', parent: '中间站', pvShare: 1 },
      { ...base, id: 'constructor', parent: '中间站', loadShare: 0.75 },
      { ...base, id: '中间站', loadShare: 0.25 },
    ],
  }
  const frame = { load: 100, pv: 120, charge: 0, discharge: 10 }
  grid.nodes.forEach((b) => Object.freeze(b))
  Object.freeze(grid.nodes)
  Object.freeze(grid)
  Object.freeze(frame)
  const result = solve(grid, frame)
  checkTree(grid, frame, result)
  assert.ok(result.nodes[0].sendKW < 0 && result.nodes[1].sendKW > 0)
  assert.ok(result.sourceKW < 0 && result.sourceKvar > 0)
  assert.ok(result.nodes[0].voltageV > result.nodes[2].voltageV)
  assert.ok(result.nodes[1].voltageV < result.nodes[2].voltageV)
  const sorted = { ...grid, nodes: grid.nodes.toReversed() }
  const rerun = solve(sorted, frame)
  for (const n of rerun.nodes) {
    const initial = result.nodes.find((v) => v.id === n.id)!
    near(n.voltageV, initial.voltageV)
    near(n.currentA, initial.currentA)
  }
  result.residuals.length = 0
  result.nodes[0].currentA = NaN
  checkTree(grid, frame, solve(grid, frame))
})

test('a reversed chain of 32 branches matches a single series equivalent and 33 is rejected', () => {
  const grid: Grid = {
    voltageV: 400,
    floorPct: 95,
    ceilPct: 105,
    batteryNode: '31',
    nodes: Array.from({ length: 32 }, (_, i) => ({
      ...base,
      id: String(i),
      parent: i === 0 ? 'grid' : String(i - 1),
      rOhm: 0.002,
      xOhm: 0.001,
      loadShare: Number(i === 31),
      pvShare: Number(i === 31),
    })).reverse(),
  }
  const frame = { load: 130, pv: 15, charge: 0, discharge: 20 }
  const tree = solve(grid, frame)
  checkTree(grid, frame, tree)
  const equivalent = solve(
    {
      ...grid,
      nodes: [
        {
          ...base,
          id: '31',
          rOhm: 0.064,
          xOhm: 0.032,
          loadShare: 1,
          pvShare: 1,
        },
      ],
    },
    frame,
  )
  near(tree.sourceKW, equivalent.sourceKW)
  near(tree.sourceKvar, equivalent.sourceKvar)
  near(tree.lossKW, equivalent.lossKW)
  near(tree.nodes[0].voltageV, equivalent.nodes[0].voltageV)
  for (const n of tree.nodes) near(n.currentA, equivalent.nodes[0].currentA)
  assert.throws(() => validateGrid({ ...grid, nodes: [...grid.nodes, base] }), {
    code: 'INVALID_GRID',
  })
})

test('256 reproducible 1–32 bus trees satisfy per-phase KVL, local P/Q and independent I²Z loss balance', () => {
  let state = 0x7ac55e0d
  function random(): number {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  const index = (size: number) => Math.floor(random() * size)
  function shares(count: number): number[] {
    const values = Array.from({ length: count }, () => random())
    const sum = values.reduce((a, b) => a + b, 0)
    return values.map((v) => v / sum)
  }
  let exported = 0
  for (let k = 0; k < 256; k++) {
    const count = 1 + (k % 32)
    const ids = ['grid', ...Array.from({ length: count }, (_, i) => `n${i}`)]
    const load = shares(count)
    const pv = shares(count)
    const voltageV = [100, 230, 400, 690, 10000, 35000][index(6)]
    const nodes = Array.from({ length: count }, (_, i) => ({
      id: ids[i + 1],
      parent: ids[index(i + 1)],
      rOhm: random() * 0.08,
      xOhm: random() * 0.05,
      limitA: 5 + random() * 900,
      loadShare: load[i],
      pvShare: pv[i],
      pf: 0.7 + 0.3 * random(),
    }))
    for (let i = count - 1; i > 0; i--) {
      const j = index(i + 1)
      const tmp = nodes[i]
      nodes[i] = nodes[j]
      nodes[j] = tmp
    }
    const grid = {
      voltageV,
      nodes,
      floorPct: 95,
      ceilPct: 105,
      batteryNode: ids[index(ids.length)],
    }
    const scale = voltageV ** 2 / 2000
    const battery = (random() - 0.5) * scale
    const frame = {
      load: random() * scale,
      pv: random() * scale,
      charge: Math.max(0, battery),
      discharge: Math.max(0, -battery),
    }
    const result = solve(grid, frame)
    checkTree(grid, frame, result)
    if (result.sourceKW < 0) exported++
  }
  assert.ok(exported > 75 && exported < 180)
})
