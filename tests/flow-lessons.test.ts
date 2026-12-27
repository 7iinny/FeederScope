import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { solve } from '../src/core/flow.ts'
import { at, demand, readExperiment, runDay } from '../src/core/study.ts'

function example(name: string) {
  return readExperiment(
    JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), 'utf8')),
  )
}

function near(value: number | null, target: number): void {
  assert.ok(value !== null && Math.abs(value - target) < 1e-8, `${value} vs ${target}`)
}

test('a small receiving-end export can feed losses while the source still supplies real power', () => {
  const { grid } = example('studio')
  grid.nodes[0].pf = 0.8
  const byPV = (pv: number) => solve(grid, { load: 100, pv, charge: 0, discharge: 0 }).nodes[0]
  const balanced = byPV(100)
  const mixed = byPV(101)
  const reverse = byPV(103)

  for (const n of [balanced, mixed, reverse]) {
    near(n.receiveKvar, 75)
    near(n.sendKW - n.receiveKW, n.lossKW)
    near(n.lossKW, (3 * 0.06 * n.currentA ** 2) / 1000)
    near(n.sendKvar - n.receiveKvar, (3 * 0.02 * n.currentA ** 2) / 1000)
    assert.ok(n.currentA > 100 && n.lossKW > 0)
  }
  near(balanced.receiveKW, 0)
  near(balanced.sendKW, balanced.lossKW)
  near(mixed.voltageV, 396.2027777427)
  near(mixed.currentA, 109.3003922554)
  near(mixed.receiveKW, -1)
  near(mixed.sendKW, 1.1503836345)
  assert.ok(mixed.receiveKW < 0 && mixed.sendKW > 0)
  near(reverse.receiveKW, -3)
  near(reverse.sendKW, -0.849846144)
  assert.ok(reverse.receiveKW < reverse.sendKW && reverse.sendKW < 0)
})

test('source-side storage leaves identical line flows across all three fixed dispatch cases', () => {
  const studio = example('studio')
  const reference = runDay({ ...studio.grid, batteryNode: 'grid' }, studio.timeline)
  const trials = [
    { name: 'original', low: 124.6727900577, loss: 62.7202345445, peak: 150 },
    { name: 'studio', low: 120, loss: 62.5015638055, peak: 150 },
    { name: 'shared', low: 0, loss: 60.2913166196, peak: 120 },
  ]

  for (const { name, low, loss, peak } of trials) {
    const { grid, timeline } = example(name)
    const downstream = runDay(grid, timeline)
    const upstream = runDay({ ...grid, batteryNode: 'grid' }, timeline)
    assert.equal(upstream.failedMinutes, 0)
    assert.equal(downstream.failedMinutes, 0)
    near(downstream.lowMinutes, low)
    near(downstream.lossKWh, loss)
    near(upstream.lowMinutes, 180)
    near(upstream.lossKWh, 64.0297181104)
    near(upstream.receivedKWh, downstream.receivedKWh)
    near(Math.max(...upstream.rows.map((r) => demand(r.segment))), peak)
    near(Math.max(...upstream.rows.map((r) => r.flow!.nodes[0].receiveKW)), 150)
    near(Math.max(...downstream.rows.map((r) => r.flow!.nodes[0].receiveKW)), peak)

    // The clipped case has 26 segments. Align by time so both sides of the
    // interruptions are compared against the corresponding 24-hour baseline.
    for (const { segment, flow } of upstream.rows) {
      assert.ok(flow)
      const line = flow.nodes[0]
      const expected = at(reference, segment.start).flow!.nodes[0]
      near(line.voltageV, expected.voltageV)
      near(line.currentA, expected.currentA)
      near(line.lossKW, expected.lossKW)
      near(line.receiveKW, segment.load - segment.pv)
      near(flow.sourceKW, line.sendKW + segment.charge - segment.discharge)
    }
    if (name === 'shared') {
      const local = at(downstream, 1080).flow!
      const root = at(upstream, 1080).flow!
      near(local.nodes[0].receiveKW, 115.4101289145)
      near(local.minV, 381.8184508837)
      near(root.nodes[0].receiveKW, 150)
      near(root.minV, 375.9831681459)
      near(root.sourceKW, 124.9599879794)
      near(root.lossKW, 9.5498590649)
    }
  }
})
