// Capturas de la tanda 12 (promotores: t/ha, tipo, móvil). Uso: node tests/capturas_tanda12.mjs antes|despues
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const tag = process.argv[2] || 'actual';
const shots = resolve(root, 'tests/screenshots/tanda12');
mkdirSync(shots, { recursive: true });
const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
for (const scheme of ['light', 'dark']) {
  for (const [name, vp] of [['escritorio', { width: 1360, height: 900 }], ['movil', { width: 375, height: 812 }]]) {
    const ctx = await b.newContext({ viewport: vp, colorScheme: scheme, deviceScaleFactor: name === 'movil' ? 2 : 1 });
    const p = await ctx.newPage();
    for (const pag of ['resumen', 'promotores']) {
      await p.goto(BASE + (pag === 'resumen' ? '' : '?pag=' + pag)); await p.waitForTimeout(500);
      await p.screenshot({ path: resolve(shots, `${tag}-${pag}-${name}-${scheme}.png`) });
    }
    await ctx.close();
  }
}
await b.close();
console.log('capturas en', shots);
