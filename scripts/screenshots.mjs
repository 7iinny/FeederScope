// Record the actual built app. Disable animation and remote access for reproducible previews.
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const dir = new URL('../docs/images/', import.meta.url)
const app = new URL('../release/FeederScope.html', import.meta.url)
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
})
const issues = []
async function preview(file, suffix, width, height, section, fullPage = false) {
  const mobile = width < 500
  const page = await browser.newPage({
    offline: true,
    locale: 'zh-CN',
    isMobile: mobile,
    hasTouch: mobile,
    viewport: { width, height },
    deviceScaleFactor: mobile ? 2 : 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.on('pageerror', (err) => issues.push(err.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) issues.push(r.url())
  })
  await page.goto(app.href + suffix)
  await page.locator(section).first().waitFor()
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
  assert(await page.locator('header img').evaluate((el) => el.complete && el.naturalWidth > 0))
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  // Keep the last panel in full view, with the same margin the app uses between cards.
  if (!fullPage) {
    const bottom = await page
      .locator(section)
      .first()
      .evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom))
    await page.setViewportSize({ width, height: bottom + (mobile ? 13 : 18) })
  }
  const path = fileURLToPath(new URL(file + '.png', dir))
  const screenshot = await page.screenshot({
    path,
    animations: 'disabled',
    caret: 'hide',
    fullPage,
  })
  console.log(file + '.png', screenshot.length, 'bytes')
  await page.close()
}
try {
  await preview('campus', '?lang=zh&theme=light&case=campus&at=11:00', 1440, 1100, '.dashboard')
  await preview('campus-en', '?lang=en&theme=dark&case=campus&at=11:00', 1440, 1100, '.dashboard')
  await preview('ledger', '?lang=zh&theme=dark&case=campus&at=11:00#ledger', 1280, 850, '.heat')
  await preview(
    'compare',
    '?lang=zh&theme=light&lab=split#experiments',
    1380,
    1080,
    'main .bottom',
    true,
  )
  await preview('mobile', '?lang=zh&theme=light&case=campus&at=11:00', 390, 840, '.graph-card')
  await preview('stress', '?lang=en&theme=light&lab=shock#experiments', 1344, 1024, '.impact', true)
  assert.deepEqual(issues, [])
} finally {
  await browser.close()
}
