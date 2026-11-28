// Benchmark del visor en Chrome headless.
//
//   npm run bench                                   la página actual (dist/index.html)
//   npm run bench -- --html antes.html --html dist/index.html   comparación A/B
//   opciones: --runs 15  --width 1360  --load-only (solo la carga, 21 repeticiones)  --only hover
//
// Mide el trabajo de CPU del hilo principal (JS + estilo + layout) de la carga y de cada
// interacción, incluido lo que llega después de un debounce, con CPU normal y con CPU ×4
// más lenta (aprox. un móvil de gama media). En una comparación A/B las versiones se
// alternan ejecución a ejecución, para que el ruido de la máquina les afecte por igual.
import { chromium } from 'playwright-core';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const htmls = argv.flatMap((a, i) => (a === '--html' ? [argv[i + 1]] : []));
if (!htmls.length) htmls.push('dist/index.html');
const RUNS = +opt('runs', 15);
const WIDTH = +opt('width', 1360);
const LOAD_ONLY = argv.includes('--load-only');  // solo la carga, sin interacciones
const ONLY = opt('only', '');  // solo los escenarios cuyo nombre contiene este texto
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// Cada escenario es una lista de pasos; cada paso es UNA interacción y se ejecuta en su
// propia tarea, con la página asentada entre pasos (como un usuario real, que no hace
// dos clics en el mismo fotograma). Se mide el trabajo total y se divide por pasos.
// Cada paso fuerza layout tras su evento, como haría el siguiente fotograma.
// page.evaluate serializa el código y no lleva clausuras: cada paso ha de ser autocontenido.
const click = (sel) => new Function(`document.querySelector(${JSON.stringify(sel)}).click(); document.body.getBoundingClientRect();`);
const SCENARIOS = {
  'cambiar magnitud (por clic)': [0, 1, 2, 3, 4, 5].map((i) => new Function(
    `document.querySelectorAll('#metric button')[${i}].click(); document.body.getBoundingClientRect();`)),
  'clic en provincia (por clic)': [0, 1].map(() => () => {
    document.querySelector('#map .prov[data-code="36"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.body.getBoundingClientRect();
  }),
  'teclear «10000» en disponibles (5 teclas)': [() => {
    // Las 5 teclas sí van seguidas: es justo el caso que el debounce agrupa.
    const i = document.querySelector('#f-disp');
    for (const v of ['1', '10', '100', '1000', '10000']) {
      i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); document.body.getBoundingClientRect();
    }
  }],
  'borrar ese filtro': [() => {
    const i = document.querySelector('#f-disp');
    i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); document.body.getBoundingClientRect();
  }],
  'ordenar por nombre, tabla a la vista (por clic)': [
    () => { document.getElementById('tabla').scrollIntoView(); },
    click('th button[data-k="nombre"]'), click('th button[data-k="nombre"]'),
  ],
  'página siguiente, tabla a la vista': [
    () => { document.getElementById('tabla').scrollIntoView(); },
    click('#pager button[data-p="next"]'),
  ],
  'hover por las 52 provincias (total)': [() => {
    for (const p of document.querySelectorAll('#map .prov')) {
      p.dispatchEvent(new PointerEvent('pointerenter')); document.body.getBoundingClientRect();
      p.dispatchEvent(new PointerEvent('pointerleave'));
    }
  }],
};
// Pasos de preparación que no cuentan (desplazar la tabla a la vista).
const PREP_STEPS = { 'ordenar por nombre, tabla a la vista (por clic)': 1, 'página siguiente, tabla a la vista': 1 };
// Deja la página como estaba entre ejecuciones (fuera de la medida). Lo que haya
// pendiente de un debounce se aplica durante SETTLE, también fuera de la medida.
const RESET = () => {
  const i = document.querySelector('#f-disp');
  i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#f-clear').click();
  const th = () => document.querySelector('th:has(button[data-k="disp"])');
  for (let k = 0; k < 2 && th().getAttribute('aria-sort') !== 'descending'; k++) th().querySelector('button').click();
  const prev = document.querySelector('#pager button[data-p="prev"]:not([disabled])');
  if (prev) prev.click();
  window.scrollTo(0, 0);
};
const SETTLE = () => new Promise((r) => setTimeout(() => requestAnimationFrame(() => { document.body.getBoundingClientRect(); r(); }), 250));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const results = {}; // results[scenario][cpu][html] = mediana
const put = (k, cpu, h, v) => { ((results[k] ??= {})[cpu] ??= {})[h] = v; };

for (const cpu of [1, 4]) {
  const tabs = [];
  for (const h of htmls) {
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 900 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    tabs.push({ h, url: pathToFileURL(resolve(root, h)).href, ctx, page, cdp, metrics });
  }
  const work = (a, b) => 1000 * ((b.ScriptDuration - a.ScriptDuration) + (b.RecalcStyleDuration - a.RecalcStyleDuration) + (b.LayoutDuration - a.LayoutDuration));

  const loads = Object.fromEntries(htmls.map((h) => [h, []]));
  for (let i = 0; i < (LOAD_ONLY ? 21 : 9); i++) {
    for (const t of tabs) {
      await t.page.goto(t.url);
      await t.page.waitForSelector('#tbody tr');
      loads[t.h].push(await t.page.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd));
    }
  }
  for (const t of tabs) {
    put('carga hasta DOMContentLoaded', cpu, t.h, median(loads[t.h]));
    await t.page.evaluate(SETTLE);
    await t.cdp.send('HeapProfiler.collectGarbage');
    const m = await t.metrics();
    put('heap JS tras la carga (MB)', cpu, t.h, m.JSHeapUsedSize / 1048576);
  }

  for (const [name, steps] of Object.entries(LOAD_ONLY ? {} : SCENARIOS).filter(([n]) => n.includes(ONLY))) {
    const skip = PREP_STEPS[name] || 0;
    const times = Object.fromEntries(htmls.map((h) => [h, []]));
    for (let i = 0; i < RUNS; i++) {
      for (const t of tabs) {
        await t.page.evaluate(RESET); await t.page.evaluate(SETTLE);
        for (const fn of steps.slice(0, skip)) { await t.page.evaluate(fn); await t.page.evaluate(SETTLE); }
        const a = await t.metrics();
        for (const fn of steps.slice(skip)) { await t.page.evaluate(fn); await t.page.evaluate(SETTLE); }
        times[t.h].push(work(a, await t.metrics()) / (steps.length - skip));
      }
    }
    for (const h of htmls) put(name, cpu, h, median(times[h]));
  }
  for (const t of tabs) await t.ctx.close();
}
await browser.close();

const f = (v) => (v < 10 ? v.toFixed(2) : v.toFixed(1)).padStart(8);
const names = htmls.map((h) => basename(h).slice(0, 10));
console.log(`ancho ${WIDTH}px · ${RUNS} ejecuciones · mediana en ms de CPU (salvo heap)`);
console.log(''.padEnd(48) + [1, 4].map((c) => names.map((n) => `×${c} ${n}`.padStart(16)).join('')).join(''));
for (const [k, byCpu] of Object.entries(results)) {
  console.log(k.padEnd(48) + [1, 4].map((c) => htmls.map((h) => f(byCpu[c][h]).padStart(16)).join('')).join(''));
}
