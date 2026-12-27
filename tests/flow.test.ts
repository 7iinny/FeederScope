import assert from 'node:assert/strict'
import test from 'node:test'
import { FlowError, solve, validateGrid } from '../src/core/flow.ts'
import type { Bus, Frame, Grid } from '../src/types.ts'

const empty: Frame = { load: 0, pv: 0, charge: 0, discharge: 0 }
const bus: Bus = {
  id: 'A',
  parent: 'grid',
  rOhm: 0.06,
  xOhm: 0.02,
  limitA: 200,
  loadShare: 1,
  pvShare: 1,
  pf: 1,
}
const feeder: Grid = {
  voltageV: 400,
  floorPct: 95,
  ceilPct: 105,
  batteryNode: 'A',
  nodes: [bus],
}

function near(actual: number, expected: number, tol = 1e-8): void {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${actual} differs from ${expected} by more than ${tol}`,
  )
}

/** Closed-form high-voltage root of E conj(V) = |V|² + Z conj(S). */
function analytic(E: number, R: number, X: number, P: number, Q: number) {
  const y = (R * Q - X * P) / E
  const x = (E + Math.sqrt(E ** 2 - 4 * (y ** 2 + R * P + X * Q))) / 2
  const voltage = Math.hypot(x, y)
  const current = Math.hypot(P, Q) / (Math.sqrt(3) * voltage)
  return {
    voltage,
    current,
    angle: (Math.atan2(y, x) * 180) / Math.PI,
    loss: (3 * R * current ** 2) / 1000,
    kvar: (Q + 3 * X * current ** 2) / 1000,
  }
}

test('400 V worked example reports undervoltage, overload, and measured power imbalance', () => {
  const result = solve(feeder, { ...empty, load: 135 })
  const n = result.nodes[0]
  near(n.voltageV, 378.5383018427)
  near(n.currentA, 205.9033021525)
  near(n.angleDeg, -1.0217381134)
  near(n.sendKW, 142.6313105707)
  near(n.receiveKW, 135)
  near(n.lossKW, 7.6313105707)
  near(result.sourceKvar, 2.5437701902)
  near(result.balanceKW, 0, 1e-10)
  assert.deepEqual([n.low, n.high, n.overloaded], [true, false, true])
  assert.equal(result.minV, result.maxV)
  assert.equal(result.iterations, result.residuals.length)
  near(result.residuals[0], (135000 / 400) * Math.hypot(0.06, 0.02))
  assert.ok(result.residuals.at(-1)! <= 1e-10)
  assert.ok(result.residuals.at(-2)! > 1e-10)
})

test('single-branch solutions match an independent quadratic across P/Q, reverse flow and R/X', () => {
  for (const [rOhm, xOhm] of [
    [0, 0],
    [0.08, 0],
    [0, 0.06],
    [0.06, 0.02],
  ]) {
    for (const pf of [0.7, 0.8, 0.95, 1]) {
      const grid = { ...feeder, nodes: [{ ...bus, rOhm, xOhm, pf }] }
      for (const frame of [
        { ...empty, load: 80 },
        { ...empty, pv: 160 },
        { ...empty, load: 100, pv: 100 },
        { ...empty, load: 80, pv: 140, discharge: 10 },
        { ...empty, load: 60, pv: 5, charge: 30 },
      ]) {
        const P = 1000 * (frame.load - frame.pv + frame.charge - frame.discharge)
        const Q = 1000 * frame.load * Math.tan(Math.acos(pf))
        const ref = analytic(grid.voltageV, rOhm, xOhm, P, Q)
        const result = solve(grid, frame)
        const n = result.nodes[0]
        near(n.voltageV, ref.voltage)
        near(n.currentA, ref.current)
        near(n.angleDeg, ref.angle)
        near(result.sourceKW, P / 1000 + ref.loss)
        near(result.sourceKvar, ref.kvar)
        near(n.receiveKW, P / 1000)
        near(n.receiveKvar, Q / 1000)
        near(result.lossKW, ref.loss)
        assert.equal(result.lossKW, n.lossKW)
        assert.ok(result.lossKW >= 0)
      }
    }
  }
})

test('PV exports real power through the branch while the line still consumes P and Q', () => {
  const result = solve(feeder, { ...empty, pv: 160 })
  const n = result.nodes[0]
  assert.ok(n.receiveKW < n.sendKW && n.sendKW < 0)
  assert.ok(result.sourceKW < 0 && result.sourceKvar > 0 && result.lossKW > 0)
  assert.ok(n.high && n.overloaded && !n.low)
  near(n.receiveKvar, 0)
})

test('grid-side battery changes metered power only, local battery changes the branch itself', () => {
  const atGrid = { ...feeder, batteryNode: 'grid' }
  const base = solve(feeder, { ...empty, load: 100 })
  for (const [charge, discharge] of [
    [30, 0],
    [0, 40],
  ]) {
    const frame = { ...empty, load: 100, charge, discharge }
    const upstream = solve(atGrid, frame)
    const local = solve(feeder, frame)
    const expectedChange = charge - discharge
    assert.deepEqual(upstream.nodes, base.nodes)
    assert.equal(upstream.sourceKvar, base.sourceKvar)
    near(upstream.sourceKW, base.sourceKW + expectedChange)
    near(local.nodes[0].receiveKW, 100 + expectedChange)
    assert.ok((local.lossKW - base.lossKW) * expectedChange > 0)
    assert.ok((local.minV - base.minV) * expectedChange < 0)
  }
})

test('zero active net demand does not cancel inductive demand', () => {
  const result = solve(
    { ...feeder, nodes: [{ ...bus, pf: 0.8 }] },
    { ...empty, load: 100, discharge: 100 },
  )
  const n = result.nodes[0]
  near(n.receiveKW, 0)
  near(n.receiveKvar, 75)
  assert.ok(n.currentA > 100 && result.sourceKvar > 75 && result.lossKW > 0)
  near(result.sourceKW, result.lossKW)
})

test('nearly unity power factor preserves small reactive demand even with large active power', () => {
  const pf = 0.99999999
  const ideal = { ...feeder, nodes: [{ ...bus, pf, rOhm: 0, xOhm: 0 }] }
  const result = solve(ideal, { ...empty, load: 1e7, pv: 1e7 })
  near(result.sourceKvar, 1e7 * Math.tan(Math.acos(pf)), 1e-9)
})

test('a branch can carry current without impedance, and no-load is exact', () => {
  const grid = { ...feeder, floorPct: 100, ceilPct: 100, nodes: [{ ...bus, rOhm: 0, xOhm: 0 }] }
  const zero = solve(grid, empty)
  assert.deepEqual(zero.residuals, [0])
  assert.equal(zero.sourceKW, 0)
  assert.equal(zero.sourceKvar, 0)
  assert.equal(zero.maxLoadingPct, 0)
  const result = solve(grid, { ...empty, load: 160 })
  const n = result.nodes[0]
  near(n.currentA, 160000 / (400 * Math.sqrt(3)))
  assert.equal(result.lossKW, 0)
  assert.equal(n.voltageV, 400)
  assert.deepEqual([n.low, n.high, n.overloaded], [false, false, true])
})

test('inclusive limits tolerate rounding at 95%, 105% and 100% current in both directions', () => {
  const grid = { ...feeder, nodes: [{ ...bus, rOhm: 0.1, xOhm: 0, limitA: 200 / Math.sqrt(3) }] }
  for (const delta of [-1e-6, 0, 1e-6]) {
    const lo = solve(grid, { ...empty, load: 76 + delta }).nodes[0]
    const hi = solve(grid, { ...empty, pv: 84 + delta }).nodes[0]
    assert.deepEqual([lo.low, lo.high, lo.overloaded], [delta > 0, false, delta > 0])
    assert.deepEqual([hi.low, hi.high, hi.overloaded], [false, delta > 0, delta > 0])
    if (delta === 0) {
      near(lo.voltageV, 380)
      near(hi.voltageV, 420)
      near(lo.loadingPct, 100)
      near(hi.loadingPct, 100)
    }
  }
})

test('near the voltage nose, an unresolved result throws instead of reporting a healthy flow', () => {
  const grid = { ...feeder, nodes: [{ ...bus, rOhm: 0.1, xOhm: 0 }] }
  const weak = solve(grid, { ...empty, load: 399 })
  near(weak.minV, 210)
  assert.ok(weak.nodes[0].low)
  for (const [load, iterations] of [
    [399.999, 256],
    [400, 256],
    [410, 256],
    [1600, 1],
  ]) {
    assert.throws(
      () => solve(grid, { ...empty, load }),
      (e: unknown) => {
        assert.ok(e instanceof FlowError)
        assert.equal(e.code, 'NON_CONVERGENCE')
        assert.equal(e.iterations, iterations)
        assert.equal(e.history.length, iterations)
        assert.ok(e.history.every((x) => Number.isFinite(x) && x >= 0))
        assert.ok(e.history.at(-1)! > 1e-10)
        return true
      },
    )
  }
})

test('reject invalid topology, ambiguous node identifiers and incorrect allocation', () => {
  const a = { ...bus, loadShare: 0.5, pvShare: 0.5 }
  const b = { ...a, id: 'B' }
  const invalid: Grid[] = [
    null as unknown as Grid,
    { ...feeder, nodes: [] },
    { ...feeder, nodes: new Array(1) },
    { ...feeder, batteryNode: 'missing' },
    { ...feeder, nodes: [a, a] },
    {
      ...feeder,
      nodes: [
        { ...a, parent: 'B' },
        { ...b, parent: 'A' },
      ],
    },
    {
      ...feeder,
      nodes: [
        bus,
        { ...a, id: 'B', loadShare: 0, pvShare: 0, parent: 'C' },
        { ...b, id: 'C', loadShare: 0, pvShare: 0, parent: 'B' },
      ],
    },
    ...['', 'grid', 'A ', ' A', 'B\nC', 'A\u202eX', 'B\u2068C', 'a'.repeat(65)].map((id) => ({
      ...feeder,
      batteryNode: 'grid',
      nodes: [{ ...bus, id }],
    })),
    ...['', 'missing', 'A'].map((parent) => ({ ...feeder, nodes: [{ ...bus, parent }] })),
    ...[{ loadShare: 0.99999 }, { pvShare: 0 }, { pvShare: 1 + 1e-10 }].map((value) => ({
      ...feeder,
      nodes: [{ ...bus, ...value }],
    })),
  ]
  for (const grid of invalid) {
    assert.throws(() => validateGrid(grid), { name: 'FlowError', code: 'INVALID_GRID' })
    assert.throws(() => solve(grid, empty), { code: 'INVALID_GRID' })
  }
  const rounded = { ...feeder, nodes: [{ ...bus, loadShare: 0.999999999, pvShare: 0.999999997 }] }
  assert.deepEqual(
    solve(rounded, { ...empty, load: 100, pv: 80 }),
    solve(feeder, { ...empty, load: 100, pv: 80 }),
  )
})

test('grid validation enforces finite numeric ranges, including the allowed endpoints', () => {
  const nonNumbers = [NaN, Infinity, -Infinity, '1', null, undefined, true]
  const checkRange = (build: (n: unknown) => Grid, min: number, max: number) => {
    for (const n of [...nonNumbers, min - 0.001, max + 0.001]) {
      assert.throws(() => validateGrid(build(n)), { code: 'INVALID_GRID' })
    }
    for (const n of [min, max]) validateGrid(build(n))
  }
  checkRange((n) => ({ ...feeder, voltageV: n as number }), 100, 35000)
  checkRange((n) => ({ ...feeder, floorPct: n as number }), 80, 100)
  checkRange((n) => ({ ...feeder, ceilPct: n as number }), 100, 120)
  for (const field of ['rOhm', 'xOhm']) {
    checkRange((n) => ({ ...feeder, nodes: [{ ...bus, [field]: n }] }), 0, 100)
  }
  checkRange((n) => ({ ...feeder, nodes: [{ ...bus, pf: n as number }] }), 0.7, 1)
  checkRange((n) => ({ ...feeder, nodes: [{ ...bus, limitA: n as number }] }), 0.1, 1e5)
  for (const field of ['loadShare', 'pvShare']) {
    for (const n of [...nonNumbers, -1, 1.01]) {
      assert.throws(() => validateGrid({ ...feeder, nodes: [{ ...bus, [field]: n }] }), {
        code: 'INVALID_GRID',
      })
    }
  }
})

test('frame validation rejects malformed, non-finite, negative and simultaneous power', () => {
  const invalid: unknown[] = [null, {}, { ...empty, charge: 1, discharge: 0.01 }]
  const ideal = { ...feeder, nodes: [{ ...bus, rOhm: 0, xOhm: 0 }] }
  for (const field of Object.keys(empty)) {
    for (const value of [-0.01, NaN, Infinity, -Infinity, null, undefined, '12', false, 1e7 + 1]) {
      invalid.push({ ...empty, [field]: value })
    }
    const max = solve(ideal, { ...empty, [field]: 1e7 })
    near(max.balanceKW, 0)
  }
  for (const frame of invalid) {
    assert.throws(() => solve(feeder, frame as Frame), { code: 'INVALID_FRAME', iterations: 0 })
  }
})
