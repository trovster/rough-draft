// Regenerates the brand artwork from the running game: node scripts/artwork.mjs [URL]  (npm run artwork). See docs/artwork.md.
// Needs `npm run dev` running (default http://127.0.0.1:5173/), Playwright's headless Chromium or Chrome, and ImageMagick.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const URL_ = process.argv[2] ?? process.env.ARTWORK_URL ?? 'http://127.0.0.1:5173/'
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
const profile = mkdtempSync(join(tmpdir(), 'artwork-')), portFile = join(profile, 'DevToolsActivePort')
const chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))

try {
  for (let t = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); t++) {
    if (t > 100) throw new Error('Chrome did not start')
    await sleep(100)
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data), call = pending.get(msg.id)
    if (!call) return
    pending.delete(msg.id); msg.error ? call.rej(new Error(msg.error.message)) : call.res(msg.result)
  }
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const open = async (url, width, height, scale = 1, transparent = false) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    await send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
    await send('Page.navigate', { url })
    await sleep(500)
  }
  const shot = async (file, options = {}) => {
    writeFileSync(join(ROOT, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...options })).data, 'base64'))
    console.log(file)
  }
  const waitForGame = async () => {
    for (let t = 0; !(await run(`!!window.game && !!document.querySelector('#splash.done') && document.fonts.status === 'loaded'`)); t++) {
      if (t > 150) throw new Error(`The game did not load from ${URL_} (it must be the dev server)`)
      await sleep(100)
    }
  }
  await send('Page.enable')

  // 1. Icons, square and full-bleed: iOS and Android cut their own corners.
  const icon = readFileSync(join(ROOT, 'brand/icon.svg'), 'utf8')
  for (const [name, size] of [['favicon-32', 32], ['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
    await open('data:text/html;base64,' + Buffer.from(`<body style="margin:0">${icon.replace('<svg ', '<svg style="display:block;width:100vw" ')}`).toString('base64'), size, size)
    await shot(`public/assets/ui/${name}.png`)
  }

  // 2. The logo, on a page of the game's, which has its lettering
  await open(URL_, 1200, 574, 2, true)
  await waitForGame()
  await run(`(() => {
    game.renderer.setAnimationLoop(null)
    document.documentElement.style.background = document.body.style.background = 'none'
    document.body.innerHTML = ${JSON.stringify(readFileSync(join(ROOT, 'brand/logo.svg'), 'utf8').replace('<svg ', '<svg style="all:revert;display:block;width:1200px" '))}
    return Promise.all(["italic 800 40px 'Barlow Condensed'", "40px 'Share Tech Mono'"].map(f => document.fonts.load(f)))
  })()`)
  await sleep(300)
  await shot('brand/logo.png')
  execFileSync('magick', [join(ROOT, 'brand/logo.png'), '-resize', '1200x', '-quality', '90', join(ROOT, 'public/assets/ui/logo.webp')])

  // 3. The social card: a fixed moment of the stage, posed, with the logo in the space on the left
  await open(URL_, 1200, 630, 2)
  await waitForGame()
  await run(readFileSync(join(ROOT, 'brand/og-image.js'), 'utf8'))
  await sleep(300)
  await shot('public/assets/img/og-image.jpg', { format: 'jpeg', quality: 84, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 0.5 } })
  ws.close()
} finally {
  chrome.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
