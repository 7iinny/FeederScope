import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { compareCSV, csvCell, iterationCSV } from '../src/core/csv.ts'
import { at, readExperiment, runDay } from '../src/core/study.ts'

const example = (name: string) =>
  readExperiment(
    JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url), 'utf8')),
  )
test('export text escapes quotes and spreadsheet formulas, keeping real negative power numeric', () => {
  assert.equal(csvCell('a"b,c'), '"a""b,c"')
  for (const prefix of ['=', '-', '+', '@'])
    assert.equal(csvCell(' ' + prefix + '9'), '"\' ' + prefix + '9"')
  assert.equal(csvCell(-109.65), '-109.65')
  assert.equal(csvCell(undefined), '')
})
test('comparison CSV carries each original sub-hour cutoff at full precision', () => {
  const trials = ['original', 'studio', 'shared'].map((name) => {
    const { grid, timeline } = example(name)
    return { name, grid, day: runDay(grid, timeline) }
  })
  const raw = compareCSV(trials)
  assert.equal(raw.charCodeAt(0), 0xfeff)
  const rows = raw.trim().split('\r\n')
  assert.equal(rows.length, 75)
  assert(rows.every((line) => line.split(',').length === 23))
  const cut = at(trials[0].day, 1077).segment
  const line = rows.find((l) => l.includes(',' + cut.start + ',' + cut.end + ','))!
  assert.equal(Number(line.split(',')[5]) - Number(line.split(',')[4]), cut.end - cut.start)
  assert.equal(line.split(',')[9], '0')
})
test('incomplete observations retain inputs and leave computed fields empty', () => {
  const { grid, timeline } = example('studio')
  grid.nodes[0].rOhm = 100
  const day = runDay(grid, timeline)
  const row = at(day, 1080)
  assert.equal(row.flow, null)
  const record = compareCSV([{ name: 'trial', grid, day }])
    .trim()
    .split('\r\n')[19]
    .split(',')
  assert.deepEqual(record.slice(11, -1), Array(11).fill(''))
  assert.equal(record.at(-1), '0')
  const log = iterationCSV(row, 100).trim().split('\r\n')
  assert.equal(log.length, 1 + row.failure!.length)
  assert.equal(log.at(-1)!.split(',').at(-1), '0')
})
test('storage above the feeder has its own source contribution, separate from receiving-end flow', () => {
  const { grid, timeline } = example('shared')
  grid.batteryNode = 'grid'
  const day = runDay(grid, timeline)
  const row = at(day, 1080)
  assert.equal(row.flow?.nodes[0].receiveKW, 150)
  const data = compareCSV([{ name: 'split', grid, day }])
    .trim()
    .split('\r\n')[19]
    .split(',')
  const net = 150 - row.segment.discharge
  assert(Math.abs(net - 115.41012891453) < 1e-9)
  assert.equal(Number(data[10]), net)
  assert(Math.abs(Number(data[11]) - net - Number(data[12])) < 1e-8)
  assert.equal(data[1], '"grid"')
})
