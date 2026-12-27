import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import type { Experiment } from '../src/types.ts'

const cli = fileURLToPath(new URL('../scripts/flow.mjs', import.meta.url))
const studio = readFileSync(new URL('../examples/studio.json', import.meta.url), 'utf8')
function run(args: string[], status = 0, input = ''): string {
  const result = spawnSync(process.execPath, [cli, ...args], {
    input,
    encoding: 'utf8',
    cwd: new URL('../', import.meta.url),
    windowsHide: true,
  })
  assert.ifError(result.error)
  assert.equal(result.status, status, `${args.join(' ')}\n${result.stderr}`)
  if (status === 1) {
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /--help/)
    return result.stderr
  }
  assert.equal(result.stderr, '')
  return result.stdout
}
const json = (args: string[], status = 0, input = '') =>
  JSON.parse(run([...args, '--format', 'json'], status, input))

test('CLI defaults to the campus day and exposes help without external dependencies', () => {
  const summary = run([])
  assert.match(summary, /campus/)
  assert.match(summary, /越限 660 min/)
  assert.match(summary, /370\.9175 V @ B4 15:00:00/)
  assert.match(summary, /116\.7993 kWh/)
  assert.match(run(['-h']), /--compare-sites/)
})

test('file, named demo and UTF-8 BOM stdin yield identical JSON and omit upstream context', () => {
  const report = json(['examples/studio.json'])
  assert.equal(report.kind, 'FeederScopeReport')
  assert.equal(report.mode, 'day')
  assert.equal(report.rows.length, 24)
  assert.equal(report.summary.flaggedMinutes, 120)
  assert.equal(report.summary.failedMinutes, 0)
  assert.deepEqual(report, json(['--demo', 'studio']))
  const testCase: Experiment = JSON.parse(studio)
  testCase.timeline.context = { privateNote: 'not a flow input' }
  assert.deepEqual(report, json(['-'], 0, '\uFEFF' + JSON.stringify(testCase)))
})

test('second-level queries select the correct side of both subsecond cutoffs', () => {
  const original = ['--demo', 'original', '--at']
  const first = run([...original, '01:10:39'])
  assert.match(first, /\[01:00:00, 01:10:39\.219\)/)
  assert.match(first, /充电 11\.0736 kW/)
  const later = json([...original, '01:10:40'])
  assert.equal(later.mode, 'at')
  assert.equal(later.rows.length, 1)
  assert.equal(later.rows[0].segment.charge, 0)
  assert.equal(later.rows[0].segment.clipped, true)
  assert.equal(later.summary, undefined)
  assert.equal(json([...original, '17:55:19']).rows[0].segment.discharge, 80)
  const evening = json([...original, '17:55:20'])
  assert.equal(evening.rows[0].segment.discharge, 0)
  assert.equal(evening.rows[0].flow.nodes[0].low, true)
})

test('site comparison is ordered and the cap distinguishes unsupported topologies', () => {
  const result = json(['--compare-sites'])
  assert.deepEqual(
    result.sites.map((s: { id: string }) => s.id),
    ['B3', 'B1', 'grid', 'B4', 'B2'],
  )
  assert.equal(result.sites[0].rows, undefined)
  const cap = json(['--demo', 'shared', '--limit'])
  assert.equal(cap.limit.kw, 126.316)
  assert.equal(cap.limit.binding, 'voltage')
  assert.equal(json(['--limit'], 3).limit, null)
  assert.match(run(['--limit', '--format', 'csv'], 3), /UNSUPPORTED,B3,,,/)
})

test('CSV is branch-granular with numeric signed power and spreadsheet-safe ID fields', () => {
  const records = run(['--format', 'csv']).trim().split('\r\n')
  assert.equal(records.length, 1 + 24 * 4)
  const keys = records[0].split(',')
  for (const row of records.slice(1)) assert.equal(row.split(',').length, keys.length)
  const testCase: Experiment = JSON.parse(studio)
  testCase.grid.batteryNode = testCase.grid.nodes[0].id = '=site,"A"'
  Object.assign(testCase.timeline.segments[0], {
    load: 0,
    pv: 15,
    availablePv: 15,
    charge: 0,
    discharge: 0,
  })
  const text = run(['-', '--at', '00:00', '--format', 'csv'], 0, JSON.stringify(testCase))
  assert.equal(text.trim().split('\r\n').length, 2)
  assert.ok(text.includes(`"'=site,""A"""`))
  assert.match(text, /,-15(?:\.0*)?,/)
})

test('unresolved rows stay visible in JSON and CSV, with status 2 limited to the requested scope', () => {
  const testCase: Experiment = JSON.parse(studio)
  Object.assign(testCase.grid.nodes[0], { rOhm: 0.1, xOhm: 0 })
  Object.assign(testCase.timeline.segments[0], { load: 1600, pv: 0, charge: 0, discharge: 0 })
  const input = JSON.stringify(testCase)
  const report = json(['-'], 2, input)
  assert.equal(report.summary.failedMinutes, 60)
  assert.equal(report.summary.sourceKWh, null)
  assert.equal(report.summary.lossKWh, null)
  assert.equal(report.rows[0].flow, null)
  assert.deepEqual(report.rows[0].failure, [400])
  const csv = run(['-', '--at', '00:00', '--format', 'csv'], 2, input)
  assert.match(csv, /NON_CONVERGENCE,,,,/)
  assert.doesNotMatch(csv, /IN_RANGE/)
  assert.equal(json(['-', '--at', '01:00'], 0, input).rows[0].segment.start, 60)
})

test('CLI rejects ambiguous selections, invalid times and malformed data without echoing JSON', () => {
  for (const args of [
    ['--at', '24:00'],
    ['--at', '12:10:60'],
    ['--at', '7:00'],
    ['--demo', 'other'],
    ['--format', 'html'],
    ['--at', '01:00', '--limit'],
    ['--demo', 'campus', '-'],
    ['--limit', '--limit'],
    ['--unknown'],
    ['--at'],
  ])
    run(args, 1)
  assert.doesNotMatch(run(['-'], 1, '{"private-token": broken}'), /private-token/)
  assert.match(run(['-'], 1, '{"kind":"other"}'), /FeederScope v1/)
})
