import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { readExperiment, runDay } from '../src/core/study.ts'
import type { Flow } from '../src/types.ts'

type Reference = {
  rows: (Pick<Flow, 'sourceKW' | 'sourceKvar' | 'lossKW' | 'nodes'> & {
    start: number
    end: number
  })[]
  totals: Record<string, number>
}

function load(path: string) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
}

// Generate the external results with verification/pandapower_check.py --write.
// The normal Node test suite does not need a Python installation or network access.
const oracle = load('../verification/reference.json')
const cases = { original: 26, studio: 24, shared: 24, campus: 24 }

for (const [name, count] of Object.entries(cases)) {
  test(`pandapower AC NR | ${name} | all ${count} segments`, (t) => {
    const ref: Reference = oracle.cases[name]
    const input = readExperiment(load(`../examples/${name}.json`))
    const day = runDay(input.grid, input.timeline)
    assert.equal(oracle.solver, 'pandapower')
    assert.equal(oracle.algorithm, 'nr')
    assert.equal(day.failedMinutes, 0)
    assert.equal(day.rows.length, count)
    assert.equal(ref.rows.length, count)
    const worst: Record<string, number> = {}
    function close(key: string, value: number, expected: number, where: string) {
      const delta = Math.abs(value - expected)
      assert.ok(delta <= 1e-7, `${where} ${key}: ${value} vs ${expected}`)
      worst[key] = Math.max(worst[key] ?? 0, delta)
    }
    day.rows.forEach(({ segment, flow }, index) => {
      assert.ok(flow)
      const row = ref.rows[index]
      assert.equal(segment.start, row.start)
      assert.equal(segment.end, row.end)
      assert.equal(flow.nodes.length, row.nodes.length)
      const where = `${name} at minute ${segment.start}`
      for (const k of ['sourceKW', 'sourceKvar', 'lossKW'] as const) {
        close(k, flow[k], row[k], where)
      }
      flow.nodes.forEach((node, i) => {
        const other = row.nodes[i]
        for (const k of ['id', 'low', 'high', 'overloaded'] as const) {
          assert.equal(node[k], other[k], `${where} ${node.id} ${k}`)
        }
        for (const k of [
          'voltageV',
          'angleDeg',
          'currentA',
          'loadingPct',
          'sendKW',
          'sendKvar',
          'receiveKW',
          'receiveKvar',
          'lossKW',
        ] as const) {
          close(k, node[k], other[k], `${where} ${node.id}`)
        }
      })
    })
    const totals = {
      minV: day.lowest?.value,
      maxV: day.highest?.value,
      maxLoadingPct: day.busiest?.value,
      lossKWh: day.lossKWh,
      sourceKWh: day.sourceKWh,
      lowMinutes: day.lowMinutes,
      highMinutes: day.highMinutes,
      ampMinutes: day.ampMinutes,
      flaggedMinutes: day.flaggedMinutes,
    }
    for (const [key, value] of Object.entries(totals)) {
      assert.ok(value != null)
      close(key, value, ref.totals[key], name)
    }
    const metrics = ['voltageV', 'angleDeg', 'currentA', 'sourceKW', 'sourceKvar', 'lossKWh']
    t.diagnostic(metrics.map((k) => `${k} ${worst[k].toPrecision(3)}`).join(' | '))
  })
}
