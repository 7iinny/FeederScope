// Node 24. Run against the portable HTML by default, or pass a Pages URL.
// The browser profile, imported data and downloads are disposable.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { at, runDay } from '../src/core/study.ts'

const arg = process.argv[2]
const base = arg
  ? /^(file|https?):/.test(arg)
    ? new URL(arg)
    : pathToFileURL(arg)
  : new URL('../release/FeederScope.html', import.meta.url)
const offline = base.protocol === 'file:'
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
})
const errors = []
const context = await browser.newContext({
  offline,
  serviceWorkers: 'block',
  acceptDownloads: true,
  reducedMotion: 'reduce',
  locale: 'zh-CN',
  viewport: { width: 1440, height: 1000 },
})
context.setDefaultTimeout(9000)
context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)))
context.on('request', (req) => {
  const u = new URL(req.url())
  if (
    /^https?:/.test(u.protocol) &&
    (offline || u.origin !== base.origin || req.method() !== 'GET')
  )
    errors.push('Unexpected traffic ' + u.pathname)
})
context.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname)
})
const page = await context.newPage()
const item = (s) => page.locator(s)
const text = async (s) => (await item(s).innerText()).trim()
const btn = (name, root = page) =>
  root.getByRole('button', { name, exact: typeof name === 'string' })
const click = (name, root) => btn(name, root).click()
const dialog = page.getByRole('dialog')
const find = (name) => page.getByLabel(name, { exact: true })
const nav = async (id) => {
  await item('nav a[href="#' + id + '"]').click()
  await item('nav a[aria-current="page"][href="#' + id + '"]').waitFor()
}
const go = async (suffix = '') => {
  const result = await page.goto(base.href + '?lang=zh&theme=light' + suffix, {
    waitUntil: 'load',
    timeout: 45000,
  })
  if (!offline) assert(result.ok())
  await item('nav a[aria-current="page"]').waitFor()
  await page.evaluate(() => document.fonts.ready)
  // React mounts the logo after the document load event. Check the decoded
  // image, including on an uncached Pages visit.
  await item('header img').evaluate((img) => img.decode())
  assert(await item('header img').evaluate((img) => img.complete && img.naturalWidth > 0))
}
const escape = async () => {
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
}
const load = async (data) => {
  await item('input[type=file]').setInputFiles({
    name: 'trial.json',
    mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  })
}
const save = async (name, file, root = dialog) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), click(name, root)])
  try {
    assert.equal(dl.suggestedFilename(), file)
    return await readFile(await dl.path(), 'utf8')
  } finally {
    await dl.delete()
  }
}
const current = () => item('.bus-choose').inputValue()
const countRows = (csv) => csv.trim().split(/\r?\n/).length - 1
const expected = JSON.parse(
  await readFile(new URL('../examples/campus.json', import.meta.url), 'utf8'),
)
const baseDay = runDay(expected.grid, expected.timeline)
const v = (id) =>
  at(baseDay, 660)
    .flow.nodes.find((b) => b.id === id)
    .voltageV.toFixed(2)

async function dashboard() {
  await go()
  assert.equal(await current(), 'B3')
  assert.equal(await text('[data-testid=voltage]'), v('B3'))
  assert.equal(await text('.transport output'), '11:00:00')
  assert.match(await text('.balance-panel'), /7\.83/)
  assert.equal(await item('.grid-scene [data-bus]').count(), 5)
  await item('[data-bus="B2"]').click()
  assert.equal(await text('[data-testid=voltage]'), v('B2'))
  await click('计算详情')
  assert.match(await dialog.innerText(), /-109\.655/)
  await escape()
  await page.waitForFunction(() => document.activeElement?.textContent.includes('计算详情'))
  await click('首个异常')
  assert.equal(await current(), 'B3')
  assert.equal(await text('.transport output'), '00:00:00')
  await click('下一时段')
  assert.equal(await text('.transport output'), '01:00:00')
  await click('上一时段')
  await click('电流')
  assert.match(await text('.track-list'), / A/)
  await click('损耗')
  assert.match(await text('.track-list'), /kW/)
  await click('电压')
  await click('放大 2 小时')
  assert.match(await item('.profile svg').textContent(), /02:00/)
  await click('返回全天')
  await item('.profile svg').click({ position: { x: 365, y: 110 } })
  assert.notEqual(await text('.transport output'), '00:00:00')
  await item('.speed').click()
  assert.equal(await text('.speed'), '2×')
  const old = await text('.transport output')
  await click('播放')
  await page.waitForFunction(
    (value) => document.querySelector('.transport output').value !== value,
    old,
  )
  await click('暂停')
  await click('接线')
  await item('.map-flat').waitFor()
  await item('[data-bus="B4"]').press('Enter')
  assert.equal(await current(), 'B4')
  await click('立体')
  await click('暂停流动')
  assert.equal(await item('.charge-stream').count(), 0)
  await click('显示流动')
  await click('放大配电网络')
  assert.equal(
    await page.evaluate(() => {
      const xs = [...document.querySelectorAll('[id]')].map((x) => x.id)
      return xs.length - new Set(xs).size
    }),
    0,
  )
  await dialog.locator('[data-bus="B1"]').click()
  await escape()
  assert.equal(await current(), 'B1')
  await click('重置算例')
  await click('交回 WattShift')
  assert.match(await text('dialog .warning'), /单一购电上限/)
  await click('以单支路复算')
  assert.equal(await text('[data-testid=cap]'), '126.316 kW')
  assert(await dialog.evaluate((d) => d.contains(document.activeElement)))
  const study = JSON.parse(await save('下载重排 JSON', 'WattShift-feeder.json'))
  assert.equal(study.version, 2)
  assert.deepEqual(study.importCaps, Array(24).fill(126.316))
  await escape()
  await page.waitForFunction(() => document.activeElement?.textContent.includes('交回 WattShift'))
  assert.equal(await text('.case-select span'), '重排后')
  await page.keyboard.press('Control+z')
  assert.equal(await current(), 'B3')
  await page.keyboard.press('Control+Shift+z')
  assert.equal(await current(), 'B1')
  console.log('PASS dashboard · diagram, voltage, playback, event, cap file and undo history')
}

async function editor() {
  await go()
  await nav('network')
  await item('.drag-battery').dragTo(item('[data-bus="B2"]'))
  assert.equal(await find('储能接入点').inputValue(), 'B2')
  await click('新增下游节点')
  assert.equal(await item('.bus-pills button').count(), 5)
  assert.equal(await page.getByRole('combobox', { name: '上游节点' }).inputValue(), 'B3')
  await page.getByRole('combobox', { name: '上游节点' }).selectOption('B1')
  await find('负荷分配').fill('12.5')
  await find('光伏分配').fill('10')
  await find('负荷功率因数').fill('0.2')
  assert(await btn('应用并回放').isDisabled())
  page.once('dialog', (d) => d.dismiss())
  await item('nav a[href="#flow"]').click()
  assert.equal(await text('h1'), '网络编辑')
  await find('负荷功率因数').fill('0.96')
  await click('应用并回放')
  assert.equal(await current(), 'B5')
  assert.equal(await text('.case-select span'), '自定义网架')
  await click('导出实验')
  const draft = JSON.parse(await save(/^完整实验 JSON/, 'FeederScope.json'))
  await escape()
  assert.equal(draft.grid.batteryNode, 'B2')
  assert.equal(draft.grid.nodes[4].parent, 'B1')
  for (const key of ['pvShare', 'loadShare'])
    assert(Math.abs(draft.grid.nodes.reduce((s, n) => s + n[key], 0) - 1) < 1e-8)
  await click('编辑线路')
  await click('移除此节点并合并负荷')
  assert.equal(await item('.bus-pills button').count(), 4)
  await click('应用并回放')
  await click('撤销')
  assert.equal(await current(), 'B5')
  await click('重做')
  assert.equal(await current(), 'B1')
  await nav('network')
  await click('单线园区')
  await find('载流上限').fill('230.3')
  await click('应用并回放')
  await item('.transport input').fill(String(18 * 3600))
  await click('计算详情')
  assert.match(await dialog.innerText(), /230\.3362\d+ \/ 230\.3 A/)
  await escape()
  await nav('network')
  await find('每相电阻').fill('100')
  await click('应用并回放')
  assert.equal(await text('[data-testid=voltage]'), '—')
  assert.match(await text('.totals'), /未收敛/)
  await click('导出实验')
  const report = await save(/^实验报告 HTML/, 'FeederScope-report.html')
  assert.match(report, /全天线损 — kWh/)
  await escape()
  console.log(
    'PASS editor · drag storage, branch editing, invalid ranges, draft guard, unrounded overload and non-convergence',
  )
}

async function ledger() {
  await go('&case=original&at=01:10:39')
  await click('下一时段')
  assert.equal(await text('.transport output'), '01:10:39.219')
  assert.match(await text('.balance-panel'), /储能待机/)
  await nav('ledger')
  assert.equal(await item('[data-testid=ledger] tbody tr').count(), 26)
  await click('最低电压', item('.heat'))
  await item('[data-slot="17"]').click()
  assert.match(await text('.heat-detail'), /17:55:19\.633/)
  assert.match(await text('.heat-detail'), /4 分钟 40 秒/)
  await item('[data-slot="17"]').press('ArrowRight')
  assert.match(await text('.heat-detail'), /18:00 – 19:00/)
  await item('[data-slot="18"]').press('ArrowLeft')
  await click('回放这段')
  assert.equal(await text('.transport output'), '17:55:19.633')
  await click('下一时段')
  assert.equal(await text('.transport output'), '18:00:00')
  await nav('ledger')
  await click(/^仅看异常/)
  assert.equal(await item('[data-testid=ledger] tbody tr').count(), 3)
  await item('[data-testid=ledger] tbody tr').first().locator('td:first-child button').click()
  assert.match(await text('.ledger-head .note'), /17:55:19\.633/)
  await item('[data-testid=ledger] tbody tr').first().locator('td:last-child button').click()
  assert.equal(await text('.transport output'), '17:55:19.633')
  console.log(
    'PASS ledger · original cut times, issue filter and per-hour extremes at sub-hour boundaries',
  )
}

async function labs() {
  await go('&lab=split#experiments')
  assert.match(await text('.sample-read[aria-pressed=true]'), /381\.82/)
  const daily = item('tbody tr')
  assert.equal(await daily.count(), 3)
  assert.match(await daily.last().innerText(), /381\.06.*21:00.*60\.29.*120\.00/)
  assert.equal(countRows(await save('对照数据 CSV', 'FeederScope-split.csv', page)), 74)
  await item('.lab-controls select').selectOption('grid')
  for (const tr of await daily.all()) assert.match(await tr.innerText(), /64\.03.*150\.00/)
  await item('.lab-controls select').selectOption('B1')
  await click('在工作台打开此组')
  assert.equal(await text('.case-select span'), '分三小时放电')
  await click('最低电压', item('.transport'))
  assert.equal(await text('.transport output'), '21:00:00')
  await go('&lab=site#experiments')
  assert.equal(await item('.site-choices button').count(), 5)
  await item('[data-bus=grid]').click()
  assert.equal(await item('[data-bus=grid]').getAttribute('aria-pressed'), 'true')
  assert.equal(countRows(await save('对照数据 CSV', 'FeederScope-site.csv', page)), 120)
  await click('应用接入位置')
  assert.match(await item('[data-bus=grid]').getAttribute('aria-label'), /储能接入点/)
  await click('重置算例')
  await nav('experiments')
  await click(/^工况扰动/)
  assert.match(await text('.impact tbody'), /B4.*382\.23.*374\.83.*电压偏低/)
  assert.equal(countRows(await save('对照数据 CSV', 'FeederScope-shock.csv', page)), 48)
  await item('#lab-time').fill('0')
  await click(/^首个新增越限/)
  assert.match(await text('.impact h2'), /11:00/)
  await click('查看扰动回放')
  await click('交回 WattShift')
  assert.match(await text('dialog .warning'), /没有可复核的联合计划/)
  await escape()
  await go('&lab=solver&at=15:00#experiments')
  const scale = find('线路阻抗比例')
  await scale.fill('')
  await scale.pressSequentially('500')
  assert.equal(await scale.inputValue(), '500')
  assert.equal(await item('.iterations>div').count(), 256)
  assert.match(await text('.warning'), /未收敛/)
  assert.equal(countRows(await save('迭代记录 CSV', 'FeederScope-sweeps.csv', page)), 256)
  await scale.fill('1')
  assert.equal(await scale.getAttribute('aria-invalid'), 'true')
  await scale.fill('100')
  assert.equal(await item('.warning').count(), 0)
  await nav('guide')
  assert.equal(await item('article.lesson').count(), 6)
  await item('article.lesson button').nth(3).click()
  assert.match(await text('.lab-tabs [aria-pressed=true]'), /同价调度/)
  console.log(
    'PASS experiments · equal-cost comparison, siting, disturbance, residuals, four CSV files, guide links',
  )
}

async function files() {
  await go()
  await click('导出实验')
  const archive = JSON.parse(await save(/^完整实验 JSON/, 'FeederScope.json'))
  const ledger = await save(/^时段账本 CSV/, 'FeederScope-ledger.csv')
  const branches = await save(/^支路明细 CSV/, 'FeederScope-lines.csv')
  assert.deepEqual(archive.grid, expected.grid)
  assert.deepEqual(archive.timeline.segments, expected.timeline.segments)
  assert.equal(countRows(ledger), 24)
  assert.equal(countRows(branches), 96)
  assert.equal(
    Number(
      branches
        .split(/\r?\n/)
        .find((x) => x.startsWith('660,720,"B1","B2",'))
        .split(',')[4],
    ).toFixed(2),
    v('B2'),
  )
  assert.match(ledger, /source_kw/)
  await escape()
  // Loading is a two-phase change. Failed input and Cancel leave the active grid alone.
  await click('接入数据')
  await load('{broken')
  assert.match(await dialog.innerText(), /JSON 格式不正确/)
  const invalid = structuredClone(archive)
  invalid.grid.nodes[0].parent = 'B4'
  await load(invalid)
  await page
    .getByRole('alert')
    .filter({ hasText: /环路|无法从/ })
    .waitFor()
  await load(archive)
  await btn('取消', dialog).waitFor()
  assert.equal(await page.getByTestId('preview-grid').count(), 0)
  await click('取消')
  await click('接入数据')
  // Feeding an internal plan into the raw import must fail. A public
  // WattShift joint result is the corresponding interchange envelope.
  await load(archive.timeline.context)
  await dialog
    .getByRole('alert')
    .filter({ hasText: /WattShift-result/ })
    .waitFor()
  const { study, starts, hours, cost } = archive.timeline.context
  await load({
    version: 1,
    study,
    solution: { plans: { joint: { starts, cost, simulation: { rows: hours } } } },
  })
  const grids = page.getByTestId('preview-grid')
  await grids.selectOption('studio')
  assert.match(await dialog.innerText(), /375\.98317 V/)
  await grids.selectOption('current')
  assert.match(await dialog.innerText(), /370\.91755 V/)
  await click('取消')
  assert.equal(await text('.case-select span'), '光储算力园区')
  await click('接入数据')
  archive.timeline.label = 'Trial <em>untrusted</em> & "test"'
  await load(archive)
  await click('确认载入')
  assert.equal(await current(), 'B3')
  assert.equal(await text('[data-testid=voltage]'), v('B3'))
  await click('导出实验')
  const html = await save(/^实验报告 HTML/, 'FeederScope-report.html')
  assert(!/<script|<em>untrusted/i.test(html))
  assert.match(html, /&lt;em&gt;untrusted&lt;\/em&gt; &amp; &quot;test&quot;/)
  const print = await context.newPage()
  await print.setContent(html)
  assert.equal(await print.locator('table').count(), 2)
  assert.match(await print.locator('body').innerText(), /116\.799/)
  assert((await print.pdf({ preferCSSPageSize: true })).byteLength > 10000)
  await print.close()
  await escape()
  const huge = JSON.parse(
    await readFile(new URL('../examples/studio.json', import.meta.url), 'utf8'),
  )
  Object.assign(huge.grid, { voltageV: 35000 })
  Object.assign(huge.grid.nodes[0], { rOhm: 0, xOhm: 0, limitA: 100000 })
  huge.timeline.segments[11].load = 7_000_000
  await click('接入数据')
  await load(huge)
  await click('确认载入')
  await nav('experiments')
  await click(/^工况扰动/)
  await item('.lab-layout select').first().selectOption('load')
  assert(await btn('查看扰动回放').isDisabled())
  assert.match(await text('.warning'), /10⁷ kW/)
  await item('.lab-layout select').first().selectOption('battery')
  assert(await btn('查看扰动回放').isEnabled())
  console.log(
    'PASS files · JSON round trip, malformed and cyclic data, CSV, report escaping/print, stress limits',
  )
}

async function mobile() {
  const mobile = await browser.newContext({
    offline,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  })
  mobile.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  const p = await mobile.newPage()
  await p.goto(base.href + '?lang=zh&theme=light', { timeout: 45000 })
  await p.locator('[data-bus=B4]').tap()
  assert.equal(await p.locator('.bus-choose').inputValue(), 'B4')
  await btn('切换主题', p).tap()
  await p.locator('header .lang').tap()
  await p.locator('html.dark[lang=en]').waitFor()
  await p.locator('nav a[href="#ledger"]').tap()
  await p.locator('[data-slot="83"]').tap()
  await btn('Inspect interval', p).tap()
  assert.equal(await p.locator('.bus-choose').inputValue(), 'B4')
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await mobile.close()
  console.log('PASS touch · language, theme, node, heatmap, replay')
}

try {
  await dashboard()
  await editor()
  await ledger()
  await labs()
  await files()
  await mobile()
  assert.deepEqual(errors, [])
  console.log('FeederScope browser checks passed · ' + (offline ? 'offline HTML' : 'hosted site'))
} finally {
  if (errors.length) console.error(errors)
  await context.close()
  await browser.close()
}
