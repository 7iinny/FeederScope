// Pass the three previous standalone releases in EnergyStorageLab,
// WattShift, PackReplay order. All file handoffs run with networking off.
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { parseFile } from '../src/bridge/index.ts'
import { runDay } from '../src/core/study.ts'
const [oldLab, oldWatt, oldPack] = process.argv.slice(2).map((file) => pathToFileURL(file).href)
assert.ok(
  oldLab && oldWatt && oldPack,
  'Expected EnergyStorageLab 1.3, WattShift 1.1 and PackReplay 1.0 HTML file paths',
)
const browser = await chromium.launch({
  headless: true,
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
})
const env = await browser.newContext({
  serviceWorkers: 'block',
  locale: 'zh-CN',
  viewport: { width: 1536, height: 1000 },
  reducedMotion: 'reduce',
})
env.setDefaultTimeout(12000)
const errors = []
env.on('page', (p) => {
  p.on('pageerror', (e) => errors.push(e.message))
})
const btn = (p, n) => p.getByRole('button', { name: n, exact: typeof n === 'string' })
const dlg = (p) => p.getByRole('dialog')
const site = (name) => pathToFileURL('../' + name + '/release/' + name + '.html').href
async function open(url) {
  const p = await env.newPage()
  await p.goto(url)
  return p
}
async function upload(p, name, text) {
  await dlg(p)
    .locator('input[type=file]')
    .setInputFiles({
      name,
      mimeType: name.endsWith('.json') ? 'application/json' : 'text/csv',
      buffer: Buffer.from(text),
    })
}
async function download(p, a) {
  const [item] = await Promise.all([p.waitForEvent('download'), a.click()])
  try {
    return await fs.readFile(await item.path(), 'utf8')
  } finally {
    await item.delete()
  }
}
async function close(p) {
  await btn(dlg(p), /^关闭/).click()
  await dlg(p).waitFor({ state: 'hidden' })
}
async function wsImport(p, raw) {
  await btn(p, '导入').click()
  await upload(p, 'Study.json', JSON.stringify(raw))
  await btn(p, '确认应用').click()
  await dlg(p).waitFor({ state: 'hidden' })
}
async function wsResult(p) {
  await btn(p, '导出').click()
  return download(p, btn(dlg(p), /完整计算结果/))
}
async function fsImport(p, name, text) {
  await btn(p, '接入数据').click()
  await upload(p, name, text)
  await btn(p, '确认载入').click()
  await dlg(p).waitFor({ state: 'hidden' })
  return fsResult(p)
}
async function fsResult(p) {
  await btn(p, '导出实验').click()
  const text = await download(p, btn(dlg(p), /完整实验 JSON/))
  await close(p)
  return JSON.parse(text)
}
const source = JSON.parse(await fs.readFile('examples/dispatch.json', 'utf8'))
const raw = structuredClone(source.study)
raw.jobs[0].name = '点阵 Δ 机器人 / <测试> 🔋'
raw.jobs[0].id = 'QA-private-973'
raw.jobs[0].memo = 'Hidden metadata token'
raw.comment = 'unknown-private-field'
raw.jobs[0].fixed = 2
raw.objective = 'blended'
const watt = 'WattShift',
  pack = 'PackReplay',
  scope = 'FeederScope'

try {
  env.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('offline HTTP request')
  })

  await env.setOffline(true)
  const labOld = await open(oldLab + '#lab')
  const wsOld = await open(oldWatt)
  const prOld = await open(oldPack)
  const fsNew = await open(site(scope) + '?case=studio&lang=zh')
  await btn(labOld, '导出').click()
  const labDay = await download(labOld, btn(dlg(labOld), /计算结果/))
  const labLoaded = await fsImport(fsNew, 'old.csv', labDay)
  assert.deepEqual(labLoaded.timeline, parseFile(labDay))
  console.log('ESL 1.3 AC hours', labLoaded.timeline.segments.length)
  await btn(labOld, '导出').click()
  const labInput = await download(labOld, btn(dlg(labOld), /可复现实验/))
  const labProfile = await fsImport(fsNew, 'old.json', labInput)
  assert.ok(labProfile.timeline.segments.every((r) => !r.charge && !r.discharge))
  console.log('ESL 1.3 input-only accepted')
  await wsImport(wsOld, raw)
  const oldResult = await wsResult(wsOld)
  const loaded = await fsImport(fsNew, 'result-old.json', oldResult)
  assert.equal(loaded.timeline.context.study.jobs[0].name, raw.jobs[0].name)
  assert.equal(loaded.timeline.context.study.jobs[0].fixed, 2)
  assert.equal(loaded.timeline.context.study.objective, 'blended')
  assert.ok(!JSON.stringify(loaded).includes('unknown-private-field'))
  console.log('WS1.1 custom input → full results → FS, names retained, unknown fields removed')
  await btn(fsNew, '交回 WattShift').click()
  const capped = JSON.parse(await download(fsNew, btn(dlg(fsNew), '下载重排 JSON')))
  await close(fsNew)
  assert.equal(capped.importCaps[0], 126.316)
  await btn(prOld, '导出实验').click()
  const oldArchive = await download(prOld, btn(dlg(prOld), /完整回放 JSON/))
  const clipped = await fsImport(fsNew, 'old-pack.json', oldArchive)
  const actual = runDay(clipped.grid, clipped.timeline)
  const data = JSON.parse(oldArchive)
  assert.equal(
    clipped.timeline.segments.find((r) => r.clipped).start,
    data.result.firstLimit.minute,
  )
  assert.ok(Math.abs(actual.chargeKWh - data.result.totals.actualCharge) < 1e-9)
  assert.ok(Math.abs(actual.dischargeKWh - data.result.totals.actualDischarge) < 1e-9)
  console.log(
    'Old PackReplay 1.0 accurate minute',
    data.result.firstLimit.minute,
    actual.chargeKWh,
    actual.dischargeKWh,
  )
  await close(prOld)

  assert.equal(capped.version, 2)
  assert.equal(capped.jobs[0].id, raw.jobs[0].id)
  assert.equal(capped.jobs[0].name, raw.jobs[0].name)
  assert.ok(!JSON.stringify(capped).includes('Hidden metadata token'))
  await btn(wsOld, '导入').click()
  await upload(wsOld, 'WattShift-feeder.json', JSON.stringify(capped))
  await dlg(wsOld)
    .getByText(/无法读取其他版本/)
    .waitFor()
  assert.ok(await btn(wsOld, '确认应用').isDisabled())
  await close(wsOld)
  assert.deepEqual(JSON.parse(await wsResult(wsOld)), JSON.parse(oldResult))
  const wsNew = await open(site(watt))
  await wsImport(wsNew, capped)
  const output = await wsResult(wsNew)
  const result = JSON.parse(output)
  assert.equal(result.version, 2)
  assert.equal(result.study.jobs[0].name, raw.jobs[0].name)
  assert.ok(result.solution.plans.joint.peak <= capped.importCaps[0] + 1e-8)
  assert.deepEqual(result.study.importCaps, capped.importCaps)
  await btn(wsNew, '导出').click()
  const inputs = JSON.parse(await download(wsNew, btn(dlg(wsNew), /保存实验条件/)))
  assert.equal(inputs.version, 2)
  assert.deepEqual(inputs.importCaps, capped.importCaps)
  console.log(
    'WattShift 1.1 refuses capped v2 and preserves current results; 1.2 applies all hourly kW limits',
  )
  const prNew = await open(site(pack))
  await btn(prNew, '接入数据').click()
  await upload(prNew, 'WattShift-result.json', output)
  await btn(prNew, '载入回放').click()
  await btn(prNew, '导出实验').click()
  const saved = await download(prNew, btn(dlg(prNew), /完整回放 JSON/))
  assert.equal(JSON.parse(saved).version, 2)
  await close(prNew)
  await btn(prNew, '交回 WattShift').click()
  const plan = JSON.parse(await download(prNew, btn(dlg(prNew), '下载重排 JSON')))
  assert.equal(plan.version, 2)
  assert.deepEqual(plan.importCaps, capped.importCaps)
  assert.equal(plan.jobs[0].name, raw.jobs[0].name)
  for (const [file, text] of [
    ['WattShift-result.json', output],
    ['PackReplay.json', saved],
  ]) {
    await btn(prOld, '接入数据').click()
    await upload(prOld, file, text)
    await dlg(prOld).getByRole('alert').waitFor()
    assert.equal(await btn(prOld, '载入回放').count(), 0)
    await close(prOld)
    const toScope = await fsImport(fsNew, file, text)
    assert.deepEqual(toScope.timeline.context.study.importCaps, capped.importCaps)
  }
  console.log('PackReplay 1.0 refuses capped v2; 1.1 preserves limits on archival and re-planning')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
