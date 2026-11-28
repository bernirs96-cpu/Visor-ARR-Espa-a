// Ficha de proyecto, estado en la URL, Mi lista, CSV y tarjetas, en Chrome headless sobre dist/index.html.
// Uso: npm run check:ficha  (usa el Chrome instalado; no descarga navegadores)
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots');
mkdirSync(shots, { recursive: true });

const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const F = Object.fromEntries(data.fields.map((k, i) => [k, i]));
const H = data.meta.cabecera;
const es = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(v));
const num = (s) => +String(s).replace(/[^\d,]/g, '').replace(',', '.');
const byPa = Object.fromEntries(data.rows.map((r) => [r[F.codigo_pa], r]));
const EXAMPLE = '2022-b254';

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [];
const fail = (m) => { failures.push(m); console.log('  ✗ ' + m); };
const ok = (m) => console.log('  ✓ ' + m);
const check = (cond, good, bad) => (cond ? ok(good) : fail(bad));

// La tabla y las estrellas están en la página Proyectos: si el enlace no dice otra, se abre esa.
const withPag = (url) => {
  if (/[?&]pag=/.test(url)) return url;
  const [u, h] = url.split('#');
  return u + (u.includes('?') ? '&' : '?') + 'pag=proyectos' + (h !== undefined ? '#' + h : '');
};
async function open(url, { width = 1360, scheme = 'light', init, perms, context } = {}) {
  url = withPag(url);
  const ctx = context || await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, acceptDownloads: true });
  if (perms) await ctx.grantPermissions(perms);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await page.waitForSelector(width < 700 ? '#cards li' : '#tbody tr');
  await page.waitForTimeout(150);
  return page;
}
const kpis = (page) => page.locator('.kpi .v').allTextContents().then((a) => a.map((s) => s.replace(/\s+/g, ' ').trim()));
const settle = (page, ms = 300) => page.waitForTimeout(ms);
// Magnitud, vista y mapa están en el Resumen; la tabla, en Proyectos.
const go = async (page, p) => { await page.click(`#pages a[data-pag="${p}"]`); await settle(page, 200); };
const onResumen = async (page, act) => { await go(page, 'resumen'); await act(); await go(page, 'proyectos'); };
// Todos los proyectos visibles en orden, recorriendo las páginas (tabla o tarjetas); vuelve a la 1.
async function allVisible(page) {
  const out = [];
  for (let guard = 0; guard < 30; guard++) {
    out.push(...await page.evaluate(() => [...document.querySelectorAll('#tbody tr[data-i], #cards li[data-i]')]
      .filter((n) => n.offsetParent !== null).map((n) => +n.dataset.i)));
    const next = page.locator('#pager button[data-p="next"]:not([disabled])');
    if (!(await next.count())) break;
    await next.click();
  }
  while (await page.locator('#pager button[data-p="prev"]:not([disabled])').count()) await page.locator('#pager button[data-p="prev"]').click();
  return out;
}
// Lo que se ve en pantalla: KPIs, chips, controles, orden, vista, ficha y la lista completa.
async function screenState(page) {
  return {
    kpis: await kpis(page),
    status: (await page.locator('#f-status').innerText()).replace(/\s+/g, ' '),
    controls: await page.evaluate(() => ({
      q: document.getElementById('f-q').value, ccaa: document.getElementById('f-ccaa').value,
      prov: document.getElementById('f-prov').value, ces: document.getElementById('f-ces').value,
      y0: document.getElementById('f-y0').value, y1: document.getElementById('f-y1').value,
      disp: document.getElementById('f-disp').value, ha: document.getElementById('f-ha').value,
      muni: document.getElementById('f-muni').value,
      metric: document.querySelector('#metric [aria-checked="true"]').dataset.k,
      view: document.querySelector('#view [aria-checked="true"]').dataset.v,
      sort: (() => { const th = document.querySelector('th[aria-sort="ascending"], th[aria-sort="descending"]'); return th && th.querySelector('button').dataset.k + ':' + th.getAttribute('aria-sort'); })(),
      sheet: document.getElementById('sheet').hidden ? null : document.querySelector('#sheet .sh-title').textContent,
      mine: document.getElementById('f-mine').getAttribute('aria-pressed'),
    })),
    rows: await allVisible(page),
  };
}
const href = (page) => page.evaluate(() => location.href);

// ---------------------------------------------------------------- (a) ida y vuelta de la URL
console.log('(a) URL: ida y vuelta');
{
  const page = await open(BASE);
  const base = await kpis(page);
  const combos = [
    ['texto + cesión + orden por nombre', async () => {
      await page.fill('#f-q', 'pinar'); await settle(page);
      await page.selectOption('#f-ces', 'ofertable');
      await page.click('th button[data-k="nombre"]');
    }],
    ['comunidad + provincia + años + mínimos + magnitud + orden ha asc', async () => {
      await page.click('#f-clear');
      await page.selectOption('#f-ccaa', 'Galicia');
      await page.selectOption('#f-prov', '36');
      await page.click('#f-more-btn');
      await page.selectOption('#f-y0', '2019'); await page.selectOption('#f-y1', '2024');
      await page.fill('#f-disp', '1.000,5'); await page.fill('#f-ha', '2,5'); await settle(page);
      await onResumen(page, () => page.click('#metric button[data-k="disp"]'));
      await page.click('th button[data-k="ha"]'); await page.click('th button[data-k="ha"]');
      await page.click('#f-more-btn');
    }],
    ['vista municipal + municipio + ficha abierta (p)', async () => {
      await page.click('#f-clear');
      await onResumen(page, () => page.click('#view button[data-v="muni"]'));
      await page.click('#f-more-btn');
      await page.fill('#f-muni', 'Forcarei'); await page.press('#f-muni', 'Enter'); await settle(page);
      await page.click('#f-more-btn');
      await page.click('th button[data-k="ret"]');
      await page.locator('#tbody button.nm').first().click();
    }],
    ['promotor desde la ficha + orden por cesión', async () => {
      await page.keyboard.press('Escape');
      await page.click('#f-clear');
      await onResumen(page, () => page.click('#view button[data-v="prov"]'));
      await page.locator('#tbody button.nm').first().click();
      await page.click('#sheet [data-sh="prom"]');
      await page.keyboard.press('Escape');
      await page.click('th button[data-k="ces"]');
    }],
    ['Mi lista (5 estrellas) + sin dato de cesión', async () => {
      await page.click('#f-clear');
      for (let i = 0; i < 5; i++) await page.locator('#tbody button.star').nth(i * 3).click();
      await page.click('#f-mine');
      await page.selectOption('#f-ces', 'S');
    }],
  ];
  for (const [label, act] of combos) {
    await act(); await settle(page);
    const url = await href(page);
    const a = await screenState(page);
    // Otra pestaña del mismo navegador (comparte Mi lista) y otro navegador (contexto nuevo).
    for (const where of ['misma sesión', 'otro navegador']) {
      const b2 = await open(url, where === 'misma sesión' ? { context: page.context() } : {});
      const b = await screenState(b2);
      const urlBack = await href(b2);
      // En otro navegador, Mi lista llega como «Lista compartida»: mismo conjunto, otra etiqueta.
      const norm = (x) => where === 'misma sesión' ? x
        : { ...x, status: x.status.replace(/Mi lista \(|Lista compartida \(/, 'LISTA ('), controls: { ...x.controls, mine: '' } };
      const same = JSON.stringify(norm(a)) === JSON.stringify(norm(b));
      check(same && urlBack === url, `${label} (${where}): mismo conjunto (${a.rows.length} proyectos), mismos controles, URL estable · ${url.split('?')[1] || ''}`,
        `${label} (${where}): distinto tras ida y vuelta\n    A ${JSON.stringify({ ...a, rows: a.rows.length })}\n    B ${JSON.stringify({ ...b, rows: b.rows.length })}\n    ${url}\n    ${urlBack}`);
      if (b2.errors.length) fail('consola: ' + b2.errors.join(' | '));
      if (where === 'misma sesión') await b2.close(); else await b2.context().close();
    }
  }
  // Solo se escriben los parámetros que difieren del valor por defecto.
  await page.keyboard.press('Escape');
  await page.click('#f-mine'); await page.click('#f-clear');
  while ((await page.getAttribute('th:has(button[data-k="disp"])', 'aria-sort')) !== 'descending') await page.click('th button[data-k="disp"]');
  await go(page, 'resumen');
  await page.click('#metric button[data-k="n"]');
  const clean = await href(page);
  check(!clean.includes('?') && !clean.includes('#'), 'estado por defecto: URL sin parámetros', 'estado por defecto con parámetros: ' + clean);
  check(JSON.stringify(await kpis(page)) === JSON.stringify(base), 'KPIs de vuelta a los de la cabecera', 'KPIs distintos tras limpiar');
  await page.context().close();

  // Valores desconocidos o fuera de rango: se ignoran sin romper la página.
  const junk = await open(BASE + '?q=pinar&ccaa=Narnia&prov=99&ces=quiza&y0=1800&y1=2024&dmin=-5&hmin=abc&m=zzz&vista=3d&orden=nada&dir=arriba&muni=00000&prom=Nadie&p=9999-b999');
  const jst = await screenState(junk);
  const qOnly = await open(BASE + '?q=pinar');
  const qst = await screenState(qOnly);
  const note = await junk.locator('#notice').innerText();
  check(JSON.stringify(jst) === JSON.stringify(qst) && /ignorado valores no válidos/.test(note) && /no está en este corte/.test(note) && !junk.errors.length,
    `valores no válidos ignorados (solo vale q=pinar: ${jst.rows.length} proyectos) y avisados`, 'parámetros basura: ' + note + ' ' + junk.errors.join(' | '));
  await junk.context().close(); await qOnly.context().close();
}

// ---------------------------------------------------------------- (b) #p=2022-b254 en frío
console.log('(b) Enlace profundo #p=' + EXAMPLE);
{
  const page = await open(BASE + '#p=' + EXAMPLE);
  const r = byPa[EXAMPLE];
  const st = await page.evaluate(() => {
    const s = document.getElementById('sheet');
    return { open: !s.hidden, role: s.getAttribute('role'), label: s.getAttribute('aria-label'), focusIn: s.contains(document.activeElement),
      text: s.innerText, segs: [...s.querySelectorAll('.cb-legend dd > span.num')].map((n) => n.textContent),
      bar: [...s.querySelectorAll('.cb-bar i')].map((i) => i.className), pdf: s.querySelector('a.pdf') && s.querySelector('a.pdf').href };
  });
  check(st.open && st.role === 'dialog' && st.label.includes(r[F.nombre]) && st.focusIn, 'la ficha se abre al cargar, role=dialog con aria-label y foco dentro',
    'ficha en frío: ' + JSON.stringify({ ...st, text: '' }));
  const sum = st.segs.map(num).reduce((a, b) => a + b, 0);
  check(st.segs.length === 4 && Math.round(sum) === Math.round(r[F.prevista]) && st.bar.length === 4,
    `créditos: ${st.segs.join(' + ')} = ${es(sum)} t = prevista`, 'créditos: ' + st.segs.join(' + '));
  const want = [EXAMPLE, data.promotores[r[F.promotor]], r[F.localizacion], '30 años', '06/09/2023', es(r[F.bolsa]) + ' t', '41.625 t'];
  check(want.every((w) => st.text.includes(w)) && st.pdf && st.pdf.includes(r[F.url]), 'contenido: codigoPA, promotor, municipio, año, permanencia, bolsa, serie inicial y PDF',
    'contenido de la ficha: falta ' + want.filter((w) => !st.text.includes(w)).join(', '));
  const sinPdf = data.rows.find((x) => !x[F.url]);
  await page.evaluate((pa) => { location.hash = 'p=' + pa; }, sinPdf[F.codigo_pa]);
  await settle(page);
  check((await page.locator('#sheet').innerText()).includes('Sin ficha en el registro'), 'proyecto sin PDF: «Sin ficha en el registro»', 'sin PDF: no se avisa');
  const odd = await open(BASE + '#p=2025-b093');
  check((await odd.locator('#sheet .sh-off').count()) === 1, '2025-b093: la serie inicial no casa con retiradas + disponibles y se avisa', '2025-b093 sin aviso');
  if (page.errors.length || odd.errors.length) fail('consola: ' + [...page.errors, ...odd.errors].join(' | '));
  await odd.context().close();
  await page.context().close();
}

// ---------------------------------------------------------------- (c) favoritos persistentes
console.log('(c) Mi lista');
{
  const page = await open(BASE);
  const stars = page.locator('#tbody button.star');
  const pas = [];
  for (const i of [0, 1, 2]) { pas.push(await stars.nth(i).getAttribute('data-pa')); await stars.nth(i).click(); }
  check((await page.locator('#f-mine-n').innerText()) === '3', 'tres estrellas: «Mi lista (3)»', 'contador tras 3 estrellas');
  await page.reload(); await page.waitForSelector('#tbody tr'); await settle(page);
  const kept = await page.evaluate((p) => p.every((pa) => document.querySelector(`#tbody button.star[data-pa="${pa}"]`).getAttribute('aria-pressed') === 'true'), pas);
  check(kept && (await page.locator('#f-mine-n').innerText()) === '3', 'tras recargar siguen las 3 (localStorage)', 'no persisten tras recargar');
  await page.click('#f-mine');
  check((await kpis(page))[0] === '3' && (await page.getAttribute('#f-mine', 'aria-pressed')) === 'true', 'filtro «Mi lista»: 3 proyectos', 'filtro Mi lista');
  await page.locator(`#tbody button.star[data-pa="${pas[0]}"]`).click(); await settle(page);
  check((await kpis(page))[0] === '2' && (await page.locator('#f-mine-n').innerText()) === '2', 'quitar una estrella con el filtro puesto: 2', 'quitar estrella');
  await page.reload(); await page.waitForSelector('#tbody tr'); await settle(page);
  check((await page.locator('#f-mine-n').innerText()) === '2' && (await kpis(page))[0] === '2', 'tras recargar: 2 y el filtro sigue (en la URL)', 'quitar no persiste');
  // Estrella desde la ficha.
  await page.locator('#tbody button.nm').first().click();
  await page.click('#sheet button.star');
  check((await page.locator('#f-mine-n').innerText()) === '1', 'la estrella de la ficha también quita', 'estrella de la ficha');
  await page.context().close();
  // Sin localStorage: funciona en memoria y lo avisa.
  const nols = await open(BASE, { init: () => { Storage.prototype.setItem = () => { throw new Error('bloqueado'); }; } });
  await nols.locator('#tbody button.star').first().click();
  const n1 = await nols.locator('#f-mine-n').innerText(), nt = await nols.locator('#notice').innerText();
  check(n1 === '1' && /mientras la página esté abierta/.test(nt) && !nols.errors.length, 'sin localStorage: la lista funciona en memoria y se avisa', `sin localStorage: ${n1} / ${nt} / ${nols.errors}`);
  await nols.context().close();
  // Códigos guardados que ya no existen: se ignoran y se cuentan.
  const stale = await open(BASE, { init: () => { localStorage.setItem('visor-absorcion-co2:mi-lista', JSON.stringify(['2022-b254', '1999-b000', 7])); } });
  const sn = await stale.locator('#f-mine-n').innerText(), snt = await stale.locator('#notice').innerText();
  check(sn === '1' && /2 proyectos guardados en Mi lista ya no están/.test(snt), 'favoritos guardados desconocidos: ignorados y contados (2)', `favoritos desconocidos: ${sn} / ${snt}`);
  await stale.context().close();
}

// ---------------------------------------------------------------- (d) lista compartida con ids
console.log('(d) Lista compartida');
{
  const ids = data.rows.slice(10, 14).map((r) => r[F.codigo_pa]);
  const page = await open(BASE + '?ids=' + [...ids, '1999-b000'].join(','));
  const nt = await page.locator('#notice').innerText();
  check(/Lista compartida \(4 proyectos\)/.test(nt) && /1 código de la lista no existe/.test(nt) && (await kpis(page))[0] === '4',
    'aviso «Lista compartida (4 proyectos)», 1 código desconocido contado, 4 proyectos a la vista', 'ids: ' + nt);
  await page.click('#notice button[data-nt="save"]');
  check((await page.locator('#f-mine-n').innerText()) === '4' && /Ya están en Mi lista/.test(await page.locator('#notice').innerText()),
    '«Guardar en mi lista» añade los 4', 'guardar lista compartida');
  await page.reload(); await page.waitForSelector('#tbody tr'); await settle(page);
  check((await page.getAttribute('#f-mine', 'aria-pressed')) === 'true' && !(await page.locator('#notice').isVisible()),
    'el mismo enlace, ya guardada: se ve como «Mi lista», sin aviso', 'lista guardada al recargar');
  await page.context().close();
  const many = data.rows.slice(0, 81).map((r) => r[F.codigo_pa]).join(',');
  const big = await open(BASE + '?ids=' + many);
  check(/máximo es 80/.test(await big.locator('#notice').innerText()) && (await kpis(big))[0] === es(data.rows.length),
    'más de 80 códigos: se avisa y no se aplica', 'ids > 80');
  // Mi lista con más de 80: el enlace no la lleva y se avisa al copiar.
  await big.evaluate((codes) => { localStorage.setItem('visor-absorcion-co2:mi-lista', JSON.stringify(codes.split(','))); }, many);
  await big.goto(withPag(BASE)); await big.waitForSelector('#tbody tr');
  await big.click('#f-mine'); await settle(big);
  const u = await href(big);
  await big.click('#f-copy'); await settle(big);
  check(u.includes('lista=mia') && !u.includes('ids=') && /sin tu lista/.test(await big.locator('#copy-msg').innerText()),
    'Mi lista de 81: el enlace lleva «lista=mia» (no los códigos) y se avisa al copiar', 'lista > 80: ' + u);
  await big.context().close();
}

// ---------------------------------------------------------------- copiar enlace
console.log('Copiar enlace');
{
  const page = await open(BASE + '?prov=21', { perms: ['clipboard-read', 'clipboard-write'] });
  await page.click('#f-copy'); await settle(page);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip === await href(page) && /Enlace copiado/.test(await page.locator('#copy-msg').innerText()) && (await page.getAttribute('#copy-msg', 'role')) === 'status',
    'copia la URL actual y lo confirma en un role=status', 'copiar: ' + clip);
  await page.context().close();
  const nocl = await open(BASE + '?prov=21', { init: () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } });
    document.execCommand = () => false;
  } });
  await nocl.click('#f-copy'); await settle(nocl);
  const man = await nocl.evaluate(() => ({ shown: !document.getElementById('copy-manual').hidden, v: document.getElementById('copy-url').value, f: document.activeElement.id }));
  check(man.shown && man.v.includes('?prov=21') && man.f === 'copy-url', 'sin portapapeles: campo con el enlace seleccionado', 'respaldo de copia: ' + JSON.stringify(man));
  await nocl.context().close();
}

// ---------------------------------------------------------------- (e) CSV
console.log('(e) CSV de la lista');
{
  const page = await open(BASE);
  const stars = page.locator('#tbody button.star');
  for (let i = 0; i < 12; i++) await stars.nth(i * 7).click();
  await page.click('#f-mine'); await settle(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#t-csv')]);
  const buf = readFileSync(await dl.path());
  const text = buf.toString('utf8');
  const all = text.replace(/^﻿/, '').trim().split('\r\n');
  // Al final, tras una línea en blanco, la fuente (H15): no es una fila de datos.
  const blank = all.indexOf(''), lines = all.slice(0, blank), fuente = all.slice(blank + 1);
  check(blank > 0 && fuente.length === 1 && /^"Fuente: MITECO · Registro de huella de carbono, compensación y proyectos de absorción de CO₂\. Datos de proyectos a \d{2}\/\d{2}\/\d{4}\. Elaboración propia; no es una publicación oficial\."$/.test(fuente[0]),
    'última línea: fuente, fecha de corte y «Elaboración propia; no es una publicación oficial»', 'línea de fuente: ' + JSON.stringify(fuente));
  const head = lines[0].split(';');
  const body = lines.slice(1).map((l) => l.split(';'));
  const k = await kpis(page);
  const legend = (await page.locator('#ab-legend').textContent()).replace(/\s+/g, '');
  const sumDisp = body.reduce((a, c) => a + +c[9].replace(',', '.'), 0);
  check(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, 'UTF-8 con BOM', 'sin BOM');
  check(head.join(';') === 'codigoPA;proyecto;promotor;provincia;municipio;año;ha;prevista;retirada;disponible;cesión;enlace_pdf',
    'columnas: ' + head.join(' · '), 'cabecera CSV: ' + head.join(';'));
  check(body.length === 12 && es(body.length) === k[0] && legend.includes('Disponibles' + es(sumDisp) + 't'),
    `${body.length} filas y ${es(sumDisp)} t disponibles = lo que muestra la pantalla`, `CSV: ${body.length} filas, ${es(sumDisp)} t vs ${k[0]} / ${legend}`);
  const visible = (await allVisible(page)).map((i) => data.rows[i][F.codigo_pa]);
  check(JSON.stringify(body.map((c) => c[0])) === JSON.stringify(visible), 'mismo orden que la tabla', 'orden CSV distinto de la tabla');
  check(!/@/.test(text) && !/(?<!\d)[6789]\d{8}(?!\d)/.test(text.replace(/[\s.\-]/g, '')) && !/contacto/i.test(text),
    'sin datos de contacto (ni correos ni teléfonos)', 'el CSV contiene algo que parece contacto');
  check(dl.suggestedFilename().endsWith('.csv'), 'nombre: ' + dl.suggestedFilename(), 'nombre de archivo');
  await page.context().close();
}

// ---------------------------------------------------------------- (e2) CSV dentro del visor de artifacts
// Allí no valen los enlaces de descarga: se simula window.claude.use('downloads') y se comprueba que
// el CSV va por downloads.save(), con el mismo contenido; y que sin la capacidad no hay botón.
console.log('(e2) CSV en el visor de artifacts (capacidad «downloads» simulada)');
{
  const stub = (mode) => `window.__saves = [];
    window.claude = { use: (n) => new Promise((ok) => setTimeout(() => ok(n === 'downloads' && '${mode}' !== 'null'
      ? { save: (r) => { window.__saves.push({ filename: r.filename, data: r.data }); return '${mode}' === 'declined' ? Promise.reject({ code: 'declined', message: '' }) : Promise.resolve({ status: 'saved' }); } }
      : null), 50)) };`;
  for (const mode of ['saved', 'declined', 'null']) {
    const page = await open(BASE, { init: stub(mode) });
    const stars = page.locator('#tbody button.star');
    for (let i = 0; i < 5; i++) await stars.nth(i * 7).click();
    await page.click('#f-mine'); await settle(page, 200);
    if (mode === 'null') {
      check(await page.locator('#t-csv').isHidden(), 'sin la capacidad «downloads»: no se muestra «Exportar CSV de la lista»', 'botón CSV visible sin la capacidad');
      await page.context().close(); continue;
    }
    let downloaded = false;
    page.on('download', () => { downloaded = true; });
    await page.click('#t-csv'); await settle(page, 200);
    const r = await page.evaluate(() => ({ saves: window.__saves, msg: document.getElementById('copy-msg') ? document.getElementById('copy-msg').textContent : '' }));
    const sv = r.saves[0] || {};
    const allL = String(sv.data || '').replace(/^\ufeff/, '').trim().split('\r\n');
    const lines = allL.indexOf('') > 0 ? allL.slice(0, allL.indexOf('')) : allL;  // sin la l\u00ednea de fuente (H15)
    check(r.saves.length === 1 && !downloaded && /^mi-lista-absorcion-co2-\d{4}-\d{2}-\d{2}\.csv$/.test(sv.filename) && String(sv.data).charCodeAt(0) === 0xfeff &&
      lines.length === 6 && lines[0].startsWith('codigoPA;proyecto;'),
      `${mode}: downloads.save() con ${sv.filename} (BOM, cabecera y 5 filas), sin enlace de descarga`, `${mode}: ` + JSON.stringify({ n: r.saves.length, downloaded, f: sv.filename, lines: lines.length }));
    const want = mode === 'saved' ? 'CSV descargado: 5 proyectos.' : 'Descarga cancelada.';
    check(r.msg === want, `${mode}: aviso «${want}»`, `${mode}: aviso «${r.msg}»`);
    await page.context().close();
  }
}

// ---------------------------------------------------------------- (f) teclado y foco
console.log('(f) Teclado');
for (const width of [1360, 400]) {
  const page = await open(BASE, { width });
  const sel = width < 700 ? '#cards button.nm' : '#tbody button.nm';
  const btn = page.locator(sel).nth(2);
  const pa = await btn.getAttribute('data-pa');
  await btn.focus(); await page.keyboard.press('Enter'); await settle(page, 150);
  let st = await page.evaluate(() => ({ open: !document.getElementById('sheet').hidden, inside: document.getElementById('sheet').contains(document.activeElement),
    modal: document.getElementById('sheet').getAttribute('aria-modal'), hash: location.hash }));
  check(st.open && st.inside && st.hash === '#p=' + pa, `${width}px: Enter abre la ficha (${st.modal === 'true' ? 'hoja modal' : 'panel'}) con el foco dentro y #p=${pa}`, `${width}px abrir: ` + JSON.stringify(st));
  for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
  const inside = await page.evaluate(() => document.getElementById('sheet').contains(document.activeElement));
  if (width < 1100) check(inside, `${width}px: el foco no sale de la hoja modal con Tab`, `${width}px: el foco sale de la hoja modal`);
  else ok(`${width}px: panel no modal, Tab puede seguir por la página (foco ${inside ? 'dentro' : 'fuera'})`);
  await page.keyboard.press('Escape'); await settle(page, 150);
  st = await page.evaluate(() => ({ open: !document.getElementById('sheet').hidden, f: document.activeElement.dataset && document.activeElement.dataset.pa,
    cls: document.activeElement.className, hash: location.hash }));
  check(!st.open && st.f === pa && /nm/.test(st.cls) && !st.hash, `${width}px: Esc cierra, quita #p y el foco vuelve a la fila de origen`, `${width}px cerrar: ` + JSON.stringify(st));
  if (width < 700) {
    // Hoja inferior: se cierra arrastrándola hacia abajo.
    await page.locator(sel).first().click(); await settle(page, 150);
    const g = await page.locator('#sheet .sh-top').boundingBox();
    await page.mouse.move(g.x + 40, g.y + 10); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(g.x + 40, g.y + 10 + i * 25);
    await page.mouse.up(); await settle(page, 300);
    check(await page.locator('#sheet').isHidden(), 'hoja inferior: arrastrar hacia abajo la cierra', 'el arrastre no cierra la hoja');
  }
  if (page.errors.length) fail('consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- promotor y mapa municipal
console.log('Promotor y mapa municipal');
{
  const page = await open(BASE);
  const pa = await page.locator('#tbody button.nm').first().getAttribute('data-pa');
  const prom = data.promotores[byPa[pa][F.promotor]];
  const nProm = data.rows.filter((r) => r[F.promotor] === byPa[pa][F.promotor]).length;
  await page.locator('#tbody button.nm').first().click();
  await page.click('#sheet [data-sh="prom"]'); await settle(page);
  const st = await page.locator('#f-status').innerText();
  check((await kpis(page))[0] === es(nProm) && st.includes('Promotor: ' + prom) && (await page.getAttribute('#sheet [data-sh="prom"]', 'aria-pressed')) === 'true',
    `promotor «${prom}»: filtro exacto (${nProm} proyectos) con chip`, 'promotor: ' + st);
  await page.click('#f-status button[data-clear="prom"]');
  check((await kpis(page))[0] === es(data.rows.length), 'el chip quita el filtro de promotor', 'chip de promotor');
  await page.keyboard.press('Escape');
  // Círculo del mapa municipal → ficha.
  await go(page, 'resumen');
  await page.click('#metric button[data-k="n"]');
  await page.click('#view button[data-v="muni"]'); await settle(page, 200);
  const key = await page.evaluate(() => [...document.querySelectorAll('#map .mc')].find((c) => {
    if (c.style.display === 'none') return false;
    const r = c.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === c;
  }).dataset.key);
  await page.locator(`#map .mc[data-key="${key}"]`).click(); await settle(page, 200);
  await page.mouse.move(5, 5);  // camino de la lista, el ratón sale del mapa
  const first = page.locator('#detail .d-proj button.d-open').first();
  const name = await first.innerText();
  await first.click(); await settle(page, 150);
  check((await page.locator('#sheet .sh-title').innerText()) === name && (await href(page)).includes('vista=municipios'),
    `desde el círculo ${data.municipios[key.split(';')[0]][0]}: abre la ficha de «${name.slice(0, 40)}…»`, 'círculo → ficha');
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => document.activeElement.classList.contains('d-open')), 'al cerrar, el foco vuelve al botón del círculo', 'foco tras cerrar desde el mapa');
  if (page.errors.length) fail('consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- capturas y maquetación
console.log('Capturas');
for (const scheme of ['light', 'dark']) {
  for (const width of [400, 768, 1360]) {
    const page = await open(BASE + '?ids=' + data.rows.slice(0, 3).map((r) => r[F.codigo_pa]).join(','), { width, scheme });
    await page.click('#notice button[data-nt="leave"]'); await settle(page);
    await page.locator(width < 700 ? '#cards button.star' : '#tbody button.star').first().click();
    const lay = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth }));
    await page.locator('#tabla').scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(shots, `${width}-${scheme}-lista.png`) });
    await page.locator(width < 700 ? '#cards button.nm' : '#tbody button.nm').first().click(); await settle(page, 300);
    const sh = await page.evaluate(() => {
      const s = document.getElementById('sheet'), r = s.getBoundingClientRect(), vw = document.documentElement.clientWidth;
      const kids = [...s.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width && (b.right > r.right + 0.5 || b.left < r.left - 0.5); });
      const close = s.querySelector('.sh-close').getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, vw, w: r.width, h: r.height, vh: innerHeight, spill: kids.map((n) => n.className).slice(0, 3),
        close: close.width >= 32 && close.height >= 32, map: document.getElementById('map').getBoundingClientRect() };
    });
    await page.screenshot({ path: resolve(shots, `${width}-${scheme}-ficha.png`) });
    const desk = width >= 1100;
    const usable = desk ? sh.w <= 445 && sh.map.left < sh.vw - sh.w : sh.h >= sh.vh * 0.9 && sh.w <= sh.vw;
    check(lay.sw <= lay.vw && sh.sw <= sh.vw && !sh.spill.length && sh.close && usable && !page.errors.length,
      `${width}px ${scheme}: sin scroll horizontal, ficha ${desk ? `en panel de ${Math.round(sh.w)} px (el mapa sigue a la vista)` : `en hoja de ${Math.round(sh.h)} px de ${sh.vh}`}, consola limpia`,
      `${width}px ${scheme}: ` + JSON.stringify({ lay, sh, errors: page.errors }));
    await page.context().close();
  }
}

// ---------------------------------------------------------------- totales intactos
{
  const page = await open(BASE);
  const k = await kpis(page);
  // Proyectos y superficie en los KPIs; prevista, retiradas y disponibles, en la barra de estado.
  const want = [es(H.proyectos), es(H.superficie) + ' ha'];
  const estado = (await page.locator('#ab-legend').textContent() + (await page.locator('#absor .ab-foot').textContent())).replace(/\s+/g, '');
  const tons = ['Retiradas' + es(H.retirada) + 't', 'Disponibles' + es(H.disponible) + 't', es(H.prevista) + 'tprevistas'];
  check(want.every((w, i) => k[i] === w) && tons.every((t) => estado.includes(t)),
    'al cargar, KPIs y barra de estado = cabecera del Excel (' + k.slice(0, 2).join(' · ') + ')', 'KPIs: ' + k.join(' / ') + ' · estado: ' + estado);
  await page.context().close();
}

await browser.close();
if (failures.length) { console.log(`\n${failures.length} fallo(s)`); process.exit(1); }
console.log('\nTodo correcto. Capturas en tests/screenshots/');
