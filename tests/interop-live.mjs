// Node 24 + Playwright. Local mode builds all four sibling repositories in
// memory, and serves only those files on an intercepted same-origin URL.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { parseFile, validateContext } from '../src/bridge/index.ts'
import { importLimit, readExperiment, runDay } from '../src/core/study.ts'

const args = process.argv.slice(2)
const offline = args.includes('--offline'),
  local = args.includes('--local')
const base = new URL(args.find((a) => !a.startsWith('--')) ?? 'https://7iinny.github.io/')
const projects = ['EnergyStorageLab', 'WattShift', 'PackReplay', 'FeederScope']
const [lab, ws, replay, scope] = projects
function site(id, suffix = '') {
  const path = offline
    ? new URL('../../' + id + '/release/' + id + '.html', import.meta.url)
    : new URL('/' + id + '/', base)
  return path.href + suffix
}
const studio = site(scope, '?case=studio&lang=zh')
const errors = []
async function serve(context) {
  const { build } = await import('vite')
  const files = new Map()
  for (const id of projects) {
    const root = fileURLToPath(new URL('../../' + id + '/', import.meta.url))
    const prefix = '/' + id + '/'
    const bundles = await build({
      root,
      base: './',
      configFile: false,
      logLevel: 'error',
      build: { write: false },
    })
    for (const bundle of [bundles].flat()) {
      for (const asset of bundle.output) {
        const contentType = asset.fileName.endsWith('.html')
          ? 'text/html;charset=utf-8'
          : asset.fileName.endsWith('.css')
            ? 'text/css'
            : asset.fileName.endsWith('.woff2')
              ? 'font/woff2'
              : asset.fileName.endsWith('.svg')
                ? 'image/svg+xml'
                : 'text/javascript'
        files.set(prefix + asset.fileName, {
          contentType,
          body: asset.type === 'chunk' ? asset.code : Buffer.from(asset.source),
        })
      }
    }
    files.set(prefix, files.get(prefix + 'index.html'))
    files.set(prefix + 'mark.svg', {
      contentType: 'image/svg+xml',
      body: await readFile(root + 'public/mark.svg'),
    })
  }
  await context.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url())
    const file = files.get(url.pathname)
    if (url.origin !== base.origin || req.method() !== 'GET' || !file) {
      errors.push('Unexpected request ' + url.pathname)
      return route.abort()
    }
    return route.fulfill(file)
  })
}

const browser = await chromium.launch({
  headless: true,
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
})
const context = await browser.newContext({
  offline,
  viewport: { width: 1440, height: 980 },
  locale: 'zh-CN',
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
context.setDefaultTimeout(local || offline ? 12_000 : 35_000)
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
if (offline)
  context.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Offline network request')
  })
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })
const dialog = (page) => page.getByRole('dialog')
async function open(url) {
  const page = await context.newPage()
  await page.goto(url)
  return page
}
async function popup(page, action, url) {
  const [child] = await Promise.all([page.waitForEvent('popup'), action.click()])
  await child.waitForURL(url)
  return child
}
async function download(page, action, name) {
  const [item] = await Promise.all([page.waitForEvent('download'), action.click()])
  try {
    if (name) assert.equal(item.suggestedFilename(), name)
    return await readFile(await item.path(), 'utf8')
  } finally {
    await item.delete()
  }
}
async function upload(page, name, content) {
  await dialog(page)
    .locator('input[type=file]')
    .setInputFiles({
      name,
      mimeType: name.endsWith('.json') ? 'application/json' : 'text/csv',
      buffer: Buffer.from(content),
    })
}
async function closeDialog(page) {
  await button(dialog(page), '关闭').click()
  await dialog(page).waitFor({ state: 'hidden' })
}
async function saveScope(page) {
  await button(page, '导出实验').click()
  const text = await download(page, button(dialog(page), /完整实验 JSON/), 'FeederScope.json')
  await closeDialog(page)
  const run = readExperiment(JSON.parse(text))
  run.timeline = validateContext(run.timeline)
  return run
}
async function acceptScope(page, source) {
  await button(dialog(page), '确认载入').waitFor()
  assert.match(await dialog(page).innerText(), source)
  await button(dialog(page), '确认载入').click()
  await dialog(page).waitFor({ state: 'hidden' })
  return saveScope(page)
}
async function applyLimit(page) {
  await page.getByText('预览 FeederScope 调度条件').waitFor()
  const peek = dialog(page).getByTestId('import-caps')
  assert.match(await peek.innerText(), /126\.316/)
  await peek.locator('summary').click()
  assert.equal(await peek.locator('details span').count(), 24)
  await button(page, '确认应用').click()
  await dialog(page).waitFor({ state: 'hidden' })
  const limits = page.getByTestId('import-caps')
  assert.match(await limits.innerText(), /已满足 24 个上限/)
  await page.getByTestId('plan').selectOption('immediate')
  assert.match(await limits.innerText(), /当前为未限额对照/)
  await page.getByTestId('plan').selectOption('joint')
  await button(page, '导出').click()
  const text = await download(page, button(dialog(page), /完整计算结果/), 'WattShift-result.json')
  const { version, study, solution } = JSON.parse(text)
  assert.equal(version, 2)
  assert.deepEqual(study.importCaps, Array(24).fill(126.316))
  assert.equal(study.packReplay.groups[16].capacityAh, 270)
  assert.equal(solution.feasible, 170)
  assert.ok(Math.abs(solution.plans.joint.peak - 126.316) < 1e-7)
  assert.equal(solution.plans.joint.importCapsApplied, true)
  assert.equal(solution.plans.immediate.importCapsApplied, false)
  const timeline = parseFile(text)
  assert.ok(
    timeline.segments.every(
      (s, i) => s.load - s.pv + s.charge - s.discharge <= study.importCaps[i] + 1e-8,
    ),
  )
  return text
}
function anonymous(study) {
  assert.ok(
    study.jobs.every((job, i) => job.id === 'job-' + (i + 1) && job.name === 'Job ' + (i + 1)),
  )
}
async function handoff(page) {
  await button(page, '交回 WattShift').click()
  assert.match(await page.getByTestId('cap').innerText(), /126\.316/)
  return download(page, button(dialog(page), '下载重排 JSON'), 'WattShift-feeder.json')
}
async function checkRoundTrip() {
  const page = await open(studio)
  const before = await saveScope(page)
  assert.equal(importLimit(before.grid).kw, 126.316)
  assert.ok(runDay(before.grid, before.timeline).flaggedMinutes > 0)
  const input = JSON.parse(await handoff(page))
  assert.equal(input.version, 2)
  assert.deepEqual(input.jobs, before.timeline.context.study.jobs)
  const watt = await popup(page, button(dialog(page), '发送到 WattShift'), site(ws))
  const text = await applyLimit(watt)
  anonymous(JSON.parse(text).study)
  await button(watt, '导出').click()
  await button(dialog(watt), /发送到 FeederScope/).click()
  const after = await acceptScope(page, /WattShift/)
  assert.deepEqual(after.timeline, parseFile(text))
  assert.deepEqual(after.grid, before.grid)
  const day = runDay(after.grid, after.timeline)
  assert.equal(day.flaggedMinutes, 0)
  assert.equal(day.failedMinutes, 0)
  assert.ok(day.lowest.value >= 380)
  // Carry ceilings through the third site and recheck the actual pack.
  const pack = await popup(watt, button(dialog(watt), /发送到 PackReplay/), site(replay))
  await button(pack, '载入回放').waitFor()
  assert.match(await dialog(pack).innerText(), /净购电上限/)
  await button(pack, '载入回放').click()
  assert.equal(await pack.getByTestId('first-limit').innerText(), '全天可执行')
  await button(pack, '导出实验').click()
  const delivered = await popup(pack, button(dialog(pack), /发送到 FeederScope/), site(scope))
  // A return from the third tab may open a fresh first-run network.
  // Choose the originating line at preview without replacing the replay.
  const gridChoice = delivered.getByTestId('preview-grid')
  await gridChoice.selectOption('studio')
  assert.match(await dialog(delivered).innerText(), /380\.00012 V/)
  const saved = await acceptScope(delivered, /PackReplay/)
  assert.deepEqual(saved.grid, before.grid)
  const verified = runDay(saved.grid, saved.timeline)
  assert.equal(verified.flaggedMinutes + verified.failedMinutes, 0)
  assert.ok(verified.lowest.value >= 380)
  assert.equal(saved.timeline.segments.length, 24)
  assert.deepEqual(saved.timeline.context.study.importCaps, input.importCaps)
  assert.deepEqual(saved.timeline.segments, after.timeline.segments)
  await button(delivered, '交回 WattShift').click()
  assert.equal(await button(dialog(delivered), '发送到 WattShift').count(), 1)
  assert.match(await dialog(delivered).innerText(), /较小值/)
  await Promise.all([delivered.close(), pack.close(), watt.close(), page.close()])
  console.log(
    'FeederScope → WattShift → FeederScope / PackReplay · 150 → 126.316 kW, no flagged minutes or cutoffs',
  )
}
async function checkSources() {
  const page = await open(studio)
  for (const name of [lab, ws, replay]) {
    await button(page, '接入数据').click()
    const peer = await popup(
      page,
      button(dialog(page), new RegExp(name)),
      site(name, name === lab ? '#lab' : ''),
    )
    await button(peer, name === replay ? '导出实验' : '导出').click()
    await button(dialog(peer), /发送到 FeederScope/).click()
    await button(page, '确认载入').waitFor()
    if (name === lab) {
      await button(page, '取消').click()
      assert.equal((await saveScope(page)).timeline.source, 'demo')
      await button(dialog(peer), /发送到 FeederScope/).click()
    }
    if (name === replay) assert.match(await dialog(page).innerText(), /01:10:39/)
    const run = await acceptScope(page, new RegExp(name))
    if (name === lab) {
      assert.equal(run.timeline.source, 'lab')
      assert.ok(run.timeline.segments.some((row) => row.charge > 0))
      assert.equal(run.timeline.context, undefined)
    } else {
      anonymous(run.timeline.context.study)
      assert.equal(run.timeline.source, name === ws ? 'wattshift' : 'packreplay')
      assert.equal(run.timeline.segments.length, name === ws ? 24 : 26)
    }
    await peer.close()
  }
  await page.close()
  console.log(
    'Three source tabs · preview/cancel/confirm, anonymous schedules, true PackReplay cutoff minute',
  )
}
async function checkFiles() {
  const page = await open(studio)
  const watt = await open(site(ws))
  const laboratory = await open(site(lab, '#lab'))
  const pack = await open(site(replay))
  // Exercise offline actions even in the hosted run, after all pages loaded.
  await context.setOffline(true)
  try {
    const study = await handoff(page)
    await closeDialog(page)
    await button(watt, '导入').click()
    await upload(watt, 'WattShift-feeder.json', study)
    const plan = await applyLimit(watt)
    assert.deepEqual(JSON.parse(plan).study.jobs, JSON.parse(study).jobs)
    await button(laboratory, '导出').click()
    const csv = await download(laboratory, button(dialog(laboratory), /计算结果/))
    await button(laboratory, '导出').click()
    const json = await download(
      laboratory,
      button(dialog(laboratory), /可复现实验/),
      'energy-storage-lab.json',
    )
    await button(pack, '导出实验').click()
    const archive = await download(pack, button(dialog(pack), /完整回放 JSON/), 'PackReplay.json')
    for (const [name, text, pattern] of [
      ['profile.json', json, /EnergyStorageLab/],
      ['day.csv', csv, /EnergyStorageLab/],
      ['PackReplay.json', archive, /PackReplay/],
      ['WattShift-result.json', plan, /WattShift/],
    ]) {
      await button(page, '接入数据').click()
      if (offline) assert.ok(await button(dialog(page), /EnergyStorageLab/).isDisabled())
      await upload(page, name, text)
      const saved = await acceptScope(page, pattern)
      assert.deepEqual(saved.timeline, parseFile(text))
      if (name === 'day.csv') assert.ok(saved.timeline.segments.some((row) => row.discharge > 0))
    }
    const prior = await saveScope(page)
    const invalid = structuredClone(prior)
    invalid.timeline.context.hours[1].charge += 1
    await button(page, '接入数据').click()
    await upload(page, 'invalid.json', JSON.stringify(invalid))
    await dialog(page).getByRole('alert').waitFor()
    assert.equal(await button(dialog(page), '确认载入').count(), 0)
    await closeDialog(page)
    assert.deepEqual(await saveScope(page), prior)
    // A failed solve is not a replacement study.
    const bad = JSON.parse(study)
    bad.importCaps.fill(0)
    await button(watt, '导入').click()
    await upload(watt, 'infeasible.json', JSON.stringify(bad))
    await button(watt, '确认应用').click()
    await dialog(watt)
      .getByText(/没有排程能满足/)
      .waitFor()
    await closeDialog(watt)
    assert.match(await watt.getByTestId('import-caps').innerText(), /126\.316/)
    console.log(
      'Offline files · load-only inputs, detailed AC CSV, full result, replay, rejected edits, failed-solve rollback',
    )
  } finally {
    await context.setOffline(offline)
    await Promise.all([page.close(), watt.close(), laboratory.close(), pack.close()])
  }
}

try {
  if (local && !offline) await serve(context)
  if (!offline) {
    await checkRoundTrip()
    await checkSources()
  }
  await checkFiles()
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
