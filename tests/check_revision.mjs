// Revisión backend (informe_revision_backend.md), en Chrome headless sobre dist/index.html:
// - H1 (arreglado en la tanda A): parámetros del enlace con nombres de propiedades de Object.prototype
//   (__proto__, constructor, toString…). Se validan con own(): ahora son controles.
// - El campo «Municipio» con «constructor» o «__proto__» tecleados (revisión del 28/11/2026).
// - H12 (arreglado el 28/11/2026): la página sin JavaScript muestra un <noscript>.
// Cada caso debe cumplir: la página arranca, muestra los 1.377 proyectos, avisa del valor ignorado y la consola queda limpia.
// Los casos «pendiente» son hallazgos sin arreglar: hoy fallan y no rompen la batería. Si uno pasa, se avisa
// («ya pasa») y la batería falla, para quitarlo de pendientes. Los de «control» deben pasar siempre.
// Uso: npm run check:revision
import { chromium } from 'playwright-core';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// VISOR_URL=https://… para probar un despliegue (preview o producción) en vez de dist/index.html.
const BASE = process.env.VISOR_URL ? process.env.VISOR_URL.replace(/\/?$/, '/') : pathToFileURL(resolve(root, 'dist/index.html')).href;
const IGNORADO = 'Se han ignorado valores no válidos del enlace';
console.log('Página: ' + BASE);

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [], pending = [];

console.log('(0) Totales sin filtros: 1.377 proyectos, 11.315.923 t previstas, 448.440 retiradas, 1.609.011 disponibles');
{
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pages a[aria-current="page"]', { timeout: 10000 });
  await page.waitForTimeout(300);
  const kpi = await page.$eval('.kpi .v', (v) => v.textContent);
  const body = await page.evaluate(() => document.body.innerText);
  await ctx.close();
  const falta = [/11\.315\.923 t previstas/, /Retiradas\s+448\.440 t/, /Disponibles\s+1\.609\.011 t/].filter((r) => !r.test(body)).map(String);
  if (kpi.startsWith('1.377') && !falta.length) console.log('  ✓ KPI 1.377 proyectos; barra de absorción: 11.315.923 t previstas, 448.440 retiradas y 1.609.011 disponibles');
  else { failures.push('totales'); console.log('  ✗ KPI «' + kpi + '»; no aparecen en la página: ' + falta.join(', ')); }
}

async function probe(suffix, aviso) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  const why = [];
  try {
    await page.goto(BASE + suffix, { waitUntil: 'domcontentloaded' });
    const started = await page.waitForSelector('#pages a[aria-current="page"]', { timeout: 5000 }).then(() => true, () => false);
    await page.waitForTimeout(300);
    if (!started) why.push('no arranca');
    const kpi = await page.$$eval('.kpi .v', (v) => (v[0] ? v[0].textContent : '')).catch(() => '');
    if (!kpi.startsWith('1.377')) why.push('KPI «' + (kpi || 'vacío') + '»');
    const body = await page.evaluate(() => document.body.innerText);
    if (!aviso.every((t) => body.includes(t))) why.push('sin aviso');
    if (errors.length) why.push('consola: ' + errors[0].slice(0, 90));
  } finally {
    await ctx.close();
  }
  return why;
}

async function run(kind, suffix, aviso, id) {
  const why = await probe(suffix, aviso);
  const label = suffix.padEnd(22);
  if (kind === 'control') {
    if (why.length) { failures.push(suffix); console.log('  ✗ ' + label + why.join(' | ')); }
    else console.log('  ✓ ' + label + 'arranca, 1.377 proyectos y avisa');
  } else if (why.length) {
    pending.push(suffix); console.log('  … ' + label + 'pendiente (' + id + '): ' + why.join(' | '));
  } else {
    failures.push(suffix); console.log('  ! ' + label + 'ya pasa: quitarlo de pendientes (' + id + ')');
  }
}

const bad = (p) => [IGNORADO, p];

console.log('(a) controles: parámetros que ya se validan sin consultar el prototipo');
for (const [q, p] of [['ccaa=constructor', 'ccaa'], ['prom=constructor', 'prom'], ['prom=__proto__', 'prom'],
  ['ces=__proto__', 'ces'], ['vista=toString', 'vista'], ['orden=constructor', 'orden'], ['porden=__proto__', 'porden'],
  ['dir=constructor', 'dir'], ['y0=toString', 'y0/y1']]) {
  await run('control', '?' + q, bad(p));
}

console.log('(b) H1: nombres de Object.prototype en el enlace (arreglado en la tanda A)');
for (const [q, p] of [['m=toString', 'm'], ['m=__proto__', 'm'], ['tipo=__proto__', 'tipo'], ['tipo=constructor', 'tipo'],
  ['muni=constructor', 'muni'], ['muni=__proto__', 'muni'], ['grupo=__proto__', 'grupo'], ['grupo=toString', 'grupo'],
  ['pag=toString', 'pag'], ['pag=__proto__', 'pag'], ['prov=constructor', 'prov'], ['prov=__proto__', 'prov'],
  ['prov=hasOwnProperty', 'prov'], ['m=valueOf', 'm']]) {
  await run('control', '?' + q, bad(p));
}
for (const h of ['__proto__', 'constructor']) {
  await run('control', '#p=' + h, ['del enlace no está en este corte']);
}

console.log('(b2) H1 después de cargar: Mi lista guardada, cambio de ancla y Atrás');
{
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('visor-absorcion-co2:mi-lista', JSON.stringify(['__proto__', 'constructor', 'toString'])); } catch (e) {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pages a[aria-current="page"]', { timeout: 5000 });
  await page.waitForTimeout(300);
  const body = await page.evaluate(() => document.body.innerText);
  const favOk = /3 proyectos guardados en Mi lista ya no están/.test(body);
  await page.evaluate(() => { location.hash = '#p=__proto__'; });
  await page.waitForTimeout(300);
  const sheetOpen = await page.evaluate(() => !!document.querySelector('#sheet:not([hidden])'));
  await page.evaluate(() => { history.pushState(null, '', '?pag=__proto__'); history.pushState(null, '', '?pag=promotores'); history.back(); });
  await page.waitForTimeout(400);
  const pag = await page.$eval('#pages a[aria-current="page"]', (a) => a.dataset.pag).catch(() => '');
  await ctx.close();
  const why = [];
  if (!favOk) why.push('Mi lista: sin aviso de 3 códigos ignorados');
  if (sheetOpen) why.push('#p=__proto__ abre una ficha');
  if (pag !== 'resumen') why.push('Atrás a pag=__proto__ deja la página «' + pag + '»');
  if (errors.length) why.push('consola: ' + errors[0].slice(0, 90));
  if (why.length) { failures.push('después de cargar'); console.log('  ✗ ' + why.join(' | ')); }
  else console.log('  ✓ Mi lista con __proto__/constructor/toString: se ignoran con aviso; #p=__proto__ no abre ficha; Atrás a pag=__proto__ → Resumen; consola limpia');
}

console.log('(b3) Campo «Municipio» con nombres de Object.prototype tecleados (revisión del 28/11/2026)');
for (const t of ['constructor', '__proto__']) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + '?pag=proyectos', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#pages a[aria-current="page"]', { timeout: 5000 });
  if (!(await page.isVisible('#f-muni')) && (await page.isVisible('#f-more-btn'))) await page.click('#f-more-btn');
  await page.fill('#f-muni', t);
  await page.dispatchEvent('#f-muni', 'change');
  await page.waitForTimeout(300);
  const invalid = await page.getAttribute('#f-muni', 'aria-invalid');
  const kpi = await page.$eval('.kpi .v', (v) => v.textContent);
  await ctx.close();
  const why = [];
  if (errors.length) why.push('consola: ' + errors[0].slice(0, 90));
  if (invalid !== 'true') why.push('no se marca como no válido');
  if (!kpi.startsWith('1.377')) why.push('KPI «' + kpi + '»');
  if (why.length) { failures.push('muni ' + t); console.log('  ✗ «' + t + '»: ' + why.join(' | ')); }
  else console.log('  ✓ «' + t + '»: se marca como no válido, 1.377 proyectos y consola limpia');
}

console.log('(c) H12: sin JavaScript (arreglado en la revisión del 28/11/2026)');
{
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const body = await page.evaluate(() => document.body.innerText).catch(() => '');
  const ns = await page.$$eval('noscript', (n) => n.length);
  await ctx.close();
  if (ns && /necesita JavaScript/.test(body) && /Excel de los proyectos de absorción/.test(body)) console.log('  ✓ sin JS: el <noscript> explica que hace falta JavaScript y enlaza al registro del MITECO');
  else { failures.push('noscript'); console.log('  ✗ sin JS: no hay <noscript> o no se ve el mensaje'); }
}

console.log('(c2) H12: si el arranque falla, aviso en la página (se simula un payload ilegible)');
{
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.addInitScript(() => {
    const parse = JSON.parse;
    JSON.parse = function (s) { if (typeof s === 'string' && s.length > 100000) throw new SyntaxError('payload ilegible (prueba)'); return parse.apply(this, arguments); };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const box = await page.$('.start-error[role="alert"]');
  const txt = box ? await box.textContent() : '';
  const href = box ? await box.$eval('a', (a) => a.href).catch(() => '') : '';
  await ctx.close();
  if (box && /No se ha podido cargar el visor/.test(txt) && /miteco\.gob\.es/.test(href) && !errors.length)
    console.log('  ✓ aviso «No se ha podido cargar el visor…» con enlace al MITECO, sin error sin capturar');
  else { failures.push('arranque'); console.log('  ✗ aviso: ' + (txt || 'no aparece') + ' | enlace ' + href + ' | errores ' + errors.join(' | ')); }
}

await browser.close();
console.log('\nPendientes (hallazgos sin arreglar): ' + pending.length);
if (failures.length) { console.log('FALLOS: ' + failures.join(', ')); process.exit(1); }
console.log('Todo bien (salvo los pendientes)');
