// Capturas del bloque «Estado de la absorción prevista» (titular, subtítulo, fecha y fuente) en
// escritorio y móvil, claro y oscuro. Uso: node tests/capturas_estado.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots/estado');
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
for (const scheme of ['light', 'dark']) {
  for (const [name, vp] of [['escritorio', { width: 1280, height: 900 }], ['movil', { width: 375, height: 812 }]]) {
    const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForTimeout(400);
    const t = await page.evaluate(() => ({
      titular: document.getElementById('t-absor').textContent,
      sub: document.getElementById('ab-sub').textContent,
      fecha: document.querySelector('#absor .blk-date').textContent,
      linea: document.getElementById('ab-line').textContent,
      fuente: document.getElementById('ab-src').textContent,
      fechas: [...document.querySelectorAll('[data-corte]')].map((n) => n.textContent),
    }));
    console.log(`${name} ${scheme}:`, JSON.stringify(t));
    await page.locator('#absor').screenshot({ path: resolve(shots, `${name}-${scheme}.png`) });
    if (name === 'escritorio') await page.screenshot({ path: resolve(shots, `${name}-${scheme}-pantalla.png`) });
    await ctx.close();
  }
}
await browser.close();
