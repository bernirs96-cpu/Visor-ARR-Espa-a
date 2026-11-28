// Páginas del visor (Resumen, Proyectos, Promotores, Método): navegación, URL, historial,
// enlaces a notas de método y que ninguna idea se repita entre paneles.
// Uso: npm run check:paginas  (usa el Chrome o Edge instalado)
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots');
mkdirSync(shots, { recursive: true });
const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const es = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(v));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [];
const check = (cond, okMsg, badMsg) => { if (cond) console.log('  ✓ ' + okMsg); else { failures.push(badMsg || okMsg); console.log('  ✗ ' + (badMsg || okMsg)); } };
const settle = (p, ms = 250) => p.waitForTimeout(ms);

async function open(url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1360, height: 900 }, colorScheme: opts.scheme || 'light' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await settle(page, 400);
  return page;
}
const visible = (page) => page.evaluate(() => [...document.querySelectorAll('main > [data-pag]')].filter((n) => !n.hidden).map((n) => n.id || n.className.split(' ')[0]));
const current = (page) => page.getAttribute('#pages a[aria-current="page"]', 'data-pag');

console.log('Páginas');
{
  const page = await open(BASE);
  check(await current(page) === 'resumen' && JSON.stringify(await visible(page)) === JSON.stringify(['filters', 'summary', 'panel', 'anios', 'concentracion']),
    'sin parámetros: Resumen (filtros, estado, mapa, años, concentración)', 'Resumen: ' + (await visible(page)).join(', '));
  const kpis = await page.locator('.kpi .l').allTextContents();
  check(JSON.stringify(kpis) === JSON.stringify(['Proyectos', 'Superficie', 'Cedibles con saldo']),
    'KPIs sin las toneladas que ya da la barra de estado', 'KPIs: ' + kpis.join(' / '));
  const legend = await page.locator('#ab-legend').innerText();
  check(legend.includes(es(data.meta.cabecera.retirada)) && legend.includes(es(data.meta.cabecera.disponible)), 'retiradas y disponibles, una vez: en la barra de estado');
  check(!(await page.locator('#av-exante').isHidden()) && (await page.locator('#concentracion .aviso').count()) === 0,
    'el aviso ex ante va junto a la barra de estado, no en Concentración');
  check(!(await page.locator('#ab-note').innerText()).includes('Ex ante'), 'la nota de la barra no repite el «ex ante» del aviso');
  check((await page.locator('#ynote').innerText()).match(/son de \d{4}-\d{4}/) === null, 'la nota del gráfico por años no repite el par de años del aviso de cesión');
  check((await page.locator('.res-note, #filtered, #tview').count()) === 0, 'sin la nota de resolución de la cabecera, la etiqueta «Filtrado» ni el interruptor Proyectos | Promotores');
  await page.screenshot({ path: resolve(shots, 'pag-resumen.png'), fullPage: true });

  await page.click('#pages a[data-pag="proyectos"]'); await settle(page);
  check(await current(page) === 'proyectos' && JSON.stringify(await visible(page)) === JSON.stringify(['filters', 'tabla']) && page.url().includes('pag=proyectos'),
    'Proyectos: filtros y tabla; la URL lleva pag=proyectos', 'Proyectos: ' + (await visible(page)).join(', ') + ' ' + page.url());
  check(await page.title() === 'Proyectos · Absorción de CO₂ en España' && (await page.locator('#h-table').innerText()) === 'Proyectos', 'título del documento y de la tabla');
  check(await page.locator('#tbody tr').count() > 0, 'la tabla se pinta al mostrarse');
  check((await page.locator('#t-count').textContent()) === '', 'la tabla no repite el recuento del estado de los filtros');
  await page.screenshot({ path: resolve(shots, 'pag-proyectos.png') });

  await page.selectOption('#f-ces', 'S'); await settle(page);
  const href = await page.getAttribute('#pages a[data-pag="resumen"]', 'href');
  check(href === '?ces=S' && (await page.getAttribute('#pages a[data-pag="metodo"]', 'href')) === '?pag=metodo&ces=S', 'los enlaces de las páginas llevan los filtros', 'href: ' + href);

  await page.click('#pages a[data-pag="promotores"]'); await settle(page);
  check(await current(page) === 'promotores' && (await page.locator('#h-table').innerText()) === 'Promotores' && await page.locator('#ptbody tr').count() > 0
    && (await page.locator('#f-status').innerText()).includes('Cede (SÍ)'), 'Promotores: su tabla, con el filtro que venía de Proyectos');
  await page.locator('#ptbody button[data-p]').first().click(); await settle(page);
  check(await current(page) === 'proyectos' && (await page.locator('#f-status').innerText()).includes('Promotor:') && await page.evaluate(() => document.activeElement.id) === 'h-table',
    'pulsar un promotor lleva a Proyectos con su chip y el foco en el título');

  await page.goBack(); await settle(page);
  check(await current(page) === 'promotores', 'Atrás vuelve a Promotores');
  await page.goBack(); await settle(page);
  check(await current(page) === 'proyectos', 'Atrás otra vez: Proyectos');

  await page.click('#pages a[data-pag="metodo"]'); await settle(page);
  check(JSON.stringify(await visible(page)) === JSON.stringify(['metodo']), 'Método: solo las notas, sin filtros');
  await page.screenshot({ path: resolve(shots, 'pag-metodo.png'), fullPage: true });
  check(page.errors.length === 0, 'sin errores de consola', 'errores: ' + page.errors.join(' | '));
}

console.log('Notas de método');
{
  const page = await open(BASE + '?pag=proyectos&ces=-');
  await page.click('#av-ces a[href="#n-sin-dato"]'); await settle(page, 400);
  const st = await page.evaluate(() => ({ id: document.activeElement.id, top: document.getElementById('n-sin-dato').getBoundingClientRect().top }));
  check(await current(page) === 'metodo' && st.id === 'n-sin-dato' && st.top >= -2 && st.top < 200, 'el enlace del aviso abre Método en la nota, con el foco en ella', JSON.stringify(st));
  await page.goBack(); await settle(page);
  check(await current(page) === 'proyectos', 'Atrás vuelve a la tabla');
  const cold = await open(BASE + '#n-prevista');
  check(await current(cold) === 'metodo' && await cold.evaluate(() => document.activeElement.id) === 'n-prevista', 'un enlace directo a #n-prevista abre Método');
  const notes = await cold.locator('#notes dt').allInnerTexts();
  const dup = notes.filter((t, i) => notes.indexOf(t) !== i);
  check(dup.length === 0 && !notes.includes('Resolución') && !notes.includes('Por confirmar con el promotor') && !notes.includes('Fichas') && !notes.includes('Bajas'),
    'notas sin títulos repetidos ni solapados (ubicación, cesión, fichas y bajas en una nota cada una)', 'notas: ' + notes.join(' / '));
  const txt = await cold.locator('#notes').innerText();
  check((txt.match(/nunca en la parcela|no en la parcela/g) || []).length === 1, '«en la parcela» una sola vez en las notas');
  check(!/no se agrupan sociedades vinculadas entre sí\./.test(txt) || !txt.includes('Agrupar sociedades vinculadas'), 'la nota de promotores no se contradice con la de grupos');
}

console.log('Enlaces antiguos y valores no válidos');
{
  const page = await open(BASE + '?tabla=promotores');
  check(await current(page) === 'promotores' && page.url().includes('pag=promotores') && !page.url().includes('tabla='), '«tabla=promotores» abre la página de promotores');
  const bad = await open(BASE + '?pag=zz');
  check(await current(bad) === 'resumen' && (await bad.locator('#notice').innerText()).includes('pag'), '«pag» no válido: Resumen y aviso');
  const sheet = await open(BASE + '?pag=promotores#p=' + encodeURIComponent(data.rows[0][data.fields.indexOf('codigo_pa')]));
  check(!(await sheet.locator('#sheet').isHidden()) && await current(sheet) === 'promotores', 'la ficha se abre desde un enlace en cualquier página');
}

console.log('Móvil');
{
  const page = await open(BASE, { width: 375, scheme: 'dark' });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(ov <= 0, 'sin desborde horizontal a 375 px', 'desborde ' + ov);
  await page.screenshot({ path: resolve(shots, 'pag-resumen-movil-oscuro.png') });
  await page.click('#pages a[data-pag="proyectos"]'); await settle(page);
  check(await page.locator('#cards li').count() > 0, 'Proyectos en móvil: tarjetas');
}

await browser.close();
if (failures.length) { console.log(`\n${failures.length} fallo(s)`); process.exit(1); }
console.log('\nTodo bien');
