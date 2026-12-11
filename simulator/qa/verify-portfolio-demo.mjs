import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { chromium } from 'playwright'

// Serve the unmodified portable folder below an unrelated portfolio path.
const directory = new URL('../../apps/web/public/demo/', import.meta.url)
const files = { 'index.html': 'text/html', 'player.js': 'text/javascript', 'scene.js': 'text/javascript', 'scene.json': 'application/json', 'demo.css': 'text/css' }
function listen(handler) {
  const server = createServer(handler)
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({
    origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close(),
  })))
}
const assets = await listen(async (req, res) => {
  const name = basename(req.url)
  if (req.url !== '/projects/flud/' + name || !Object.hasOwn(files, name)) {
    res.writeHead(404).end(); return
  }
  try {
    res.writeHead(200, { 'Content-Type': files[name] }).end(await readFile(new URL(name, directory)))
  } catch {
    res.destroy()
  }
})
const url = process.env.QA_DEMO_URL || assets.origin + '/projects/flud/index.html'
const portfolio = await listen((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portfolio</title><style>body{margin:0}iframe{display:block;width:100%;height:clamp(38rem,65vw,42rem);border:0}</style><iframe title="Flüd interactive flood demo" src="${new URL(url).href}"></iframe>`)
})
const output = process.env.QA_OUTPUT_DIR || join(tmpdir(), 'flud-portfolio-' + Date.now())
const chrome = process.env.QA_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {})
try {
  await mkdir(output, { recursive: true })
  for (const width of [390, 768, 1440]) {
    const touch = width === 390
    const context = await browser.newContext({ viewport: { width, height: 850 }, isMobile: touch, hasTouch: touch, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => requests.push(req.url()))
    await page.goto(portfolio.origin)
    const frame = page.frameLocator('iframe')
    const play = frame.locator('#play')
    const click = locator => touch ? locator.tap() : locator.click()
    await frame.getByText('1.57 km to the ER', { exact: true }).waitFor()
    assert.match(await frame.locator('#full').getAttribute('href'), /#\/zone\/medical-center-brays$/)
    assert.equal(await frame.locator('#full').getAttribute('target'), '_blank')
    const size = await frame.locator('html').evaluate(el => ({
      width: el.scrollWidth, height: el.scrollHeight, viewport: [innerWidth, innerHeight],
    }))
    assert.ok(size.width <= size.viewport[0] + 1 && size.height <= size.viewport[1] + 1,
      'All controls should fit the recommended iframe: ' + JSON.stringify(size))
    const canvas = frame.locator('canvas')
    const image = async () => {
      await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      return canvas.evaluate(el => el.toDataURL())
    }
    const initial = await image()
    await page.screenshot({ path: join(output, width + '-dry.png') })
    await click(frame.getByRole('button', { name: 'Rotate left' }))
    assert.notEqual(await image(), initial, 'Rotating should change actual canvas pixels')
    await click(frame.getByRole('button', { name: 'Rotate right' }))
    const box = await canvas.boundingBox()
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    if (touch) {
      const input = await context.newCDPSession(page)
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 55, y }] })
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await input.detach()
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 55, y, { steps: 4 })
      await page.mouse.up()
    }
    const rotated = await image()
    assert.notEqual(rotated, initial, 'Pointer drag should turn the model')
    const slider = frame.getByRole('slider')
    await slider.press('End')
    await frame.getByText('Ambulance detour', { exact: true }).waitFor()
    assert.match(await frame.locator('#distance').innerText(), /2\.61 km .*\+1\.04 km/)
    assert.notEqual(await image(), rotated, 'Peak water and detour should change the scene')
    await page.screenshot({ path: join(output, width + '-peak.png') })
    await click(frame.getByRole('button', { name: 'Model notes' }))
    await frame.getByRole('dialog').waitFor()
    await frame.getByRole('button', { name: 'Close model notes' }).press('Escape')
    await frame.getByRole('dialog').waitFor({ state: 'hidden' })
    await click(play)
    await frame.getByText('Rain approaches', { exact: true }).waitFor()
    await click(play)
    assert.equal(await frame.locator('#play-label').innerText(), 'Play storm')
    if (touch) {
      await click(play)
      await frame.getByText('Peak flooding', { exact: true }).waitFor()
      await frame.getByRole('button', { name: 'Replay storm' }).waitFor()
    }
    assert.deepEqual(errors, [])
    assert.ok(!requests.some(u => /\/api\/|\/cesium\/|maplibre|\/simulator\//i.test(u)), 'Embed requested the full simulator')
    await context.close()
    console.log(width + 'px: cross-origin embed, fit, camera, flood, detour, notes and playback passed')
  }
  const page = await browser.newPage()
  await page.route('**/scene.json', route => route.abort())
  await page.goto(url)
  await page.getByText('The 3D study couldn’t load.', { exact: true }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Play storm' }).isDisabled())
  assert.ok(await page.getByRole('link', { name: 'Full simulator' }).isVisible())
  console.log('Offline error state passed. Screenshots: ' + output)
} finally {
  await browser.close()
  portfolio.close()
  assets.close()
}
