// Capturas de la fila de Grupo Sylvestris desplegada, en escritorio y móvil, claro y oscuro.
// Uso: node tests/capturas_grupos.mjs [ruta a index.html] [etiqueta]
//   sin argumentos: dist/index.html (MOSTRAR_DESARROLLADOS_PARA = false), etiqueta «false».
//   Para la variante true: prep.py --mostrar-desarrollados-para --out <dir> y pasar <dir>/index.html true.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page0 = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'dist/index.html');
const tag = process.argv[3] || 'false';
const shots = resolve(root, 'tests/screenshots/grupos');
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
for (const scheme of ['light', 'dark']) {
  for (const [name, vp] of [['escritorio', { width: 1360, height: 900 }], ['movil', { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(pathToFileURL(page0).href + '?pag=promotores&agrupar=1');
    await p.waitForTimeout(500);
    if (name === 'escritorio') {
      await p.locator('#ptbody .g-tog').click(); await p.waitForTimeout(200);
      const rows = p.locator('#ptbody tr.grp, #ptbody tr.gm');
      const first = await rows.first().boundingBox(), last = await rows.last().boundingBox();
      await p.screenshot({ path: resolve(shots, `${tag}-${name}-${scheme}.png`), fullPage: true,
        clip: { x: first.x, y: first.y - 40, width: first.width, height: last.y + last.height - first.y + 60 } });
      // Nota bajo el interruptor
      await p.locator('#gnote').screenshot({ path: resolve(shots, `${tag}-${name}-${scheme}-nota.png`) }).catch(() => {});
    } else {
      const g = p.locator('#pcards li.grp');
      await g.scrollIntoViewIfNeeded();
      await g.locator('summary').click(); await p.waitForTimeout(200);
      await g.screenshot({ path: resolve(shots, `${tag}-${name}-${scheme}.png`) });
    }
    await ctx.close();
  }
}
await browser.close();
console.log('capturas en', shots);
