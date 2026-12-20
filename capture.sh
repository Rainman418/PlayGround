#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CAPTURE_URL="${CAPTURE_URL:-}"
CAPTURE_DIR="${CAPTURE_DIR:-}"
[[ -n "$CAPTURE_URL" ]] || { echo 'CAPTURE_URL is required.' >&2; exit 1; }
[[ -n "$CAPTURE_DIR" ]] || { echo 'CAPTURE_DIR is required.' >&2; exit 1; }

case "$CAPTURE_URL" in
  http://*|https://*) ;;
  *) echo 'CAPTURE_URL must be an absolute HTTP(S) URL.' >&2; exit 1 ;;
esac

run() {
  printf '[command]'
  printf ' %q' "$@"
  printf '\n'
  /usr/bin/time -p "$@"
}

CAPTURE_DIR="$(realpath -m -- "$CAPTURE_DIR")"
case "$CAPTURE_DIR/" in
  "$PROJECT_DIR/"*) echo 'CAPTURE_DIR must be outside the project source tree.' >&2; exit 1 ;;
esac
export CAPTURE_URL CAPTURE_DIR PROJECT_DIR
run mkdir -p "$CAPTURE_DIR"

/usr/bin/time -p node --input-type=module <<'NODE'
import { createRequire } from 'node:module'
import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const output = process.env.CAPTURE_DIR
const url = process.env.CAPTURE_URL
const runtime = join(process.env.HOME || '', '.local/share/omgithub-playwright')
let browser
let exitCode = 1

const step = async (label, action) => {
  const start = performance.now()
  try { return await action() }
  finally { console.log(`[timing] ${label}: ${((performance.now() - start) / 1000).toFixed(3)}s`) }
}
const failure = (message, code = 1) => Object.assign(new Error(message), { exitCode: code })
const temporary = error => failure(`Temporary browser/navigation failure: ${error.message}`, 75)

try {
  await step('read browser configuration', async () => {
    await mkdir(output, { recursive: true })
  })
  const configPath = join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json')
  let config
  try { config = JSON.parse(await readFile(configPath, 'utf8')) }
  catch (error) { throw failure(`Unable to read browser configuration (${configPath}): ${error.message}`, 75) }
  if (process.platform === 'linux') {
    try {
      const display = (await readFile(join(runtime, 'display'), 'utf8')).trim()
      process.env.DISPLAY ||= display.startsWith(':') ? display : `:${display}`
    } catch (error) {
      throw failure(`Browser display is unavailable: ${error.message}`, 75)
    }
  }
  let chromium
  try {
    const require = createRequire(join(runtime, 'package.json'))
    chromium = require('playwright').chromium
  } catch (error) {
    throw failure(`Playwright browser runtime is unavailable: ${error.message}`, 75)
  }
  browser = await step('launch browser', () => chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(temporary))

  const allRenderErrors = []
  for (const [name, width, height] of [['desktop', 1280, 900], ['mobile', 390, 844]]) {
    const page = await step(`${name} page setup`, async () => {
      const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }).catch(temporary)
      p.setDefaultTimeout(30000)
      return p
    })
    const renderErrors = []
    page.on('pageerror', error => renderErrors.push(error.message))
    page.on('response', response => {
      if (response.status() < 400) return
      try {
        const responseUrl = new URL(response.url())
        if (responseUrl.origin === new URL(url).origin && responseUrl.pathname !== '/favicon.ico') {
          renderErrors.push(`HTTP ${response.status()} for ${responseUrl.pathname}`)
        }
      } catch {}
    })

    let response
    try {
      response = await step(`${name} navigation`, () => page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(error => { throw temporary(error) }))
    } catch (error) {
      await page.close().catch(() => {})
      throw error
    }
    if (!response?.ok()) {
      const status = response?.status()
      const transient = !response || [408, 425, 429, 500, 502, 503, 504].includes(status)
      await page.close().catch(() => {})
      throw failure(`Preview URL returned HTTP ${status ?? 'no response'}: ${url}`, transient ? 75 : 1)
    }

    await step(`${name} rendered-content wait`, async () => {
      await page.locator('body').waitFor({ state: 'visible', timeout: 30000 })
      await page.waitForFunction(() => document.readyState === 'complete', { timeout: 30000 })
      await page.waitForFunction(() => document.fonts.status === 'loaded', { timeout: 30000 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const visibleContent = await page.evaluate(() => {
        const body = document.body
        if (!body) return false
        if ((body.innerText || '').trim().length > 0) return true
        return [...body.querySelectorAll('canvas, img, svg, video')].some(element => {
          const box = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
        })
      })
      if (!visibleContent) throw failure(`The ${name} page loaded but rendered no visible content.`)
    })

    await step(`${name} screenshot`, () => page.screenshot({ path: join(output, `final-${name}.png`), fullPage: false, timeout: 30000 }).catch(error => {
      if (error.name === 'TimeoutError' || !browser.isConnected()) throw temporary(error)
      throw error
    }))
    await step(`${name} page close`, () => page.close())
    allRenderErrors.push(...renderErrors.map(message => `${name}: ${message}`))
    console.log(`Saved ${join(output, `final-${name}.png`)}`)
  }
  if (allRenderErrors.length) throw failure(`Rendering errors: ${allRenderErrors.join('; ')}`)
  exitCode = 0
} catch (error) {
  console.error(error)
  exitCode = error.exitCode || 1
} finally {
  if (browser) {
    try { await step('close browser', () => browser.close()) }
    catch (error) { console.error(error); if (exitCode === 0) exitCode = 75 }
  }
}
process.exitCode = exitCode
NODE
