// INP aproximado con eventos reales de ratón (Event Timing API), CPU ×4.
// Uso: npm run inp   o   node tests/inp.mjs antes.html dist/index.html   (A/B)
//      opciones: --rounds 6  --n 10   (rondas alternando versiones × interacciones por ronda)
// La duración de un evento va desde la entrada hasta el siguiente pintado; el INP de una
// página es, en la práctica, un percentil alto de esas duraciones (≤ 200 ms es «bueno»).
// Chrome redondea a 8 ms y no registra eventos de menos de 16 ms (cuentan como 16): con
// pocas muestras, diferencias de 8-16 ms son ruido.
import { chromium } from 'playwright-core';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? +argv[i + 1] : def; };
const ROUNDS = opt('rounds', 6), N = opt('n', 10);
const files = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--'))).map((f) => resolve(f));
const pctl = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
const out = {};
for (let round = 0; round < ROUNDS; round++) {
  for (const file of files) {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } });
    await ctx.addInitScript(() => {
      window.__ev = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__ev.push([e.interactionId, e.duration]); })
        .observe({ type: 'event', durationThreshold: 16, buffered: true });
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await page.goto(pathToFileURL(file).href); await page.waitForSelector('#tbody tr');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const inp = async (label, act) => {
      await page.evaluate(() => { window.__ev = []; });
      for (let i = 0; i < N; i++) { await act(i); await page.waitForTimeout(400); }
      const ev = await page.evaluate(() => window.__ev);
      const per = {}; for (const [id, d] of ev) per[id] = Math.max(per[id] || 0, d);
      const vals = Object.values(per); while (vals.length < N) vals.push(16); // < 16 ms no se registra
      ((out[label] ??= {})[file] ??= []).push(...vals);
    };
    await inp('clic en provincia', () => page.locator('#map .prov[data-code="36"]').click());
    await inp('clic en barra del ranking', () => page.locator('#rank button').nth(2).click());
    await inp('cambiar magnitud', (i) => page.locator('#metric button').nth(i % 6).click());
    await inp('ordenar por nombre', () => page.locator('th button[data-k="nombre"]').click());
    await ctx.close();
  }
}
await b.close();

console.log(`INP aproximado, CPU ×4, ${ROUNDS * N} interacciones por versión: mediana / p75 / máx (ms)`);
console.log(''.padEnd(28) + files.map((f) => basename(f).slice(0, 18).padStart(22)).join(''));
for (const [k, v] of Object.entries(out)) {
  console.log(k.padEnd(28) + files.map((f) => `${pctl(v[f], 0.5)} / ${pctl(v[f], 0.75)} / ${Math.max(...v[f])}`.padStart(22)).join(''));
}
