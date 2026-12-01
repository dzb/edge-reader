import puppeteer from 'puppeteer-core'

const CDP = 'http://127.0.0.1:9333'
const BOOK = 'C:\\Users\\dzb\\Desktop\\天幕红尘 (豆豆) .pdf'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null, protocolTimeout: 180000 })
const page = (await browser.pages())[0]
await page.setViewport({ width: 1440, height: 900 })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

const state = () =>
  page.evaluate(() => ({
    modeClass: document.querySelector('.pdf-stage')?.className,
    continuousShells: document.querySelectorAll('.pdf-continuous .pdf-page-shell').length,
    views: document.querySelectorAll('.pdf-view').length,
    pageInput: document.querySelector('.pdf-pagebox input')?.value,
    status: document.querySelector('.pdf-status span:last-child')?.textContent,
    scrollTop: Math.round(document.querySelector('.pdf-stage')?.scrollTop || 0),
    zoom: document.querySelector('.pdf-zoom-value')?.textContent,
    canvases: document.querySelectorAll('.pdf-page canvas').length,
  }))

await page.goto('http://127.0.0.1:5183', { waitUntil: 'domcontentloaded' })
await sleep(900)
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

// switch to continuous
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '') === '连续滚动')
  b?.click()
})
await sleep(1400)
console.log('CONT', JSON.stringify(await state()))
await page.screenshot({ path: 'shots/270-pdf-continuous.png' })

// jump to page 100 through the page box
await page.click('.pdf-pagebox input')
await page.keyboard.down('Control')
await page.keyboard.press('KeyA')
await page.keyboard.up('Control')
await page.keyboard.type('100')
await page.keyboard.press('Enter')
await sleep(1800)
console.log('JUMP', JSON.stringify(await state()))
await page.screenshot({ path: 'shots/271-pdf-continuous-100.png' })

// scroll a bit and check page updates
await page.evaluate(() => {
  const s = document.querySelector('.pdf-stage')
  if (s) s.scrollTop += 1200
})
await sleep(700)
console.log('SCROLLED', JSON.stringify(await state()))

// back to double: must keep the current page
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '') === '双页视图')
  b?.click()
})
await sleep(1400)
console.log('DOUBLE', JSON.stringify(await state()))
await page.screenshot({ path: 'shots/272-pdf-back-double.png' })

// single
await page.evaluate(() => {
  const b = Array.from(document.querySelectorAll('.pdf-tools .icon-btn')).find((x) => (x.getAttribute('title') || '') === '单页视图')
  b?.click()
})
await sleep(1200)
console.log('SINGLE', JSON.stringify(await state()))
await page.screenshot({ path: 'shots/273-pdf-back-single.png' })

await browser.disconnect()
