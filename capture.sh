#!/usr/bin/env bash
set -euo pipefail
run() { /usr/bin/time -p "$@"; }
: "${CAPTURE_URL:?Set CAPTURE_URL to the exact preview URL}"
: "${CAPTURE_DIR:?Set CAPTURE_DIR for capture evidence}"
run mkdir -p "$CAPTURE_DIR"
export CAPTURE_URL CAPTURE_DIR

/usr/bin/time -p node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtime = path.join(process.env.HOME, '.local/share/omgithub-playwright');
const requireFromRuntime = createRequire(path.join(runtime, 'package.json'));
let browser;
let exitCode = 1;
const transient = error => Object.assign(error instanceof Error ? error : new Error(String(error)), { exitCode: 75 });
(async () => {
  const { chromium } = requireFromRuntime('playwright');
  const config = JSON.parse(fs.readFileSync(path.join(runtime, 'linux.json'), 'utf8'));
  if (process.platform === 'linux') {
    const display = path.join(runtime, 'display');
    if (fs.existsSync(display)) process.env.DISPLAY ||= ':' + fs.readFileSync(display, 'utf8').trim();
  }
  const url = process.env.CAPTURE_URL;
  try { new URL(url); } catch { throw new Error('CAPTURE_URL must be an absolute URL.'); }
  const output = path.resolve(process.env.CAPTURE_DIR);
  fs.mkdirSync(output, { recursive: true });
  try {
    browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }).catch(error => { throw transient(error); });
    for (const [name, width, height] of [['desktop', 1280, 800], ['mobile', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: name === 'mobile', hasTouch: name === 'mobile' }).catch(error => { throw transient(error); });
      page.setDefaultTimeout(20000);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      let response;
      try { response = await page.goto(url, { waitUntil: 'load', timeout: 45000 }); }
      catch (error) { await page.close().catch(() => {}); throw transient(error); }
      if (!response || response.status() >= 500) { await page.close().catch(() => {}); throw transient(new Error(`Preview navigation returned HTTP ${response?.status() ?? 'no response'}`)); }
      if (!response.ok()) { await page.close().catch(() => {}); throw new Error(`Preview returned HTTP ${response.status()}`); }
      try {
        await page.waitForFunction(() => document.body?.dataset.ready === 'true' && document.querySelector('#game')?.width > 0 && document.querySelector('#overlay')?.offsetHeight > 0, { timeout: 20000 });
        await page.locator('#overlay .panel').waitFor({ state: 'visible', timeout: 10000 });
        await page.evaluate(() => document.fonts.ready);
      } catch (error) { await page.close().catch(() => {}); throw new Error(`Rendered game did not become ready (${name}): ${error.message}`); }
      if (pageErrors.length) { await page.close().catch(() => {}); throw new Error(`Game JavaScript error (${name}): ${pageErrors.join('; ')}`); }
      try { await page.screenshot({ path: path.join(output, `final-${name}.png`), fullPage: false, timeout: 30000 }); }
      catch (error) { await page.close().catch(() => {}); throw transient(error); }
      console.log(`Captured ${name} view from ${url} (${width}x${height})`);
      await page.close().catch(error => { throw transient(error); });
    }
    exitCode = 0;
  } finally {
    if (browser) await browser.close().catch(error => { console.error(`Browser cleanup failed: ${error.message}`); exitCode = 75; });
  }
})().catch(error => {
  console.error(error.stack || error);
  exitCode = error.exitCode || 1;
}).finally(() => { process.exitCode = exitCode; });
NODE
