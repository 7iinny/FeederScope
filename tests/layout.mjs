// Node 24 + Playwright. Exercise the real UI in fresh, nonpersistent browser contexts.
// Usage: node tests/layout.mjs [URL or path to FeederScope.html]
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const target = process.argv[2] ?? new URL('../release/FeederScope.html', import.meta.url).href
const base = /^(https?|file):/i.test(target) ? new URL(target) : pathToFileURL(target)
const widths = [320, 390, 600, 768, 912, 1024, 1280, 1440]
const viewport = (width) => ({ width, height: width === 320 ? 568 : width <= 600 ? 812 : 900 })
const errors = []
const defects = new Map()
let checks = 0,
  tables = 0,
  maps = 0,
  labels = 0

// Full 32-bus import in memory. Eight four-hop paths exercise both scroll directions.
const dense = JSON.parse(readFileSync(new URL('../examples/studio.json', import.meta.url), 'utf8'))
dense.timeline.label = '32 buses'
dense.grid.batteryNode = 'N32'
dense.grid.nodes = Array.from({ length: 32 }, (_, i) => ({
  id: 'N' + (i + 1),
  parent: i < 8 ? 'grid' : 'N' + (i - 7),
  rOhm: 0.02,
  xOhm: 0.008,
  limitA: 160,
  pf: 0.98,
  loadShare: 1 / 32,
  pvShare: 1 / 32,
}))
// Two leaves intentionally have very wide names. The diagram may abbreviate
// them, but selection and drill-down must retain the full, unambiguous IDs.
const wideLeaves = ['W'.repeat(16), '配网教学三十一号变电站末端配电箱']
for (const [i, id] of wideLeaves.entries()) dense.grid.nodes[29 + i].id = id

// Run in the page after React, local fonts and responsive SVGs have settled.
async function measure({ lang, theme, width }) {
  await document.fonts.ready
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const root = document.documentElement
  const dialog = document.querySelector('dialog[open]')
  const scope = dialog ?? document.body
  const visible = (el) =>
    el instanceof Element && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0
  const all = (selector) => [...scope.querySelectorAll(selector)].filter(visible)
  const box = (el) => el.getBoundingClientRect()
  const describe = (el) => (el.classList.length ? '.' + [...el.classList].join('.') : el.localName)
  const issues = new Map()
  const tol = 2 // CSS pixels for font ascenders and grid rounding.
  const issue = (message, n = 0) =>
    issues.set(message, Math.max(issues.get(message) ?? 0, Math.ceil(n)))
  const overflow = (el, n = el.scrollWidth - el.clientWidth) => {
    if (el.clientWidth > 0 && n > tol) issue(describe(el) + ' horizontal clipping', n)
  }
  const outside = (a, b) => Math.max(b.left - a.left, a.right - b.right)
  const leak = (a, b) => Math.max(outside(a, b), b.top - a.top, a.bottom - b.bottom)
  const overlap = (a, b) =>
    Math.min(
      Math.min(a.right, b.right) - Math.max(a.left, b.left),
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
    )
  function collisions(elements, caption) {
    const rects = elements.map(box)
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const n = overlap(rects[i], rects[j])
        if (n > tol)
          issue(
            caption +
              ' overlap: ' +
              [elements[i], elements[j]]
                .map((el) => (el.localName === 'text' ? el.textContent : describe(el)))
                .join(' / '),
            n,
          )
      }
  }
  if (
    width !== innerWidth ||
    !root.lang.startsWith(lang) ||
    root.classList.contains('dark') !== (theme === 'dark')
  )
    issue('viewport, language or theme mismatch')
  if (!dialog) {
    overflow(root)
    if (all('nav a').length !== 5 || all('nav a[aria-current="page"]').length !== 1)
      issue('navigation is missing a page or current indicator')
  } else {
    const n = leak(box(dialog), { left: 0, right: innerWidth, top: 0, bottom: innerHeight })
    if (n > tol) issue('dialog outside viewport', n)
    if (!dialog.contains(document.activeElement)) issue('keyboard focus escaped modal')
    overflow(dialog)
  }

  // Wide tables, wiring diagrams, code and iteration histories may scroll locally.
  // Request their actual far edge, check reachability, then restore the reading position.
  let tables = 0,
    maps = 0,
    labels = 0
  const holders = all('.scroll,.map-area,pre,.iterations,.modal-body,.site-choices,.bus-pills,nav')
  if (dialog) holders.push(dialog)
  for (const el of holders) {
    const style = getComputedStyle(el)
    for (const axis of ['X', 'Y']) {
      const horizontal = axis === 'X'
      const extent = horizontal
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight
      if (extent <= tol) continue
      const mode = horizontal ? style.overflowX : style.overflowY
      if (mode === 'visible') continue // outer panel and document checked separately
      if (mode !== 'auto' && mode !== 'scroll') {
        issue(describe(el) + ' inaccessible ' + axis + ' edge', extent)
        continue
      }
      if (el.tabIndex < 0 && !el.querySelector('button:not(:disabled),a[href],[tabindex="0"]'))
        issue(describe(el) + ' scroll area has no keyboard target')
      const prop = horizontal ? 'scrollLeft' : 'scrollTop'
      const old = el[prop]
      el[prop] = extent
      if (extent - el[prop] > tol)
        issue(describe(el) + ' unreachable ' + axis + ' edge', extent - el[prop])
      if (horizontal && el.querySelector('table')) tables++
      if (el.matches('.map-area')) maps++
      el[prop] = old
    }
  }
  const boxes = [
    '.header-content',
    '.wordmark',
    '.tools',
    '.action-bar',
    '.action-left',
    '.case-select span',
    '.pair-row strong',
    '.global-actions',
    '.subtitle',
    '.panel',
    '.panel-top',
    '.panel-title',
    '.map-foot',
    '.keys',
    '.node-body',
    '.node-values',
    '.node-values b',
    '.voltage-line',
    '.between',
    '.pair-row',
    '.twin-buttons',
    '.sum-row',
    '.calc-block',
    '.calc-block strong',
    '.graph-body',
    '.track-list',
    '.transport',
    '.buttons',
    '.transport output',
    '.profile',
    '.metrics',
    '.metrics strong',
    '.heat-heading',
    '.heat-caption',
    '.heat-key',
    '.heat-detail',
    '.heat-detail>div',
    '.editor-form',
    '.form-pair',
    '.input-wrap',
    '.field',
    '.bus-value',
    '.move-strip',
    '.editor-apply',
    '.lab-tabs',
    '.lab-lead',
    '.lab-controls',
    '.sample-read',
    '.lab-time',
    '.site-choices',
    '.question',
    '.lesson',
    '.lesson-meta',
    '.guide-title',
    '.two-cols',
    '.modal-top',
    '.modal-body',
    '.menu-list',
    '.facts>div',
    '.identity',
    '.cap-head',
    '.warning',
    '.explain',
    '.note',
    '.badge',
    '.segments',
    '.actions',
    'h1',
    'h2',
    'h3',
    'button',
    'footer',
    'a.btn',
  ].join(',')
  for (const el of all(boxes)) {
    if (!(el instanceof HTMLElement) || el.closest('table,.bus-pills,pre')) continue
    // The GitHub hit area intentionally extends 7px into the page margin. Check
    // each tool against the viewport instead of counting that margin as clipping.
    if (!el.matches('.header-content,.tools')) overflow(el)
    const owner = el.parentElement.closest('.panel,dialog') ?? root
    const n = outside(box(el), box(owner))
    if (n > tol) issue(describe(el) + ' outside ' + describe(owner), n)
  }
  for (const el of all('.tools>*')) {
    const n = outside(box(el), box(root))
    if (n > tol) issue('header control outside viewport', n)
  }
  const groups = [
    'nav',
    '.header-content',
    '.action-bar',
    '.action-left',
    '.actions',
    '.panel-top',
    '.segments',
    '.map-foot',
    '.keys',
    '.node-values',
    '.voltage-line',
    '.meter .ends',
    '.pair-row',
    '.sum-row',
    '.track-list',
    '.transport',
    '.buttons',
    '.metrics',
    '.heat-heading',
    '.heat-caption',
    '.heat-key',
    '.heat-detail',
    '.heat-detail>div',
    '.move-strip',
    '.form-pair',
    '.input-wrap',
    '.lab-tabs',
    '.sample-read',
    '.lab-controls',
    '.lesson-grid',
    '.calc-block',
    '.modal-top',
    '.facts>div',
    '.iterations>div',
    '.between',
  ].join(',')
  for (const el of all(groups)) collisions([...el.children].filter(visible), describe(el))
  collisions(all('.graph-note button,.graph-body .track-list>span'), 'plot controls')
  for (const grid of all('.heat-scroll')) {
    const active = grid.querySelectorAll('.tile[aria-pressed=true][tabindex="0"]')
    if (active.length !== 1 || grid.querySelectorAll('.tile[tabindex="0"]').length !== 1) {
      issue('hourly grid must have exactly one active tab stop')
      continue
    }
    const area = box(grid)
    const corner = box(grid.querySelector('thead th'))
    const limits = {
      left: corner.right,
      top: corner.bottom,
      right: area.left + grid.clientWidth,
      bottom: area.top + grid.clientHeight,
    }
    const delta = leak(box(active[0]), limits)
    if (delta > tol) issue('selected hourly cell hidden by a header or outside grid', delta)
  }
  for (const svg of all('.profile>svg,svg.grid-scene')) {
    const chart = svg.closest('.profile')
    if (chart && Math.abs(svg.viewBox.baseVal.width - chart.clientWidth) > tol)
      issue('chart did not resize', Math.abs(svg.viewBox.baseVal.width - chart.clientWidth))
    if (svg.querySelector('[d*="NaN"],[d*="Infinity"]')) issue('invalid SVG geometry')
    const texts = [...svg.querySelectorAll('text')].filter(visible)
    labels += texts.length
    const title = chart ? 'plot' : 'network'
    collisions(texts, title + ' labels')
    for (const text of texts) {
      if (text.textContent === '!') continue
      const bounds = box(text)
      const bubble = text.parentElement.querySelector(':scope > .bus-box,:scope > .power-tag')
      const delta = Math.max(leak(bounds, box(svg)), bubble ? leak(bounds, box(bubble)) : 0)
      if (delta > tol) issue(title + ' label clipped: ' + text.textContent, delta)
      // A warning icon or a storage badge can cover a name even if the label fits its own box.
      if (bubble)
        for (const icon of bubble.parentElement.querySelectorAll(':scope>g>circle,:scope>g>rect')) {
          const n = overlap(box(icon), bounds)
          if (n > tol) issue('badge over label: ' + text.textContent, n)
        }
    }
    if (!chart) {
      const nodes = [...svg.querySelectorAll('.bus-box,.power-tag')]
      collisions(nodes, 'map boxes')
      // Test the filled SVG geometry, not the large empty corners of each
      // building's bounding rectangle. A later-painted island can hide kW text.
      const shapes = [
        ...svg.querySelectorAll('.scene-island :is(polygon,rect,path,ellipse,circle)'),
      ]
        .filter(
          (el) =>
            !['none', 'transparent'].includes(el.getAttribute('fill')) &&
            el.getAttribute('opacity') !== '0',
        )
        .map((el) => [el, box(el)])
      for (const text of texts.filter((el) => el.closest('.branch'))) {
        const r = box(text)
        const nearby = shapes
          .filter(([, rect]) => overlap(r, rect) > tol)
          .map(([el]) => [el, el.getScreenCTM().inverse()])
        let hidden = 0
        for (const x of [0.08, 0.25, 0.5, 0.75, 0.92]) {
          const point = new DOMPoint(r.left + x * r.width, r.top + r.height / 2)
          if (nearby.some(([el, m]) => el.isPointInFill(point.matrixTransform(m)))) hidden++
        }
        if (hidden) issue('map symbol masks ' + text.textContent)
      }
      for (const label of nodes) {
        const delta = leak(box(label), box(svg))
        if (delta > tol) issue(describe(label) + ' outside SVG', delta)
      }
    }
  }
  return { issues: [...issues], tables, maps, labels }
}

async function suite(browser, lang, theme) {
  const url = new URL(base)
  for (const [key, value] of Object.entries({ lang, theme, case: 'campus', at: '11:00' }))
    url.searchParams.set(key, value)
  url.hash = 'flow'
  const id = lang + '/' + theme
  const page = await browser.newPage({
    viewport: viewport(1440),
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(id + ' ' + e.message))
  const find = (sel) => page.locator(sel)
  const click = (sel) => find(sel).click()
  const nav = (key) => click('nav a[href="#' + key + '"]')
  const expect = (ok, what) => {
    if (!ok) errors.push(id + ' ' + what)
  }
  const dismiss = async () => {
    if (await find('.toast button').isVisible()) await click('.toast button')
  }
  const choose = async (ordinal) => {
    await click('.case-select')
    await click('dialog .menu-list button:nth-child(' + ordinal + ')')
    await find('dialog[open]').waitFor({ state: 'detached' })
    await dismiss()
  }
  const close = async (opener) => {
    await page.keyboard.press('Escape')
    await find('dialog[open]').waitFor({ state: 'detached' })
    await page.waitForFunction((sel) => document.activeElement?.matches(sel), opener)
  }
  let checked = 0,
    current = 'start'
  async function inspect(state, ready) {
    current = state
    await find(ready).first().waitFor()
    await page.mouse.move(0, 0)
    const sequence = checked % 2 ? widths : [...widths].reverse()
    for (const width of sequence) {
      if (page.viewportSize().width !== width) await page.setViewportSize(viewport(width))
      const result = await page.evaluate(measure, { lang, theme, width })
      for (const [description, px] of result.issues) {
        const key = lang + ' ' + description
        const entry = defects.get(key) ?? {
          max: 0,
          widths: new Set(),
          states: new Set(),
          themes: new Set(),
        }
        entry.max = Math.max(entry.max, px)
        entry.widths.add(width)
        entry.states.add(state)
        entry.themes.add(theme)
        defects.set(key, entry)
      }
      checks++
      tables += result.tables
      maps += result.maps
      labels += result.labels
    }
    checked++
  }
  const sendFile = (name, source) =>
    find('dialog input[type=file]').setInputFiles({
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(source),
    })
  const scene = '.map-panel .segments button'
  const voltage = () => find('[data-testid="voltage"]').innerText()
  const selector = '.bus-choose'
  const intake = '.global-actions>.btn:not(.primary)'
  const review = '.totals-action button'
  const detail = '.node-card .twin-buttons button:last-child'
  const expand = '.map-panel .panel-top .actions>.icon'
  try {
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 18000 })
    await find('.dashboard').waitFor()
    await page.keyboard.press('Tab')
    expect(
      await find('.skip').evaluate((el) => el === document.activeElement),
      'skip link missing from keyboard order',
    )
    await page.keyboard.press('Enter')
    expect(
      await find('#workspace').evaluate((el) => el === document.activeElement),
      'skip link did not focus main',
    )
    await inspect('campus', '.grid-scene .bus-box')
    const pick = '.dashboard [data-bus="B2"]'
    await find(pick).press('Enter')
    expect(
      (await find(selector).inputValue()) === 'B2' &&
        Math.abs(Number(await voltage()) - 411.048) < 0.01,
      'Enter did not select the reverse-flow bus',
    )
    await find('.dashboard [data-bus="B3"]').press('Space')
    expect((await find(selector).inputValue()) === 'B3', 'Space did not select the compute hall')
    await click(scene + ':last-child')
    await inspect('connections', '.map-flat')
    await click(scene + ':first-child')
    await find(expand).press('Enter')
    await inspect('expanded network', 'dialog[open] .map-expanded')
    await close(expand)
    await click('.graph-card .segments button:nth-child(2)')
    await inspect('current', '.graph-card .segments button:nth-child(2)[aria-pressed=true]')
    await click('.graph-card .segments button:last-child')
    await click('.graph-note button')
    await inspect('loss zoom', '.graph-card .segments button:last-child[aria-pressed=true]')
    await click(detail)
    await inspect('detail', 'dialog[open] .facts')
    await close(detail)
    await click(review)
    await inspect('unsupported cap', 'dialog[open] .warning')
    await close(review)

    await click('.global-actions>.primary')
    await inspect('export', 'dialog[open] .menu-list')
    await close('.global-actions>.primary')
    await click(intake)
    await inspect('import', 'dialog[open] .dropzone')
    await sendFile('incomplete.json', '{')
    await inspect('import error', 'dialog[open] [role=alert]')
    await sendFile('32-buses.json', JSON.stringify(dense))
    await inspect('preview', 'dialog[open] .identity')
    await click('dialog .end .primary')
    await find('.dashboard [data-bus="N32"]').press('Enter')
    expect((await find(selector).inputValue()) === 'N32', 'last bus unreachable')
    await dismiss()
    await inspect('32 buses', '.dashboard .map-flat')
    expect((await find('.dashboard [data-bus]').count()) === 33, 'incomplete imported network')
    for (const [i, name] of wideLeaves.entries()) {
      const leaf = find('.dashboard [data-bus="' + name + '"]')
      await leaf.press('Enter')
      expect(
        (await find(selector).inputValue()) === name &&
          (await leaf.getAttribute('aria-label'))?.includes(name) &&
          (await leaf.getAttribute('aria-pressed')) === 'true',
        'incomplete bus identity for leaf ' + (30 + i),
      )
      await inspect('long bus ' + (30 + i), '.node-card')
      await click(detail)
      await inspect('long ID details ' + (30 + i), 'dialog[open] .facts')
      expect((await find('dialog[open]').innerText()).includes(name), 'detail lost bus identity')
      await close(detail)
    }
    await click('.node-card .twin-buttons button:first-child')
    await inspect('long bus editor', '.editor-form')
    expect(
      (await find('.bus-pills [aria-pressed=true]').innerText()) === wideLeaves[1],
      'editor opened the wrong branch',
    )
    await nav('ledger')
    const activeTile = find('.heat-table .tile[aria-pressed=true]')
    await inspect('32 by 24', '.heat-table')
    expect((await find('.heat-table .tile').count()) === 32 * 24, 'incomplete hourly grid')
    expect(
      (await activeTile.getAttribute('aria-label'))?.includes(wideLeaves[1]) &&
        (await find('.heat-detail b').innerText()) === wideLeaves[1],
      'heatmap lost the full ID',
    )
    for (const [key, slot] of [
      ['Control+End', 767],
      ['ArrowLeft', 766],
      ['ArrowUp', 742],
      ['Home', 720],
      ['ArrowDown', 744],
      ['Control+Home', 0],
      ['ArrowRight', 1],
    ]) {
      await activeTile.press(key)
      await page.waitForSelector('.tile[aria-pressed=true][data-slot="' + slot + '"]:focus')
    }
    await click('.heat-heading .segments button:nth-child(2)')
    await inspect('minimum voltage map', '.heat-detail')
    await click('.heat-heading .segments button:last-child')
    await activeTile.press('Control+End')
    await inspect('maximum voltage map', '.tile[aria-pressed=true][data-slot="767"]')
    await click('.heat-detail button')
    await find('.dashboard').waitFor()
    expect(
      (await find(selector).inputValue()) === 'N32' &&
        (await find('.transport output').innerText()).startsWith('23:00'),
      'inspect interval did not restore the chosen bus and hour',
    )

    await find('.case-select').press('Enter')
    await inspect('cases', 'dialog[open] .menu-list')
    await close('.case-select')
    await choose(2)
    await inspect('original', '.dashboard')
    const scrub = find('.transport input[type=range]')
    await scrub.press('ArrowRight')
    expect(
      (await find('.transport output').innerText()) === '17:57:01',
      'range keyboard step was not 1 s',
    )
    await nav('ledger')
    await inspect('sub-hour ledger', '[data-testid=ledger] tbody tr')
    expect((await find('[data-testid=ledger] tbody tr').count()) === 26, 'missing sub-hour rows')
    await click('.ledger-head button[aria-pressed]')
    await inspect('issues ledger', '.ledger-head button[aria-pressed=true]')
    expect(
      (await find('[data-testid=ledger] tbody tr').count()) === 3,
      'incorrect number of low-voltage intervals',
    )
    await choose(3)
    await inspect('replanned', '.limit-note')
    await click(review)
    await inspect('single-line cap', 'dialog[open] [data-testid=cap]')
    expect(
      (await find('[data-testid=cap]').innerText()).includes('126.316'),
      'missing whole-watt cap',
    )
    await close(review)
    await choose(4)
    await inspect('three hours', '.limit-note')
    await nav('ledger')
    await click('.ledger-head button[aria-pressed]')
    await inspect('empty issues', '.empty')

    await choose(1)
    await nav('network')
    await inspect('editor', '.editor-form')
    const resistance = find('.editor-form input[type=number]').first()
    await resistance.fill('-1')
    await inspect('invalid line', '.editor-form [role=alert]')
    expect(await find('.editor-apply .primary').isDisabled(), 'invalid grid can be applied')
    await click('.editor-apply button:first-child')
    await click('.editor-form>.between button')
    await inspect('extra branch', '.editor-layout [data-bus=B5]')
    await click('.editor-apply button:first-child')
    await find('.editor-layout [data-bus=B5]').waitFor({ state: 'detached' })
    await nav('experiments')
    await inspect('equal cost', '.lab-lead')
    await click('.lab-tabs button:nth-child(2)')
    await inspect('siting', '.site-choices')
    await click('.lab-tabs button:nth-child(3)')
    await inspect('stress', '.impact table')
    const stress = find('.lab-layout section:last-child select').first()
    const percent = find('.lab-layout input[type=range][max="100"]')
    const added = find('.impact tbody tr.marked')
    expect((await added.count()) === 2, 'expected two branches with new flags after a PV drop')
    await find('#lab-time').fill('0')
    await find('.impact .ledger-head button').press('Enter')
    expect((await find('#lab-time').inputValue()) === String(11 * 3600), 'first new flag missed')
    await stress.selectOption('load')
    await percent.fill('100')
    await inspect('double demand', '.impact tbody tr.marked')
    expect((await added.count()) === 3, 'expected three branches with new flags at double demand')
    await stress.selectOption('battery')
    await inspect('storage outage', '.impact table')
    expect((await added.count()) === 1, 'expected one new flagged branch during storage outage')
    await click('.lab-tabs button:last-child')
    await inspect('convergence', '.iterations')
    // Force a failed solve. The long residual log must remain keyboard-accessible.
    await find('#lab-time').fill(String(15 * 3600))
    await find('.lab-layout input[type=number]').fill('500')
    await inspect('non-convergence', '.lab-layout .warning')
    const history = find('.iterations')
    expect((await history.locator('> div').count()) === 256, 'incomplete residual history')
    await history.press('End')
    await page.waitForFunction(() => {
      const log = document.querySelector('.iterations')
      return (
        log === document.activeElement && log.scrollHeight - log.clientHeight - log.scrollTop <= 2
      )
    })
    await nav('guide')
    await inspect('guide', '.lesson-grid')
    expect((await find('.lesson-grid article').count()) === 6, 'missing guide cards')
    await find('.lesson-grid article:last-child button').press('Enter')
    await find('.lab-layout .form-pair').waitFor()
    console.log(id + ' · ' + checked + ' states × ' + widths.length + ' widths')
  } catch (e) {
    errors.push(id + ' after ' + current + ' · ' + e.message.split('\n').slice(0, 6).join(' '))
  } finally {
    await page.close()
  }
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
try {
  for (const theme of ['light', 'dark'])
    await Promise.all(['zh', 'en'].map((lang) => suite(browser, lang, theme)))
} finally {
  await browser.close()
}
if (!tables || !maps || !labels) errors.push('No scroll or SVG coverage')
const failed = errors.length + defects.size
console.log(
  (failed ? 'FAIL' : 'PASS') +
    ' · ' +
    checks +
    ' layouts at ' +
    widths.join('/') +
    ' px · ' +
    labels +
    ' SVG labels · ' +
    tables +
    ' table / ' +
    maps +
    ' diagram scroll checks · ' +
    failed +
    ' issues',
)
for (const [item, row] of defects) {
  console.error(
    item +
      ' · ' +
      row.max +
      ' px · ' +
      [...row.widths].sort((a, b) => a - b).join('/') +
      ' · ' +
      [...row.themes].join('/') +
      ' · ' +
      [...row.states].join(', '),
  )
}
for (const message of errors) console.error(message)
if (failed) process.exitCode = 1
