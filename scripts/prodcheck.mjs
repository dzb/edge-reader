import puppeteer from 'puppeteer-core'

const CDP = 'http://127.0.0.1:9222'
const BOOK = 'C:\\Users\\dzb\\Desktop\\共济会：世界的隐形操控者.epub'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null, protocolTimeout: 60000 })
const page = (await browser.pages())[0]
await page.setViewport({ width: 1440, height: 900 })
const client = await page.createCDPSession()
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console error]', m.text().slice(0, 200))
})

await page.goto('http://127.0.0.1:5199', { waitUntil: 'domcontentloaded' })
await client.send('Page.bringToFront')
await sleep(800)
await page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.deleteDatabase('edge-reader')
      r.onsuccess = r.onerror = r.onblocked = () => res(true)
    }),
)
await page.reload({ waitUntil: 'domcontentloaded' })
await client.send('Page.bringToFront')
await sleep(900)

const input = await page.$('input[type=file]')
await input.uploadFile(BOOK)
await page.waitForSelector('.book-card', { timeout: 60000 })
await sleep(1000)
await page.click('.grid .cover')
await page.waitForSelector('.viewer iframe', { timeout: 30000 })
await page.waitForFunction(() => !document.querySelector('.loading'), { timeout: 30000 })
await sleep(1200)

for (let i = 0; i < 3; i++) {
  const before = await page.evaluate(() => document.querySelector('.book-foot')?.innerText)
  await page.keyboard.press('ArrowRight')
  await sleep(900)
  const after = await page.evaluate(() => document.querySelector('.book-foot')?.innerText)
  console.log(i, '|', before?.replace(/\n/g, ' '), '=>', after?.replace(/\n/g, ' '))
}

const state = await page.evaluate(() => ({
  foot: document.querySelector('.book-foot')?.innerText,
  spread: document.querySelector('.book')?.className,
  iframe: !!document.querySelector('.viewer iframe'),
  text: document.querySelector('.viewer iframe')?.contentDocument?.body?.innerText?.slice(0, 60),
}))
console.log('PROD', JSON.stringify(state))
await page.screenshot({ path: 'shots/110-prod.png' })
await browser.disconnect()
