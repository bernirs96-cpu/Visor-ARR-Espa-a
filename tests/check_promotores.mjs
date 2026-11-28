// Lote 4: vista de promotores, gráfico de inscripciones por año y etiqueta «Filtrado», en Chrome
// headless sobre dist/index.html. Uso: npm run check:promotores (usa el Chrome instalado).
import { chromium } from 'playwright-core';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots');
mkdirSync(shots, { recursive: true });

const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const F = Object.fromEntries(data.fields.map((k, i) => [k, i]));
const es = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(v));
const num = (s) => +String(s).replace(/[^\d]/g, '');
const year = (r) => (r[F.fecha] ? +r[F.fecha].slice(0, 4) : null);
const CR = data.provincias.find((p) => p.name === 'Ciudad Real').code;

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [];
const fail = (m) => { failures.push(m); console.log('  ✗ ' + m); };
const ok = (m) => console.log('  ✓ ' + m);
const check = (cond, good, bad) => (cond ? ok(good) : fail(bad));

async function open(url, { width = 1360, scheme = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await page.waitForSelector('#pages a[aria-current="page"]');
  await page.waitForTimeout(300);
  return page;
}
const settle = (page, ms = 300) => page.waitForTimeout(ms);
// Páginas: Resumen (KPIs, gráfico por años), Proyectos y Promotores (tablas), Método (notas).
const go = async (page, p) => { await page.click(`#pages a[data-pag="${p}"]`); await settle(page, 200); };
const pag = (page) => page.getAttribute('#pages a[aria-current="page"]', 'data-pag');
// Los selectores de años están en «Más filtros» (plegado): se cambian como lo haría el usuario, con su evento change.
const pickY = (page, sel, v) => page.$eval(sel, (s, v) => { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const kpis = (page) => page.locator('.kpi .v').allTextContents().then((a) => a.map((s) => num(s.split(/\s/)[0])));
const params = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
// Suma esperada desde data.json: proyectos, ha, prevista, retirada, disponible, cedible con saldo.
function totals(rows) {
  const t = { n: rows.length, ha: 0, prev: 0, ret: 0, disp: 0, ofert: 0, prom: new Set(rows.map((r) => r[F.promotor])).size };
  rows.forEach((r) => {
    t.ha += r[F.ha]; t.prev += r[F.prevista]; t.ret += r[F.retirada]; t.disp += r[F.disponible];
    if (r[F.cesion] === 'S' && r[F.disponible] > 0) t.ofert += r[F.disponible];
  });
  return t;
}
const foot = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ptfoot td[data-k]:not(.tha)')]
  .map((td) => [td.dataset.k, +td.textContent.replace(/\D/g, '')])));
// Todas las filas de la tabla de promotores (recorre las páginas) y vuelve a la primera.
async function allProm(page) {
  const out = [];
  for (let g = 0; g < 20; g++) {
    // filas de primer nivel: promotores y grupos (las sociedades desplegadas de un grupo no cuentan)
    out.push(...await page.evaluate(() => [...document.querySelectorAll('#ptbody tr[data-p]:not(.gm), #ptbody tr[data-g], #pcards > li[data-p], #pcards > li[data-g]')]
      .filter((n) => n.offsetParent !== null).map((n) => (n.dataset.g !== undefined ? 'g' + n.dataset.g : +n.dataset.p))));
    const next = page.locator('#pager button[data-p="next"]:not([disabled])');
    if (!(await next.count())) break;
    await next.click();
  }
  while (await page.locator('#pager button[data-p="prev"]:not([disabled])').count()) await page.locator('#pager button[data-p="prev"]').click();
  return out;
}
async function allProjects(page) {
  const out = [];
  for (let g = 0; g < 30; g++) {
    out.push(...await page.evaluate(() => [...document.querySelectorAll('#tbody tr[data-i], #cards li[data-i]')]
      .filter((n) => n.offsetParent !== null).map((n) => +n.dataset.i)));
    const next = page.locator('#pager button[data-p="next"]:not([disabled])');
    if (!(await next.count())) break;
    await next.click();
  }
  while (await page.locator('#pager button[data-p="prev"]:not([disabled])').count()) await page.locator('#pager button[data-p="prev"]').click();
  return out;
}
// Suma de las barras: la tabla del gráfico (columna Total) y las aria-label de los botones.
const barSum = (page) => page.evaluate(() => [...document.querySelectorAll('#ytable tbody tr')]
  .reduce((s, tr) => s + +tr.lastElementChild.textContent.replace(/\D/g, ''), 0));
const barLabels = (page) => page.evaluate(() => [...document.querySelectorAll('#ychart [data-y]')].map((g) => g.getAttribute('aria-label')));
const shown = (page) => page.evaluate(() => +document.querySelector('#f-status .count b').textContent.replace(/\D/g, ''));

// ---------------------------------------------------------------- (a) tabla de promotores = KPIs
console.log('(a) promotores: suma = KPIs');
{
  const page = await open(BASE);
  const all = totals(data.rows);
  await go(page, 'promotores');
  const ft = await foot(page), k = await kpis(page), ids = await allProm(page);
  check(ids.length === 460 && new Set(ids).size === 460, '460 promotores en la tabla, sin repetir', `promotores: ${ids.length}`);
  check(ft.n === all.n && ft.n === k[0] && ft.ha === Math.round(all.ha) && ft.prev === Math.round(all.prev) && ft.ret === Math.round(all.ret) && ft.disp === Math.round(all.disp),
    `total de la tabla = KPIs: ${es(ft.n)} · ${es(ft.ha)} ha · ${es(ft.prev)} · ${es(ft.ret)} · ${es(ft.disp)} t`, 'total ≠ KPIs: ' + JSON.stringify([ft, k]));
  check(ft.ofert === 1298974, `cedible con saldo: ${es(ft.ofert)} t (842 proyectos)`, 'cedible: ' + ft.ofert);
  const conc = await page.locator('#conc').innerText();
  check(conc === 'Los 10 promotores con más proyectos reúnen el 33,2 % de los proyectos. Los 10 con más toneladas cedibles reúnen el 48,9 % de ellas. 283 de 460 promotores tienen un solo proyecto.',
    'concentración: «' + conc + '»', 'concentración: ' + conc);
  const cartera = await page.evaluate(() => [...document.querySelectorAll('#ptbody .nm')].map((b) => b.textContent));
  // (las carteras pueden caer en otras páginas: se buscan ordenando por nombre)
  await page.click('#pthead button[data-pk="name"]'); await settle(page);
  const names = [];
  for (let g = 0; g < 6; g++) {
    names.push(...await page.locator('#ptbody .nm').allInnerTexts());
    const next = page.locator('#pager button[data-p="next"]:not([disabled])');
    if (!(await next.count())) break; await next.click();
  }
  const carteras = names.filter((n) => /^CARTERA /i.test(n));
  check(carteras.length === 5, 'las 5 «Cartera …» siguen separadas: ' + carteras.join(' · '), 'carteras: ' + carteras.join(' · '));
  check(names.join('|') === [...names].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })).join('|'), 'orden por nombre A→Z', 'orden por nombre roto');
  check(cartera.length === 100, 'paginada de 100 en 100', 'filas por página: ' + cartera.length);

  // Con provincia Ciudad Real: 3 promotores y 12 proyectos.
  await page.selectOption('#f-prov', CR); await settle(page);
  const crRows = data.rows.filter((r) => r[F.prov] === CR), crT = totals(crRows);
  const ft2 = await foot(page), k2 = await kpis(page), ids2 = await allProm(page);
  check(ids2.length === 3 && ft2.n === 12 && k2[0] === 12 && crT.prom === 3, 'Ciudad Real: 3 promotores, 12 proyectos', `Ciudad Real: ${ids2.length} promotores, ${ft2.n} proyectos`);
  check(ft2.ha === Math.round(crT.ha) && ft2.disp === Math.round(crT.disp) && ft2.ha === k2[1] && ft2.ofert === k2[2], 'Ciudad Real: total de la tabla = KPIs', 'Ciudad Real total ≠ KPIs');
  // Otra combinación: años + cesión
  await page.selectOption('#f-prov', ''); await pickY(page, '#f-y0', '2022'); await pickY(page, '#f-y1', '2023'); await page.selectOption('#f-ces', 'S'); await settle(page);
  const sub = data.rows.filter((r) => year(r) >= 2022 && year(r) <= 2023 && r[F.cesion] === 'S'), subT = totals(sub);
  const ft3 = await foot(page), ids3 = await allProm(page);
  check(ft3.n === subT.n && ids3.length === subT.prom && ft3.prev === Math.round(subT.prev), `2022–2023 + cede: ${subT.prom} promotores, ${subT.n} proyectos = KPIs`, 'filtro años+cesión: ' + JSON.stringify([ft3, subT]));
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (b) clic en promotor
console.log('(b) clic en promotor → filtro exacto');
{
  const page = await open(BASE + '?pag=promotores');
  const btn = page.locator('#ptbody button.nm').first();
  const idx = +(await btn.getAttribute('data-p')), name = data.promotores[idx], key = data.promotor_keys[idx];
  await btn.click(); await settle(page);
  const st = (await page.locator('#f-status').innerText()).replace(/\s+/g, ' ');
  const tv = await pag(page);
  const q = await params(page), rows = await allProjects(page);
  const expect = data.rows.map((r, i) => [r, i]).filter(([r]) => r[F.promotor] === idx).map(([, i]) => i);
  check(st.includes('Promotor: ' + name + ' ×') || st.includes('Promotor: ' + name), `chip «Promotor: ${name} ×»`, 'estado: ' + st);
  check(tv === 'proyectos' && (await page.locator('#h-table').innerText()) === 'Proyectos', 'pasa a la página Proyectos', 'página: ' + tv);
  check(q.prom === key && q.pag === 'proyectos' && !q.tabla, `URL prom=${encodeURIComponent(key)}`, 'URL: ' + JSON.stringify(q));
  check(rows.length === expect.length && rows.every((i) => expect.includes(i)), `filtro exacto: ${rows.length} proyectos, todos suyos`, `filtro: ${rows.length} vs ${expect.length}`);
  const url = await page.evaluate(() => location.href);
  const cold = await open(url);
  const st2 = (await cold.locator('#f-status').innerText()).replace(/\s+/g, ' '), rows2 = await allProjects(cold);
  check(st2 === st && JSON.stringify(rows2) === JSON.stringify(rows), 'recarga en frío: mismo chip y mismos proyectos', 'recarga: ' + st2);
  // La ficha usa el mismo filtro exacto.
  await cold.click('#f-clear'); await settle(cold);
  await cold.locator('#tbody tr[data-i="' + expect[0] + '"] button.nm').first().click().catch(async () => {
    await cold.goto(BASE + '?pag=proyectos#p=' + encodeURIComponent(data.rows[expect[0]][F.codigo_pa])); await cold.waitForSelector('#sheet:not([hidden])');
  });
  await cold.waitForSelector('#sheet:not([hidden])');
  await cold.click('#sheet [data-sh="prom"]'); await settle(cold);
  const q3 = await params(cold), rows3 = await allProjects(cold);
  check(q3.prom === key && rows3.length === expect.length, 'botón de promotor de la ficha: mismo filtro exacto y misma URL', 'ficha: ' + JSON.stringify(q3) + ' ' + rows3.length);
  // Un promotor con nombre con puntuación: la clave y el nombre crudo (enlaces antiguos) dan el mismo filtro.
  const ci = data.promotores.findIndex((n) => /^CARTERA PINUS/i.test(n));
  const a = await open(BASE + '?pag=proyectos&prom=' + encodeURIComponent(data.promotor_keys[ci]));
  const b = await open(BASE + '?pag=proyectos&prom=' + encodeURIComponent(data.promotores[ci]));
  const sa = await a.locator('#f-status').innerText(), sb = await b.locator('#f-status').innerText();
  check(sa === sb && sa.includes('Promotor: ' + data.promotores[ci]), `prom=${data.promotor_keys[ci]} y prom=${data.promotores[ci]} (enlace antiguo) → mismo filtro`, `${sa} / ${sb}`);
  check([page, cold, a, b].every((p) => p.errors.length === 0), 'consola limpia', 'consola: ' + [page, cold, a, b].flatMap((p) => p.errors).join(' | '));
  for (const p of [page, cold, a, b]) await p.context().close();
}

// ---------------------------------------------------------------- (c) ida y vuelta de la URL
console.log('(c) URL: tabla, prom, años y combinaciones');
{
  const key = data.promotor_keys[data.promotores.findIndex((n) => /^CARTERA QUERCUS/i.test(n))];
  const cases = [
    'pag=promotores',
    'pag=promotores&prov=' + CR,
    'pag=promotores&y0=2022&y1=2023&porden=disp&pdir=asc',
    'pag=promotores&ces=S&porden=name&graf=disp',
    'pag=proyectos&prom=' + encodeURIComponent(key) + '&y0=2023&y1=2024',
    'ccaa=Galicia&y0=2022&y1=2022&graf=prev',
    'pag=promotores&q=pinar&dmin=1000&porden=nprov'
  ];
  for (const c of cases) {
    const page = await open(BASE + '?' + c);
    const want = Object.fromEntries(new URLSearchParams(c));
    const got = await params(page);
    const state = async (p) => ({
      st: await p.locator('#f-status').innerText(), tv: await pag(p),
      gm: await p.getAttribute('#ymetric [aria-checked="true"]', 'data-k'), y: [await p.inputValue('#f-y0'), await p.inputValue('#f-y1')],
      sort: await p.evaluate(() => { const th = document.querySelector('#pthead th[aria-sort="ascending"], #pthead th[aria-sort="descending"]'); return th ? th.querySelector('button').dataset.pk + th.getAttribute('aria-sort') : ''; }),
      ids: await ({ promotores: allProm, proyectos: allProjects }[await pag(p)] || (async (x) => [await shown(x)]))(p)
    });
    const s1 = await state(page);
    const again = await open(await page.evaluate(() => location.href));
    const s2 = await state(again);
    const canon = (o) => JSON.stringify(Object.entries(o).sort());
    check(canon(got) === canon(want) && JSON.stringify(s1) === JSON.stringify(s2) && page.errors.length === 0,
      `?${decodeURIComponent(c)} → misma URL y mismo conjunto (${s1.ids.length}) al recargar`, `${c}: ${JSON.stringify(got)} ${JSON.stringify([s1.st, s2.st])} ${page.errors.join('|')}`);
    await page.context().close(); await again.context().close();
  }
  // Interactivo → URL → recarga.
  const page = await open(BASE);
  await page.selectOption('#f-ccaa', 'Castilla y León'); await pickY(page, '#f-y0', '2021'); await pickY(page, '#f-y1', '2024');
  await page.click('#ymetric button[data-k="disp"]'); await go(page, 'promotores'); await page.click('#pthead button[data-pk="disp"]'); await settle(page);
  const q = await params(page), ids = await allProm(page);
  const again = await open(await page.evaluate(() => location.href)), ids2 = await allProm(again);
  check(q.pag === 'promotores' && q.porden === 'disp' && q.graf === 'disp' && q.y0 === '2021' && JSON.stringify(ids) === JSON.stringify(ids2),
    `interacción → ${new URLSearchParams(q)} → mismos ${ids.length} promotores en el mismo orden`, 'interactivo: ' + JSON.stringify(q));
  // Valores desconocidos: se ignoran.
  const junk = await open(BASE + '?tabla=empresas&porden=x&pdir=up&graf=pie&prom=Nadie&y0=1990');
  const qj = await params(junk);
  check(Object.keys(qj).length === 0 && (await pag(junk)) === 'resumen' &&
    (await junk.getAttribute('#ymetric [aria-checked="true"]', 'data-k')) === 'n' && (await shown(junk)) === 1377,
    'valores desconocidos ignorados: vista por defecto, 1.377 proyectos', 'basura: ' + JSON.stringify(qj));
  // Enlaces antiguos (lote 3): siguen funcionando.
  const old = await open(BASE + '?prov=36&orden=ha&dir=asc&vista=muni');
  check((await shown(old)) === data.rows.filter((r) => r[F.prov] === '36').length && old.errors.length === 0, 'enlace antiguo ?prov=36&orden=ha&dir=asc&vista=muni sigue igual', 'enlace antiguo');
  for (const p of [page, again, junk, old]) await p.context().close();
}

// ---------------------------------------------------------------- (d) gráfico por año
console.log('(d) gráfico: suma de barras y clic');
{
  const page = await open(BASE);
  const labels = await barLabels(page);
  check((await barSum(page)) === 1377 && labels.length === 12, 'sin filtros: 12 barras (2015–2026) que suman 1.377', 'suma: ' + (await barSum(page)));
  check(labels.some((l) => l.startsWith('2022: 225 proyectos, 114 sin dato de cesión')), 'aria-label «2022: 225 proyectos, 114 sin dato de cesión…»', 'labels: ' + labels[7]);
  const note = await page.locator('#ynote').innerText();
  const metodo = await page.evaluate(() => document.getElementById('notes').textContent);
  check(note.includes('En 2022, 114 de 225 proyectos (51 %)') && !note.includes('142 de los 175') && metodo.includes('142 de los 175') && (await page.locator('#ylegend .yl-part').innerText()) === '2026*: parcial, hasta 30/09/2026',
    'nota: 2022, 114/225 (51 %); «142 de 175 en 2021-2022» solo en Método; leyenda «2026*: parcial, hasta 30/09/2026»', 'nota: ' + note);
  // Con filtros (salvo años): suma = proyectos filtrados.
  await page.selectOption('#f-ccaa', 'Galicia'); await settle(page);
  const gal = data.rows.filter((r) => data.provincias.find((p) => p.code === r[F.prov]).ccaa === 'Galicia').length;
  check((await barSum(page)) === gal && (await shown(page)) === gal, `Galicia: barras suman ${gal} = proyectos filtrados`, 'Galicia: ' + (await barSum(page)));
  // Clic en 2023 → y0 = y1 = 2023, en los selectores y en la URL; las barras siguen sumando lo mismo (no filtran por año).
  await page.locator('#ychart [data-y="2023"]').click(); await settle(page);
  const y = [await page.inputValue('#f-y0'), await page.inputValue('#f-y1')], q = await params(page);
  const g23 = data.rows.filter((r) => data.provincias.find((p) => p.code === r[F.prov]).ccaa === 'Galicia' && year(r) === 2023).length;
  check(y[0] === '2023' && y[1] === '2023' && q.y0 === '2023' && q.y1 === '2023', 'clic en 2023: selectores 2023–2023 y URL y0=y1=2023', 'clic: ' + JSON.stringify([y, q]));
  check((await shown(page)) === g23 && (await barSum(page)) === gal && (await page.getAttribute('#ychart [data-y="2023"]', 'aria-pressed')) === 'true',
    `filtra a ${g23} proyectos; el gráfico sigue mostrando todos los años (${gal})`, 'tras el clic: ' + (await shown(page)));
  check((await page.locator('#ychart .yb.out').count()) === 11, 'los otros 11 años, atenuados', 'atenuados: ' + (await page.locator('#ychart .yb.out').count()));
  await page.locator('#ychart [data-y="2023"]').click(); await settle(page);
  const y2 = [await page.inputValue('#f-y0'), await page.inputValue('#f-y1')], q2 = await params(page);
  check(y2[0] === '2015' && y2[1] === '2026' && !q2.y0 && !q2.y1 && (await shown(page)) === gal, 'segundo clic: vuelve a todos los años', 'reset: ' + JSON.stringify([y2, q2]));
  // Selector de años → gráfico sincronizado.
  await pickY(page, '#f-y0', '2024'); await pickY(page, '#f-y1', '2024'); await settle(page);
  check((await page.getAttribute('#ychart [data-y="2024"]', 'aria-pressed')) === 'true', 'selectores 2024–2024 → barra 2024 marcada', 'sync selector→gráfico');
  // Magnitud: Prevista y Disponible suman lo filtrado (todos los años).
  await page.click('#f-clear'); await settle(page);
  const all = totals(data.rows);
  await page.click('#ymetric button[data-k="prev"]'); await settle(page);
  const sp = await barSum(page);
  await page.click('#ymetric button[data-k="disp"]'); await settle(page);
  const sd = await barSum(page);
  check(Math.abs(sp - all.prev) <= 12 && Math.abs(sd - all.disp) <= 12, `Prevista ${es(sp)} y Disponible ${es(sd)} t (= KPIs, redondeo por año)`, `magnitudes: ${sp} ${sd}`);
  // Escala desde cero.
  const zero = await page.evaluate(() => document.querySelector('#ychart .ytick').textContent);
  check(zero === '0', 'eje desde 0', 'primer tick: ' + zero);
  // Agrupación es-ES también con 4 cifras
  const ticks = await page.evaluate(() => [...document.querySelectorAll('#ychart .ytick')].map((t) => t.textContent));
  check(ticks.some((t) => /^\d{1,3}(\.\d{3})+$/.test(t)), 'ticks con separador de miles: ' + ticks.join(' · '), 'ticks: ' + ticks.join(' · '));
  await page.click('#ymetric button[data-k="n"]'); await settle(page);
  const t4 = await page.evaluate(() => [...document.querySelectorAll('#ytable td')].map((t) => t.textContent));
  await page.click('#ymetric button[data-k="prev"]'); await settle(page);
  const t5 = await page.evaluate(() => [...document.querySelectorAll('#ytable td')].map((t) => t.textContent).filter((t) => /^\d{4}$|^\d\.\d{3}$/.test(t)));
  check(t5.every((t) => t.includes('.')), 'cifras de 4 dígitos con punto (p. ej. ' + (t5[0] || '—') + ')', 'sin agrupar: ' + t5.join(','));
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (e) estado de los filtros (sin etiqueta «Filtrado»)
console.log('(e) estado de los filtros');
{
  const page = await open(BASE);
  const lede0 = await page.locator('.lede').innerText();
  check((await page.locator('#filtered').count()) === 0, 'sin la etiqueta «Filtrado», que repetía los chips', 'sigue la etiqueta «Filtrado»');
  await page.selectOption('#f-prov', CR); await settle(page);
  let t = (await page.locator('#f-status').innerText()).replace(/\s+/g, ' ');
  check(t.startsWith('Mostrando 12 de 1.377') && t.includes('Ciudad Real'), '«' + t + '»', 'estado: ' + t);
  await page.selectOption('#f-ces', 'S'); await settle(page);
  const lede1 = await page.locator('.lede').innerText();
  check(lede0 === lede1, 'el texto de entrada no cambia', 'la entradilla cambió');
  await page.goto(BASE + '?y0=2022&y1=2022'); await settle(page);
  t = (await page.locator('#f-status').innerText()).replace(/\s+/g, ' ');
  check(t.startsWith('Mostrando 225 de 1.377') && t.includes('2022'), '«' + t + '» (desde la URL)', 'URL: ' + t);
  await page.locator('#ychart [data-y="2022"]').click(); await settle(page);
  check((await shown(page)) === 1377, 'quitar el año desde el gráfico: 1.377', 'tras el gráfico: ' + (await shown(page)));
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (f) teclado
console.log('(f) teclado');
{
  const page = await open(BASE);
  await page.focus('#pages a[data-pag="promotores"]');
  await page.keyboard.press('Enter'); await settle(page);
  check((await pag(page)) === 'promotores' && await page.locator('#ptable').isVisible(),
    'pestaña «Promotores» con Enter: abre su tabla', 'pestaña por teclado');
  // Ordenar por teclado
  await page.focus('#pthead button[data-pk="ha"]'); await page.keyboard.press('Enter'); await settle(page);
  check((await page.getAttribute('#pthead th:has(button[data-pk="ha"])', 'aria-sort')) === 'descending' && (await page.evaluate(() => document.activeElement.dataset.pk)) === 'ha',
    'Enter en «ha»: ordena (aria-sort) y conserva el foco', 'orden por teclado');
  // Fila de promotor: Tab hasta el nombre y Enter
  const first = page.locator('#ptbody button.nm').first(), idx = +(await first.getAttribute('data-p'));
  await first.focus(); await page.keyboard.press('Enter'); await settle(page);
  const st = await page.locator('#f-status').innerText();
  check(st.includes('Promotor: ' + data.promotores[idx]) && (await page.evaluate(() => document.activeElement.id)) === 'h-table',
    'Enter en un promotor: filtra y lleva el foco al título de la tabla', 'Enter promotor: ' + st);
  await page.click('#f-clear'); await settle(page);
  await go(page, 'resumen');
  // Barras: una sola parada de Tab, flechas, Inicio/Fin, Enter y Espacio.
  const stops = await page.locator('#ychart [data-y][tabindex="0"]').count();
  await page.focus('#ychart [data-y][tabindex="0"]');
  const f0 = await page.evaluate(() => document.activeElement.dataset.y);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  const f1 = await page.evaluate(() => document.activeElement.dataset.y);
  await page.keyboard.press('Home');
  const f2 = await page.evaluate(() => document.activeElement.dataset.y);
  await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter'); await settle(page);
  const y = await page.inputValue('#f-y0'), fa = await page.evaluate(() => document.activeElement.dataset.y);
  check(stops === 1 && f0 === '2026' && f1 === '2024' && f2 === '2015' && y === '2025' && fa === '2025',
    'barras: una parada de Tab; ←, Inicio, Fin; Enter selecciona 2025 y conserva el foco', `barras: ${stops} ${f0} ${f1} ${f2} ${y} ${fa}`);
  await page.keyboard.press(' '); await settle(page);
  check((await page.inputValue('#f-y0')) === '2015' && (await page.inputValue('#f-y1')) === '2026', 'Espacio en la misma barra: todos los años', 'espacio');
  // Magnitud del gráfico
  await page.focus('#ymetric button[aria-checked="true"]'); await page.keyboard.press('ArrowRight'); await settle(page);
  check((await page.getAttribute('#ymetric [aria-checked="true"]', 'data-k')) === 'prev', 'magnitud: → pasa a Prevista', 'magnitud teclado');
  // Tarjetas de promotor en móvil: botón alcanzable
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
  const m = await open(BASE + '?pag=promotores', { width: 400 });
  const card = m.locator('#pcards button.nm').first(), ci = +(await card.getAttribute('data-p'));
  await card.focus(); await m.keyboard.press('Enter'); await settle(m);
  check((await m.locator('#f-status').innerText()).includes('Promotor: ' + data.promotores[ci]) && await m.locator('#cards').isVisible(),
    '400 px: tarjeta de promotor con Enter → sus proyectos en tarjetas', 'tarjeta móvil');
  await m.context().close();
}

// ---------------------------------------------------------------- (g) grupos empresariales (tanda 5)
console.log('(g) grupos: interruptor, filas, filtro y URL');
const GKEYS = new Set(['CARTERA BETULA SL', 'CARTERA CASTANEA SL', 'CARTERA FAGUS SL', 'CARTERA PINUS SL', 'CARTERA QUERCUS SL', 'GRUPO SYLVESTRIS SL']);
const gIdx = new Set(data.promotor_keys.map((k, i) => [k, i]).filter(([k]) => GKEYS.has(k)).map(([, i]) => i));
const gRows = data.rows.map((r, i) => [r, i]).filter(([r]) => gIdx.has(r[F.promotor])).map(([, i]) => i);
const GREF = [168, 4202, 1543805, 236, 280461, 276319];
{
  const page = await open(BASE + '?pag=promotores');
  check(await page.locator('#gbar').isVisible() && (await page.getAttribute('#g-switch', 'aria-checked')) === 'false' && await page.locator('#gnote').isHidden(),
    'interruptor «Agrupar sociedades vinculadas» visible y desactivado por defecto', 'interruptor por defecto');
  const notes = await page.evaluate(() => document.getElementById('notes').textContent);
  check(notes.includes('Por defecto se muestran por sociedad') && notes.includes('Es una agrupación elaborada por el autor del visor, no un dato del MITECO') &&
    notes.includes('Solo se ha agrupado Grupo Sylvestris porque es el único grupo cuyas sociedades conoce el autor. [DECLARACIÓN_DE_AUTORÍA]'),
    'notas de método: apartado «Agrupaciones» con el criterio y el marcador [DECLARACIÓN_DE_AUTORÍA]', 'notas sin el apartado de agrupaciones');
  await page.click('#g-switch'); await settle(page);
  const q = await params(page), ids = await allProm(page), ft = await foot(page), k = await kpis(page);
  check((await page.getAttribute('#g-switch', 'aria-checked')) === 'true' && q.agrupar === '1', 'activado: aria-checked y agrupar=1 en la URL', 'activar: ' + JSON.stringify(q));
  check(ids.length === 455 && (await page.locator('#t-count').innerText()) === '455 filas: 454 sociedades tal como constan en el registro y Grupo Sylvestris (6 sociedades), el único conjunto que se agrupa', '455 filas (460 − 6 + 1)', 'filas: ' + ids.length);
  check(ft.n === 1377 && ft.ha === 28069 && ft.prev === 11315923 && ft.ret === 448440 && ft.disp === 1609011 && ft.ofert === 1298974 && k[0] === 1377,
    'agrupado: el total sigue siendo el de los KPIs globales', 'total agrupado: ' + JSON.stringify(ft));
  const kSub = await page.locator('.kpi .s').first().textContent();
  check(kSub.startsWith('460 promotores'), 'KPI: «460 promotores» (sociedades del registro)', 'KPI: ' + kSub);
  const grow = page.locator('#ptbody tr.grp').first();
  const gcells = await grow.locator('td.n:not(.tha)').allInnerTexts();
  check(JSON.stringify(gcells.slice(0, 6).map(num)) === JSON.stringify(GREF) && gcells[6].startsWith('14') && gcells[7] === '2019–2026',
    'fila de grupo: 168 · 4.202 ha · 1.543.805 · 236 · 280.461 · 276.319 t · 14 provincias · 2019–2026', 'fila de grupo: ' + gcells.join(' | '));
  const AVISO = 'Agrupación elaborada por el autor del visor; no es un dato del MITECO. Criterio: información directa del autor.';
  check((await grow.locator('.badge').innerText()) === 'grupo' && (await grow.locator('.badge').getAttribute('title')) === AVISO && (await page.locator('#ptbody tr.grp').count()) === 1,
    'marca «grupo» con el aviso de autoría y una sola fila de grupo', 'marca de grupo');
  check(await page.locator('#gnote').isVisible() && (await page.locator('#gnote').innerText()) === AVISO, 'nota fija bajo la tabla: «' + AVISO + '»', 'nota de grupo');
  check((await grow.locator('.g-split').count()) === 0, 'sin sociedades para terceros: sin desglose propias/terceros', 'desglose sin terceros');
  const conc = await page.locator('#conc').innerText();
  check(/^Los 10 promotores o grupos con más proyectos reúnen el [\d,]+ % de los proyectos\. Los 10 con más toneladas cedibles reúnen el [\d,]+ % de ellas\. 283 de 455 promotores o grupos tienen un solo proyecto\.$/.test(conc),
    'concentración agrupada (el grupo cuenta como uno): «' + conc + '»', 'concentración agrupada: ' + conc);
  // Desplegable con las sociedades y sus cifras, que suman la fila del grupo.
  const tog = grow.locator('.g-tog');
  check((await tog.getAttribute('aria-expanded')) === 'false' && (await page.locator('#ptbody tr.gm:visible').count()) === 0, 'sociedades plegadas al principio', 'plegado');
  await tog.click(); await settle(page);
  const mem = await page.evaluate(() => [...document.querySelectorAll('#ptbody tr.gm')].filter((t) => !t.hidden)
    .map((t) => [...t.querySelectorAll('td.n:not(.tha)')].slice(0, 6).map((td) => +td.textContent.replace(/\D/g, ''))));
  const msum = mem.reduce((s, r) => s.map((v, i) => v + r[i]), [0, 0, 0, 0, 0, 0]);
  check(mem.length === 6 && (await page.locator('#ptbody .g-tog').getAttribute('aria-expanded')) === 'true' && (await page.evaluate(() => document.activeElement.classList.contains('g-tog'))),
    'desplegado: 6 sociedades, aria-expanded y foco en el botón', 'desplegar: ' + mem.length);
  check(msum[0] === 168 && Math.abs(msum[1] - 4202) <= 3 && msum[2] === 1543805 && msum[3] === 236 && msum[4] === 280461 && msum[5] === 276319,
    'las 6 sociedades suman la fila del grupo (ha con redondeo por fila)', 'suma sociedades: ' + msum.join(' · '));
  // Clic en una sociedad: filtro exacto por promotor (se sigue pudiendo filtrar por sociedad).
  const m0 = page.locator('#ptbody tr.gm button.nm').first(), mi = +(await m0.getAttribute('data-p'));
  await m0.click(); await settle(page);
  const st1 = (await page.locator('#f-status').innerText()).replace(/\s+/g, ' ');
  check(st1.includes('Promotor: ' + data.promotores[mi]) && (await params(page)).prom === data.promotor_keys[mi] && (await shown(page)) === data.rows.filter((r) => r[F.promotor] === mi).length,
    `sociedad del grupo → filtro exacto «Promotor: ${data.promotores[mi]}»`, 'clic sociedad: ' + st1);
  // Clic en el grupo: filtro exacto por grupo, chip y URL; recarga en frío.
  await page.click('#f-clear'); await go(page, 'promotores');
  await page.locator('#ptbody tr.grp button.nm').click(); await settle(page);
  const st2 = (await page.locator('#f-status').innerText()).replace(/\s+/g, ' '), q2 = await params(page), rows2 = await allProjects(page);
  check(st2.includes('Grupo: Grupo Sylvestris ×') && q2.grupo === 'grupo-sylvestris' && q2.agrupar === '1' && q2.pag === 'proyectos',
    'clic en el grupo: chip «Grupo: Grupo Sylvestris ×», URL grupo=grupo-sylvestris&agrupar=1, vista Proyectos', 'grupo: ' + st2 + ' ' + JSON.stringify(q2));
  check(rows2.length === 168 && rows2.every((i) => gRows.includes(i)) && JSON.stringify(await kpis(page)) === JSON.stringify([GREF[0], GREF[1], GREF[5]]),
    'filtro exacto por grupo: 168 proyectos, todos de sus 6 sociedades; KPIs del grupo', 'filtro grupo: ' + rows2.length + ' ' + JSON.stringify(await kpis(page)));
  check((await page.locator('.kpi .s').first().textContent()).startsWith('6 promotores'), 'KPI con el grupo: «6 promotores» (sociedades)', 'KPI grupo');
  const cold = await open(BASE + '?pag=proyectos&agrupar=1&grupo=grupo-sylvestris');
  const st3 = (await cold.locator('#f-status').innerText()).replace(/\s+/g, ' '), rows3 = await allProjects(cold);
  check(st3 === st2 && JSON.stringify(rows3) === JSON.stringify(rows2) && (await params(cold)).grupo === 'grupo-sylvestris',
    'recarga en frío con pag=proyectos&agrupar=1&grupo=grupo-sylvestris: mismo chip y mismos 168 proyectos', 'recarga grupo: ' + st3);
  await go(cold, 'promotores');
  check((await cold.getAttribute('#g-switch', 'aria-checked')) === 'true' && (await allProm(cold)).length === 1, 'tras recargar, la vista de promotores sigue agrupada (1 fila)', 'recarga agrupada');
  await cold.click('#f-status button[data-clear="grupo"]'); await settle(cold);
  check((await shown(cold)) === 1377 && !(await params(cold)).grupo, 'la × del chip quita el filtro de grupo', 'quitar chip grupo');
  await cold.click('#g-switch'); await settle(cold);
  check((await allProm(cold)).length === 460 && !(await params(cold)).agrupar && await cold.locator('#gnote').isHidden(), 'desactivado: 460 promotores, sin agrupar en la URL ni nota', 'desactivar');
  await cold.focus('#g-switch'); await cold.keyboard.press('Space'); await settle(cold);
  check((await cold.getAttribute('#g-switch', 'aria-checked')) === 'true' && (await cold.evaluate(() => document.activeElement.id)) === 'g-switch', 'Espacio en el interruptor lo activa y conserva el foco', 'teclado interruptor');
  await cold.selectOption('#f-ccaa', 'Castilla y León'); await settle(cold);
  const ft4 = await foot(cold), k4 = await kpis(cold);
  check(ft4.n === k4[0] && ft4.ha === k4[1] && ft4.ofert === k4[2], `Castilla y León agrupado: total = KPIs (${k4[0]} proyectos)`, 'CyL agrupado: ' + JSON.stringify([ft4, k4]));
  const solo = await open(BASE + '?grupo=grupo-sylvestris');
  check((await shown(solo)) === 168 && !(await params(solo)).agrupar, '?grupo=… sin agrupar=1 también filtra (168)', 'grupo sin agrupar');
  check([page, cold, solo].every((p) => p.errors.length === 0), 'consola limpia', 'consola: ' + [page, cold, solo].flatMap((p) => p.errors).join(' | '));
  for (const p of [page, cold, solo]) await p.context().close();
}

// ---------------------------------------------------------------- (g2) relación propia / desarrollado para (tanda 11)
console.log('(g2) grupos: sociedades propias y desarrolladas para terceros');
{
  const SYL = ['GRUPO SYLVESTRIS, S.L.', 'CARTERA FAGUS S.L.', 'CARTERA QUERCUS SL', 'CARTERA BÉTULA S.L.', 'CARTERA CASTANEA, S.L.', 'CARTERA PINUS, S.L.'];
  const REP = 'REPSOL IMPACTO SOCIAL SL';
  const idx = (n) => data.promotores.indexOf(n);
  const groupRow = (page) => page.evaluate(() => {
    const g = document.querySelector('#ptbody tr.grp');
    return { cells: [...g.querySelectorAll('td.n:not(.tha)')].slice(0, 6).map((t) => t.textContent), split: g.querySelector('.g-split')?.textContent || '' };
  });
  const rels = (page) => page.evaluate(() => [...document.querySelectorAll('#ptbody tr.gm')].map((t) => [+t.dataset.p, t.querySelector('.rel').textContent]));
  // 1) Por defecto (MOSTRAR_DESARROLLADOS_PARA = false)
  const page = await open(BASE + '?pag=promotores');
  const loose = await allProm(page);
  check(SYL.concat(REP).every((n) => loose.includes(idx(n))) && !loose.some((x) => typeof x === 'string'),
    'sin agrupar: las 6 sociedades de Sylvestris (Carteras incluidas) y Repsol Impacto Social, sueltas', 'sin agrupar: faltan sociedades sueltas');
  await page.click('#g-switch'); await settle(page);
  const g1 = await groupRow(page);
  check(g1.cells.join(' | ') === '168 | 4.202 | 1.543.805 | 236 | 280.461 | 276.319' && g1.split === '',
    'false: grupo con 168 proyectos, 1.543.805 t previstas, 236 retiradas, 280.461 disponibles y 276.319 cedibles; sin desglose', 'false: ' + JSON.stringify(g1));
  await page.locator('#ptbody .g-tog').click(); await settle(page);
  const r1 = await rels(page);
  check(r1.length === 6 && r1.every(([, t]) => t === 'propia') && !r1.some(([i]) => i === idx(REP)) && (await allProm(page)).includes(idx(REP)),
    'false: 6 sociedades «propia»; Repsol Impacto Social sigue suelta, fuera del grupo', 'false: ' + JSON.stringify(r1));
  await page.context().close();
  // 2) Generado con --mostrar-desarrollados-para (MOSTRAR_DESARROLLADOS_PARA = true)
  const dir = mkdtempSync(resolve(tmpdir(), 'visor-dp-'));
  const out = resolve(dir, 'dist');
  const r = spawnSync(resolve(root, '.venv/Scripts/python.exe'), [resolve(root, 'scripts/prep.py'), '--mostrar-desarrollados-para', '--out', out],
    { cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  check(r.status === 0 && /Grupo Sylvestris \(7 sociedades, 1 de ellas desarrolladas para terceros\)/.test(r.stdout), 'generado con --mostrar-desarrollados-para', 'build dp: ' + r.status + ' ' + (r.stderr || '').slice(0, 300));
  const dp = await open(pathToFileURL(resolve(out, 'index.html')).href + '?pag=promotores&agrupar=1');
  const g2 = await groupRow(dp);
  check(g2.cells.join(' | ') === '187 | 4.554 | 1.656.205 | 431 | 300.701 | 276.891' &&
    g2.split === 'propias: 168 proyectos, 276.319 t cedibles · desarrolladas para terceros: 19 proyectos, 572 t cedibles',
    'true: grupo con 187 proyectos, 1.656.205 t previstas, 300.701 disponibles y 276.891 cedibles; desglose «' + g2.split + '»', 'true: ' + JSON.stringify(g2));
  await dp.locator('#ptbody .g-tog').click(); await settle(dp);
  const r2 = await rels(dp);
  check(r2.length === 7 && r2.filter(([, t]) => t === 'propia').length === 6 && JSON.stringify(r2[6]) === JSON.stringify([idx(REP), 'desarrollado para']),
    'true: 6 «propia» y Repsol Impacto Social «desarrollado para», al final', 'true: ' + JSON.stringify(r2));
  for (const scheme of ['light', 'dark']) {
    const sp = await open(pathToFileURL(resolve(out, 'index.html')).href + '?pag=promotores&agrupar=1', { scheme });
    await sp.locator('#ptbody .g-tog').click(); await settle(sp);
    await sp.locator('#tabla').screenshot({ path: resolve(shots, `tanda11-grupo-dp-1360-${scheme}.png`) });
    await sp.context().close();
  }
  check(dp.errors.length === 0, 'true: consola limpia', 'true consola: ' + dp.errors.join(' | '));
  await dp.context().close();
  rmSync(dir, { recursive: true, force: true });
}

console.log('(h) sin archivo de grupos');
{
  // 1) Archivo borrado del despliegue: la página carga sin grupos.js.
  const dir = mkdtempSync(resolve(tmpdir(), 'visor-sin-grupos-'));
  copyFileSync(resolve(root, 'dist/index.html'), resolve(dir, 'index.html'));
  const url = pathToFileURL(resolve(dir, 'index.html')).href;
  const page = await open(url + '?pag=promotores&agrupar=1&grupo=grupo-sylvestris');
  const notes = await page.evaluate(() => document.getElementById('notes').textContent);
  check(await page.locator('#gbar').isHidden() && await page.locator('#gnote').isHidden() && (await allProm(page)).length === 460 && !notes.includes('Agrupar sociedades vinculadas'),
    'grupos.js borrado: ni interruptor ni nota; 460 promotores', 'sin grupos.js: interruptor visible');
  const q = await params(page);
  check(!q.agrupar && !q.grupo && (await shown(page)) === 1377, 'agrupar y grupo se ignoran y la URL se limpia', 'sin grupos.js URL: ' + JSON.stringify(q));
  const other = page.errors.filter((e) => !/ERR_FILE_NOT_FOUND|Failed to load resource/.test(e));
  check(other.length === 0, 'consola: solo el aviso del navegador por el archivo que falta', 'consola: ' + other.join(' | '));
  await page.context().close();
  // 2) Generado con grupos.csv ausente: sin grupos.js ni <script>, consola limpia.
  const out = resolve(dir, 'dist');
  const r = spawnSync(resolve(root, '.venv/Scripts/python.exe'), [resolve(root, 'scripts/prep.py'), '--grupos', resolve(dir, 'no-existe.csv'), '--out', out],
    { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  check(r.status === 0 && !existsSync(resolve(out, 'grupos.js')) && !readFileSync(resolve(out, 'index.html'), 'utf8').includes('src="grupos.js"'),
    'generado sin grupos.csv: sin grupos.js ni <script>', 'build sin grupos: ' + r.status + ' ' + (r.stderr || '').slice(0, 300));
  if (r.status === 0) {
    const clean = await open(pathToFileURL(resolve(out, 'index.html')).href + '?pag=promotores');
    check(await clean.locator('#gbar').isHidden() && clean.errors.length === 0, 'esa versión: sin interruptor y consola limpia', 'build sin grupos: ' + clean.errors.join(' | '));
    await clean.context().close();
  }
  rmSync(dir, { recursive: true, force: true });
}

console.log('(i) cesión: tres estilos y contraste');
{
  const lum = (hex) => {
    const c = hex.trim().replace('#', ''), v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const kinds = {
    cedible: data.rows.findIndex((r) => r[F.cesion] === 'S' && r[F.disponible] > 0),
    cede0: data.rows.findIndex((r) => r[F.cesion] === 'S' && !(r[F.disponible] > 0)),
    no: data.rows.findIndex((r) => r[F.cesion] === 'N'),
    sd: data.rows.findIndex((r) => r[F.cesion] === '')
  };
  const want = { cedible: 'chip ok', cede0: 'chip ok cede0', no: 'chip no', sd: 'chip na' };
  for (const scheme of ['light', 'dark']) {
    const page = await open(BASE, { scheme }), mob = await open(BASE, { scheme, width: 400 });
    const tok = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return { no: s.getPropertyValue('--ces-no'), surf: s.getPropertyValue('--surface'), cede: s.getPropertyValue('--c4') }; });
    const rS = ratio(tok.no, tok.surf), rC = ratio(tok.no, tok.cede);
    check(rS >= 3, `${scheme}: gris «No cede» ${tok.no.trim()} con ${rS.toFixed(1)}:1 sobre el panel (≥ 3:1)`, `${scheme}: contraste gris ${rS.toFixed(2)}`);
    check(rC >= 1.4, `${scheme}: gris y verde «Cede» se distinguen también por luminosidad (${rC.toFixed(1)}:1), además de la textura`, `${scheme}: gris vs verde ${rC.toFixed(2)}`);
    const fills = await page.evaluate(() => [...document.querySelectorAll('#ylegend .yl:not(.yl-part) .ys')].map((r) => getComputedStyle(r).fill));
    check(fills.length === 3 && fills[0].startsWith('rgb') && fills[1].includes('yp-N') && fills[2].includes('yp-0'), `${scheme}: leyenda: cede liso, no cede con textura, sin dato con trama`, 'leyenda: ' + fills.join(' | '));
    const greyRGB = 'rgb(' + [0, 2, 4].map((i) => parseInt(tok.no.trim().slice(1 + i, 3 + i), 16)).join(', ') + ')';
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#ylegend .yp-n-bg')).fill);
    check(bg === greyRGB, `${scheme}: la textura de «No cede» usa el gris (${greyRGB})`, `${scheme}: textura ${bg} ≠ ${greyRGB}`);
    for (const [kind, i] of Object.entries(kinds)) {
      const pa = data.rows[i][F.codigo_pa];
      await page.goto(BASE + '?pag=proyectos&q=' + encodeURIComponent(pa)); await page.waitForSelector('#tbody tr');
      const tc = await page.locator(`#tbody tr[data-i="${i}"] .chip:not(.q)`).getAttribute('class');
      await mob.goto(BASE + '?pag=proyectos&q=' + encodeURIComponent(pa)); await mob.waitForSelector('#cards li');
      const cc = await mob.locator(`#cards li[data-i="${i}"] .chip:not(.q)`).getAttribute('class');
      await page.goto(BASE + '#p=' + encodeURIComponent(pa)); await page.waitForSelector('#sheet:not([hidden])');
      const sc = await page.locator('#sheet .sh-code .chip').getAttribute('class');
      check(tc === want[kind] && cc === want[kind] && sc === want[kind], `${scheme}: ${kind} → «${want[kind]}» en tabla, tarjeta y ficha`, `${scheme} ${kind}: ${tc} / ${cc} / ${sc}`);
    }
    const dots = await page.evaluate(() => ['chip no', 'chip ok', 'chip ok cede0', 'chip na'].map((c) => {
      const s = document.createElement('span'); s.className = c; s.textContent = 'x'; document.body.append(s);
      const b = getComputedStyle(s, '::before'), o = { bg: b.backgroundColor, border: b.borderTopColor, style: b.borderTopStyle };
      s.remove(); return o;
    }));
    check(dots[0].bg === greyRGB && dots[1].bg !== greyRGB && dots[2].bg === 'rgba(0, 0, 0, 0)' && dots[2].border === dots[1].border && dots[3].style === 'dashed',
      `${scheme}: puntos: no cede gris, cede verde (hueco sin saldo), sin dato discontinuo`, `${scheme}: puntos ${JSON.stringify(dots)}`);
    check(page.errors.length + mob.errors.length === 0, `${scheme}: consola limpia`, 'consola: ' + [...page.errors, ...mob.errors].join(' | '));
    await page.context().close(); await mob.context().close();
  }
}

console.log('(j) 400 px: tarjetas de promotores, clic y grupos, claro y oscuro');
for (const scheme of ['light', 'dark']) {
  const m = await open(BASE + '?pag=promotores', { width: 400, scheme });
  const toTable = async () => { await m.locator('#tabla').scrollIntoViewIfNeeded(); await settle(m); };  // content-visibility: auto
  await toTable();
  check(await m.locator('#pcards').isVisible() && await m.locator('#ptable-wrap').isHidden() && (await m.locator('#pcards li').count()) === 100,
    `${scheme}: tarjetas de promotores (100 por página), sin tabla`, `${scheme}: tarjetas`);
  const c = m.locator('#pcards li.card').nth(1), ci = +(await c.getAttribute('data-p'));
  await c.locator('.card-meta').click({ force: true }); await settle(m);  // la tarjeta entera es el botón (capa ::after)
  check((await m.locator('#f-status').innerText()).includes('Promotor: ' + data.promotores[ci]) && (await shown(m)) === data.rows.filter((r) => r[F.promotor] === ci).length && await m.locator('#cards').isVisible(),
    `${scheme}: tocar la tarjeta → filtro exacto «Promotor: ${data.promotores[ci]}» y sus proyectos en tarjetas`, `${scheme}: clic tarjeta`);
  await m.goto(BASE + '?pag=promotores&agrupar=1'); await m.waitForSelector('#pcards li'); await toTable();
  const g = m.locator('#pcards li.grp');
  check((await g.count()) === 1 && (await g.locator('.badge').textContent()) === 'grupo', `${scheme}: tarjeta de grupo con su marca`, `${scheme}: tarjeta grupo`);
  await g.locator('summary').click(); await settle(m);
  check((await g.locator('details li').count()) === 6 && (await m.locator('#f-status').innerText()).startsWith('Mostrando 1.377'), `${scheme}: el desplegable muestra 6 sociedades y no filtra`, `${scheme}: desplegable`);
  await g.screenshot({ path: resolve(shots, `tanda5-grupo-tarjeta-400-${scheme}.png`) });
  const mb = g.locator('details li button.nm').first(), mi = +(await mb.getAttribute('data-p'));
  await mb.click(); await settle(m);
  check((await m.locator('#f-status').innerText()).includes('Promotor: ' + data.promotores[mi]), `${scheme}: sociedad dentro de la tarjeta → filtro por esa sociedad`, `${scheme}: sociedad móvil`);
  await m.goto(BASE + '?pag=promotores&agrupar=1'); await m.waitForSelector('#pcards li'); await toTable();
  await m.locator('#pcards li.grp button.nm').first().click(); await settle(m);
  check((await m.locator('#f-status').innerText()).includes('Grupo: Grupo Sylvestris') && (await shown(m)) === 168, `${scheme}: nombre del grupo → filtro por grupo (168)`, `${scheme}: grupo móvil`);
  const fits = await m.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  check(fits && m.errors.length === 0, `${scheme}: sin scroll horizontal y consola limpia`, `${scheme}: ${m.errors.join(' | ')}`);
  await m.context().close();
}

// ---------------------------------------------------------------- capturas y desborde
console.log('capturas 400 / 768 / 1360 · claro y oscuro');
for (const scheme of ['light', 'dark']) {
  for (const width of [400, 768, 1360]) {
    const tag = `${width}px ${scheme}`;
    const page = await open(BASE + '?prov=' + CR, { width, scheme });
    if (width < 700) await page.click('#f-toggle');  // por debajo de 700 px, los filtros van plegados tras «Filtros»
    await page.click('#f-clear'); await settle(page);
    await page.selectOption('#f-ccaa', 'Castilla y León'); await settle(page);
    const over = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, bad = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.table-scroll') && !el.classList.contains('table-scroll')) continue;
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'absolute') bad.push(el.tagName + '#' + el.id + '.' + el.className);
      }
      return { scroll: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 4) };
    });
    // Gráfico legible: 12 barras dentro del contenedor, etiquetas de año sin solaparse, texto ≥ 11 px.
    const chart = await page.evaluate(() => {
      const svg = document.querySelector('#ychart svg'), box = document.getElementById('ychart').getBoundingClientRect();
      const xs = [...svg.querySelectorAll('.yx')].map((t) => t.getBoundingClientRect());
      const overlap = xs.some((r, i) => i && r.left < xs[i - 1].right - 0.5);
      const font = Math.min(...[...svg.querySelectorAll('text')].map((t) => parseFloat(getComputedStyle(t).fontSize)));
      return { bars: svg.querySelectorAll('[data-y]').length, fits: svg.getBoundingClientRect().right <= box.right + 0.5, overlap, font, labels: xs.length };
    });
    check(over.scroll <= over.vw && !over.bad.length, `${tag}: sin scroll horizontal`, `${tag}: desborde ${over.scroll}>${over.vw} ${over.bad.join(' | ')}`);
    check(chart.bars === 12 && chart.labels === 12 && chart.fits && !chart.overlap && chart.font >= 11, `${tag}: gráfico con 12 barras y 12 años sin solaparse (${chart.font} px)`, `${tag}: gráfico ${JSON.stringify(chart)}`);
    await page.locator('#anios').screenshot({ path: resolve(shots, `lote4-grafico-${width}-${scheme}.png`) });
    await page.locator('.summary').screenshot({ path: resolve(shots, `lote4-filtrado-${width}-${scheme}.png`) });
    await go(page, 'promotores');
    await page.screenshot({ path: resolve(shots, `lote4-promotores-${width}-${scheme}.png`) });
    await page.click('#g-switch'); await settle(page);
    if (width >= 700) await page.locator('#ptbody .g-tog').click(); else await page.locator('#pcards li.grp summary').click();
    await settle(page, 200);
    await page.locator('#tabla').screenshot({ path: resolve(shots, `tanda5-agrupado-${width}-${scheme}.png`) });
    const fits2 = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    check(fits2, `${tag}: agrupado y desplegado, sin scroll horizontal`, `${tag}: desborde agrupado`);
    check(page.errors.length === 0, `${tag}: consola limpia`, `${tag}: consola ${page.errors.join(' | ')}`);
    await page.context().close();
  }
}

await browser.close();
console.log(failures.length ? `\n${failures.length} fallo(s).` : '\nTodo correcto. Capturas en tests/screenshots/');
process.exit(failures.length ? 1 : 0);
