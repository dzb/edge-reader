import puppeteer from 'puppeteer-core'

const CDP = 'http://127.0.0.1:9333'
const BOOK = 'C:\\Users\\dzb\\Desktop\\天幕红尘 (豆豆) .pdf'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null, protocolTimeout: 180000 })
const page = (await browser.pages())[0]
const client = await page.createCDPSession()
await page.setViewport({ width: 1440, height: 900 })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

await page.goto('http://127.0.0.1:5183', { waitUntil: 'domcontentloaded' })
await client.send('Page.bringToFront')
await sleep(1200)
if (!(await page.evaluate(() => document.querySelectorAll('.card-title').length))) {
  const input = await page.$('input[type=file]')
  await input.uploadFile(BOOK)
  await page.waitForSelector('.book-card', { timeout: 180000 })
  await sleep(900)
}

await page.click('.grid .cover')
await page.waitForSelector('.pdf-reader', { timeout: 30000 })
await page.waitForFunction(() => !document.querySelector('.pdf-reader .loading'), { timeout: 120000 })
await sleep(1600)

// tooltip
await page.mouse.move(700, 500)
await sleep(300)
const b = await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '') === '双页视图')
  const r = el.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
})
await page.mouse.move(b.x, b.y, { steps: 8 })
await sleep(800)
console.log('TIP', await page.evaluate(() => document.querySelector('.app-tip')?.textContent))
await page.screenshot({ path: 'shots/290-tooltip.png' })

// bookmarks on page 20
await page.mouse.move(700, 500)
await page.click('.pdf-pagebox input')
await page.keyboard.down('Control')
await page.keyboard.press('KeyA')
await page.keyboard.up('Control')
await page.keyboard.type('20')
await page.keyboard.press('Enter')
await sleep(1500)
await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '').startsWith('书签'))
  el?.click()
})
await sleep(600)
await page.evaluate(() => {
  const el = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '').includes('书签与目录'))
  el?.click()
})
await sleep(500)
await page.evaluate(() => {
  const tab = Array.from(document.querySelectorAll('.pdf-panel .tabs button')).find((t) => (t.textContent || '').includes('书签'))
  tab?.click()
})
await sleep(500)
console.log(
  'MARKS',
  await page.evaluate(() => ({
    count: document.querySelectorAll('.pdf-panel .note-list li').length,
    items: Array.from(document.querySelectorAll('.pdf-panel .note-title')).map((e) => e.textContent),
  })),
)
await page.screenshot({ path: 'shots/291-bookmarks.png' })
await browser.disconnect()
