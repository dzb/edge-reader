import puppeteer from 'puppeteer-core'

const CDP = 'http://127.0.0.1:9333'
const BOOK = 'C:\\Users\\dzb\\Desktop\\共济会：世界的隐形操控者.epub'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null, protocolTimeout: 120000 })
const page = (await browser.pages())[0]
const client = await page.createCDPSession()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

async function shot(name) {
  await client.send('Page.bringToFront').catch(() => {})
  await page.mouse.move(700, 6)
  await sleep(120)
  await page.mouse.move(702, 9)
  await sleep(320)
  await page.screenshot({ path: `shots/${name}` })
  console.log('shot', name)
}

async function clickTitle(part) {
  const p = await page.evaluate((t) => {
    const btn = Array.from(document.querySelectorAll('.topbar-actions .icon-btn')).find((b) => (b.getAttribute('title') || '').includes(t))
    if (!btn) return null
    const r = btn.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, part)
  if (!p) throw new Error('no button ' + part)
  await page.mouse.click(p.x, p.y)
  await sleep(500)
}

await page.goto('http://127.0.0.1:5199', { waitUntil: 'domcontentloaded' })
await sleep(700)
await page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.deleteDatabase('edge-reader')
      r.onsuccess = r.onerror = r.onblocked = () => res(true)
    }),
)
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(900)
await shot('180-library-empty.png')

const input = await page.$('input[type=file]')
await input.uploadFile(BOOK)
await page.waitForSelector('.book-card', { timeout: 60000 })
await sleep(1300)
await shot('181-library.png')

await page.click('.grid .cover')
await page.waitForSelector('.viewer iframe', { timeout: 30000 })
await page.waitForFunction(() => !document.querySelector('.loading'), { timeout: 30000 })
await sleep(1600)

// jump into the first chapter's body via the TOC
await clickTitle('目录')
await sleep(500)
const jumped = await page.evaluate(() => {
  const items = Array.from(document.querySelectorAll('.toc-list button'))
  const target = items.find((b) => (b.textContent || '').replace(/\s+/g, '').startsWith('第一章'))
  if (!target) return false
  target.click()
  return true
})
console.log('jump', jumped)
await sleep(1600)
await page.keyboard.press('ArrowRight')
await sleep(900)
await shot('182-typo.png')

const before = await page.evaluate(() => document.querySelector('.book-foot')?.innerText)
await page.keyboard.press('ArrowRight')
await sleep(70)
await page.screenshot({ path: 'shots/183-turn.png' })
await sleep(900)
const after = await page.evaluate(() => document.querySelector('.book-foot')?.innerText)
console.log('TURN', JSON.stringify({ before: before?.replace(/\n/g, ' '), after: after?.replace(/\n/g, ' ') }))

await clickTitle('阅读设置')
await shot('184-settings.png')
await page.evaluate(() => document.querySelectorAll('.theme-chip')[2]?.click())
await sleep(1100)
await shot('185-dark.png')
await page.evaluate(() => {
  document.querySelectorAll('.theme-chip')[0]?.click()
  document.querySelector('.panel-head .icon-btn')?.click()
})
await sleep(700)

await clickTitle('目录')
await shot('186-toc.png')
await page.evaluate(() => document.querySelector('.panel-head .icon-btn')?.click())
await sleep(400)

await page.evaluate(() => document.querySelector('.topbar .icon-btn')?.click())
await sleep(1000)
await shot('187-library-after.png')

await browser.disconnect()
