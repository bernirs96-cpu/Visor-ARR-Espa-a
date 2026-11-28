// Capturas del gráfico de concentración a 360, 800 y 1400 px, en claro y oscuro, con la medida
// de cada rebanada de la franja superior y si se distinguen (separadores visibles).
// Uso: node tests/capturas_concentracion.mjs antes|despues
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const tag = process.argv[2] || 'actual';
const shots = resolve(root, 'tests/screenshots/concentracion');
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
for (const scheme of ['light', 'dark']) {
  for (const width of [360, 800, 1400]) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.locator('#concentracion').scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => {
      const svg = document.querySelector('#cchart svg');
      const W = +svg.getAttribute('width');
      const marks = [...document.querySelectorAll('#cchart .c-sep, #cchart .c-tram')]
        .reduce((s, p) => s + ((p.getAttribute('d') || '').match(/M/g) || []).length, 0);
      return { W, n: 1377, rebanada: +(W / 1377).toFixed(2), separadores: marks, nota: document.querySelector('#c-step')?.textContent || '' };
    });
    console.log(`${tag} ${width}px ${scheme}: gráfico ${m.W} px, rebanada ${m.rebanada} px, ${m.separadores} separadores ${m.nota ? '· ' + m.nota : ''}`);
    await page.locator('#concentracion').screenshot({ path: resolve(shots, `${tag}-${width}-${scheme}.png`) });
    // Detalle de la franja superior, ampliado
    const box = await page.locator('#cchart svg').boundingBox();
    await page.screenshot({ path: resolve(shots, `${tag}-${width}-${scheme}-franja.png`), clip: { x: box.x, y: box.y, width: Math.min(box.width, 300), height: 40 } });
    await ctx.close();
  }
}
await browser.close();
