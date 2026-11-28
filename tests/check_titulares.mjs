// Tanda 6: titulares calculados en cada gráfico y barra de estado de la absorción, en Chrome
// headless sobre dist/index.html. Uso: npm run check:titulares (usa el Chrome instalado).
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots');
mkdirSync(shots, { recursive: true });

const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const F = Object.fromEntries(data.fields.map((k, i) => [k, i]));
const H = data.meta.cabecera;
const ctx0 = { module: { exports: {} }, Intl };
vm.runInNewContext(readFileSync(resolve(root, 'web/titulares.js'), 'utf8'), ctx0);
const T = ctx0.module.exports;
const year = (r) => (r[F.fecha] ? +r[F.fecha].slice(0, 4) : null);
const provName = Object.fromEntries(data.provincias.map((p) => [p.code, p.name]));
const provCcaa = Object.fromEntries(data.provincias.map((p) => [p.code, p.ccaa]));
const CORTE = data.meta.fecha_corte, CORTE_ES = CORTE.split('-').reverse().join('/');
const YMAX = Math.max(...data.rows.map(year).filter(Boolean)), PARTIAL = +CORTE.slice(0, 4) === YMAX ? YMAX : null;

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
  await page.waitForSelector('#t-absor');
  await page.waitForTimeout(200);
  return page;
}
const settle = (page, ms = 300) => page.waitForTimeout(ms);
const txt = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);

// Lo que debería decir cada titular, calculado aquí desde data.json con las mismas funciones puras.
const MET = { n: () => 1, ha: (r) => r[F.ha], prev: (r) => r[F.prevista], ret: (r) => r[F.retirada], disp: (r) => r[F.disponible], ofert: (r) => (r[F.cesion] === 'S' && r[F.disponible] > 0 ? r[F.disponible] : 0) };
function expectGeo(rows, metric, filtrado) {
  const by = {};
  rows.forEach((r) => { const a = by[r[F.prov]] || (by[r[F.prov]] = { nombre: provName[r[F.prov]], v: 0, n: 0 }); a.v += MET[metric](r); a.n++; });
  const items = Object.values(by);
  return { map: T.titularMapa(items, { metrica: metric, filtrado }), rank: T.titularRanking(items, { metrica: metric, filtrado }) };
}
function expectYears(rows, gm) {
  const by = {};
  for (let y = 2015; y <= YMAX; y++) by[y] = 0;
  rows.forEach((r) => { by[year(r)] += MET[gm](r); });
  return T.titularAnual(Object.entries(by).map(([y, v]) => ({ year: +y, v })), { metrica: gm, n: rows.length, parcial: PARTIAL, corte: CORTE_ES });
}
function expectEstado(rows) {
  const t = { prev: 0, ret: 0, disp: 0, bolsa: 0, n: rows.length };
  rows.forEach((r) => { t.prev += r[F.prevista]; t.ret += r[F.retirada]; t.disp += r[F.disponible]; t.bolsa += r[F.bolsa] || 0; });
  return { t, titulo: T.titularEstado(t), sub: T.subEstado(t), linea: T.lineaEstado(t) };
}

// ---------------------------------------------------------------- (1) verificación de totales
console.log('(1) barra de estado sin filtros = cabecera del Excel');
{
  const page = await open(BASE);
  const segs = await page.evaluate(() => [...document.querySelectorAll('#ab-chart .ab-s')].map((r) => ({ k: r.dataset.k, w: +r.getAttribute('width'), label: r.getAttribute('aria-label'), title: r.querySelector('title').textContent, fill: getComputedStyle(r).fill, tab: r.tabIndex })));
  const svgW = await page.evaluate(() => +document.querySelector('#ab-chart svg').getAttribute('width'));
  const num = (s) => +s.match(/: ([\d.]+) t/)[1].replace(/\./g, '');
  const v = Object.fromEntries(segs.map((s) => [s.k, num(s.label)]));
  const pend = Math.round(H.prevista - H.retirada - H.disponible - H.bolsa);
  if (v.ret !== Math.round(H.retirada) || v.disp !== Math.round(H.disponible) || v.bolsa !== Math.round(H.bolsa)) {
    fail(`NO CUADRA con la cabecera: ${JSON.stringify(v)} vs ${JSON.stringify(H)} — se para aquí`);
    await browser.close(); process.exit(1);
  }
  ok(`retiradas ${v.ret.toLocaleString('es-ES')} · disponibles ${v.disp.toLocaleString('es-ES')} · bolsa ${v.bolsa.toLocaleString('es-ES')} t = cabecera del Excel`);
  check(v.pend === pend && pend === 9052758, `pendiente de emitir = prevista − las otras tres = ${pend.toLocaleString('es-ES')} t`, 'pendiente: ' + v.pend);
  check(Math.abs(segs.reduce((s, x) => s + x.w, 0) - svgW) < 0.05, 'los 4 tramos llenan exactamente la barra (prevista = 100 %)', 'anchos: ' + segs.map((s) => s.w).join('+') + ' ≠ ' + svgW);
  check(segs.map((s) => s.k).join() === 'ret,disp,bolsa,pend', 'orden: retiradas | disponibles | bolsa | pendiente de emitir', 'orden: ' + segs.map((s) => s.k));
  check(segs[3].fill.includes('ab-hatch') && segs.slice(0, 3).every((s) => s.fill.startsWith('rgb')), 'pendiente con rayado <pattern id="ab-hatch">, nunca color liso', 'relleno: ' + segs.map((s) => s.fill).join(' | '));
  check(segs.every((s) => s.label === s.title && s.tab === 0 && /de la prevista/.test(s.label)), 'cada tramo con aria-label, <title> igual y foco de teclado', 'accesibilidad tramos');
  const e = expectEstado(data.rows);
  const TIT = 'El MITECO habilita por adelantado el 20\u00a0% de lo previsto; el 80\u00a0% restante espera una metodología ex post que aún no se ha publicado.';
  check((await txt(page, 't-absor')) === TIT && TIT === e.titulo, 'titular calculado: «' + TIT + '»', 'titular: ' + await txt(page, 't-absor'));
  check((await txt(page, 'ab-sub')) === 'De ese 20\u00a0%, ≈\u00a091\u00a0% disponible o retirada y ≈\u00a09\u00a0% a la bolsa de garantía.' && (await txt(page, 'ab-sub')) === e.sub, 'subtítulo calculado: «' + e.sub + '»', 'subtítulo: ' + await txt(page, 'ab-sub'));
  check((await txt(page, 'ab-src')) === 'Fuente: Registro MITECO', 'fuente: «Fuente: Registro MITECO» y nada más (sin referencia normativa)', 'fuente: ' + await txt(page, 'ab-src'));
  check((await txt(page, 'ab-line')) === '11.315.923 t previstas, de las cuales el 20,0 % ya existe como unidad (retiradas, disponibles o en la bolsa de garantía).', 'línea: «11.315.923 t previstas, de las cuales el 20,0 % ya existe como unidad…»', 'línea: ' + await txt(page, 'ab-line'));
  // Tanda 9: el «ex ante» y el periodo de 30–50 años están una sola vez, en el aviso que va bajo la barra.
  const abNote = await txt(page, 'ab-note'), exante = await txt(page, 'av-exante');
  check(abNote.startsWith('«Pendiente de emitir» = prevista − retiradas − disponibles − bolsa') && !abNote.includes('Ex ante') && exante.includes('30–50 años'),
    'nota: solo la fórmula de «pendiente de emitir»; el ex ante (30–50 años) en el aviso de debajo', 'nota: ' + abNote + ' · aviso: ' + exante);
  const leg = await page.locator('#ab-legend li').allInnerTexts();
  check(leg.length === 4 && leg[3].replace(/\s+/g, ' ') === 'Pendiente de emitir 9.052.758 t · 80,0 %', 'leyenda con los 4 tramos («Pendiente de emitir 9.052.758 t · 80,0 %»)', 'leyenda: ' + leg.join(' | '));
  // Tooltip: ratón, teclado y Escape
  await page.locator('#ab-chart .ab-disp').hover(); await settle(page, 100);
  const tip1 = await page.evaluate(() => ({ vis: !document.getElementById('ab-tip').hidden, t: document.getElementById('ab-tip').textContent }));
  check(tip1.vis && tip1.t.startsWith('Disponibles: 1.609.011 t CO₂ (14,2 % de la prevista)'), 'tooltip al pasar el ratón: «' + tip1.t + '»', 'tooltip ratón: ' + JSON.stringify(tip1));
  await page.mouse.move(5, 5); await settle(page, 100);
  await page.locator('#ab-chart .ab-pend').focus(); await settle(page, 100);
  const tip2 = await page.evaluate(() => ({ vis: !document.getElementById('ab-tip').hidden, t: document.getElementById('ab-tip').textContent }));
  check(tip2.vis && tip2.t.startsWith('Pendiente de emitir: 9.052.758 t CO₂ (80,0 % de la prevista)'), 'tooltip con el foco del teclado (pendiente de emitir)', 'tooltip foco: ' + JSON.stringify(tip2));
  await page.keyboard.press('Escape'); await settle(page, 50);
  check(await page.locator('#ab-tip').isHidden(), 'Escape cierra el tooltip', 'Escape');
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (2) titulares con filtros
console.log('(2) titulares = datos visibles con cada filtro');
{
  const cases = [
    ['sin filtros', '', () => true, () => true, 'n', 'n', false],
    ['Galicia · prevista · gráfico en disponible', '?ccaa=Galicia&m=prev&graf=disp', (r) => provCcaa[r[F.prov]] === 'Galicia', (r) => provCcaa[r[F.prov]] === 'Galicia', 'prev', 'disp', true],
    ['Ciudad Real (el mapa no filtra por provincia)', '?prov=13', () => true, (r) => r[F.prov] === '13', 'n', 'n', false],
    ['2022–2023 + cedibles · retirada', '?y0=2022&y1=2023&ces=ofertable&m=ret', (r) => year(r) >= 2022 && year(r) <= 2023 && r[F.cesion] === 'S' && r[F.disponible] > 0,
      (r) => r[F.cesion] === 'S' && r[F.disponible] > 0, 'ret', 'n', true],
    ['cede · gráfico en prevista', '?ces=S&graf=prev', (r) => r[F.cesion] === 'S', (r) => r[F.cesion] === 'S', 'n', 'prev', true]
  ];
  for (const [name, q, geoF, yF, metric, gm, filtrado] of cases) {
    const page = await open(BASE + q);
    // KPIs y barra: todos los filtros; mapa y ranking: todos salvo provincia; gráfico: todos salvo años.
    const all = data.rows.filter((r) => {
      if (q.includes('prov=13') && r[F.prov] !== '13') return false;
      return geoF(r);
    });
    const geoRows = data.rows.filter(geoF), yRows = data.rows.filter(yF);
    const g = expectGeo(geoRows, metric, filtrado), y = expectYears(yRows, gm), e = expectEstado(all);
    const got = { map: await txt(page, 't-map'), rank: await txt(page, 't-rank'), years: await txt(page, 't-years'), absor: await txt(page, 't-absor'), line: await txt(page, 'ab-line') };
    check(got.map === g.map && got.rank === g.rank && got.years === y && got.absor === e.titulo && got.line === e.linea,
      `${name}: «${got.map}» · «${got.years}» · «${got.absor}»`, `${name}: ${JSON.stringify(got)} vs ${JSON.stringify({ map: g.map, rank: g.rank, years: y, absor: e.titulo })}`);
    check(page.errors.length === 0, `${name}: consola limpia`, `${name}: consola ${page.errors.join(' | ')}`);
    await page.context().close();
  }
  // El titular cambia al cambiar la magnitud sin recargar.
  const page = await open(BASE);
  const m0 = await txt(page, 't-map');
  await page.click('#metric button[data-k="disp"]'); await settle(page);
  const m1 = await txt(page, 't-map'), r1 = await txt(page, 't-rank');
  check(m0 !== m1 && m1 === expectGeo(data.rows, 'disp', false).map && r1 === expectGeo(data.rows, 'disp', false).rank, `magnitud → «${m1}»`, 'magnitud: ' + m1);
  await page.click('#ymetric button[data-k="prev"]'); await settle(page);
  check((await txt(page, 't-years')) === expectYears(data.rows, 'prev'), `gráfico en prevista → «${await txt(page, 't-years')}»`, 'gráfico prev');
  // Vista municipal
  await page.click('#view button[data-v="muni"]'); await settle(page, 500);
  const mm = await txt(page, 't-map');
  check(/^.+ concentra(n)? el [\d,]+ % de las toneladas disponibles del mapa municipal( cada uno)?\.$/.test(mm) && (await txt(page, 'k-map')) === 'Mapa por municipio (aproximado)', `vista municipal: «${mm}»`, 'municipal: ' + mm);
  check(page.errors.length === 0, 'consola limpia', 'consola ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (3) año parcial
console.log('(3) año en curso: más claro, en la leyenda, nunca comparado');
{
  const page = await open(BASE);
  const part = await page.evaluate((y) => {
    const g = document.querySelector(`#ychart [data-y="${y}"]`), full = document.querySelector(`#ychart [data-y="${y - 1}"]`);
    return { part: g.classList.contains('part'), op: getComputedStyle(g.querySelector('.ys')).opacity, opFull: getComputedStyle(full.querySelector('.ys')).opacity, label: g.getAttribute('aria-label') };
  }, PARTIAL);
  check(part.part && +part.op < 1 && +part.opFull === 1, `${PARTIAL} en tono más claro (opacidad ${part.op} frente a ${part.opFull})`, 'parcial: ' + JSON.stringify(part));
  check((await page.locator('#ylegend .yl-part').innerText()) === `${PARTIAL}*: parcial, hasta ${CORTE_ES}` && part.label.endsWith(`año parcial, hasta ${CORTE_ES}`),
    `leyenda «${PARTIAL}*: parcial, hasta ${CORTE_ES}» y aria-label de la barra`, 'leyenda parcial');
  const seen = [];
  for (const q of ['', '?ccaa=Galicia', '?ccaa=Castilla y León', '?ces=N', '?graf=prev', '?graf=disp', '?prov=36']) {
    await page.goto(BASE + q); await page.waitForSelector('#t-years'); await settle(page, 150);
    seen.push(await txt(page, 't-years'));
  }
  check(seen.every((s) => !s.includes(String(PARTIAL))), `ningún titular del gráfico menciona ${PARTIAL} (7 combinaciones)`, 'parcial comparado: ' + seen.filter((s) => s.includes(String(PARTIAL))).join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (4) muestra pequeña y 0 proyectos
console.log('(4) muestra pequeña y filtro sin proyectos');
{
  // Un texto que deja entre 1 y 9 proyectos en total (también en mapa, ranking y gráfico).
  const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const word = 'chiruca';
  const few = data.rows.filter((r) => fold([r[F.nombre], data.promotores[r[F.promotor]], r[F.localizacion], r[F.codigo_pa]].join(' ')).includes(word));
  const page = await open(BASE + '?q=' + word);
  const n = few.length, want = `Muestra pequeña: ${n} ${n === 1 ? 'proyecto' : 'proyectos'}.`;
  const all = { map: await txt(page, 't-map'), rank: await txt(page, 't-rank'), years: await txt(page, 't-years'), absor: await txt(page, 't-absor') };
  check(n > 0 && n < 10 && Object.values(all).every((s) => s === want), `«${word}» (${n}): los 4 titulares dicen «${want}»`, 'muestra pequeña: ' + JSON.stringify(all) + ' n=' + n);
  check(await page.locator('#ab-chart').isVisible(), 'la barra se sigue dibujando (las cifras son exactas; solo se evita la conclusión)', 'barra oculta con muestra pequeña');
  await page.goto(BASE + '?q=zzqqxx'); await page.waitForSelector('#t-absor'); await settle(page);
  const none = { map: await txt(page, 't-map'), rank: await txt(page, 't-rank'), years: await txt(page, 't-years'), absor: await txt(page, 't-absor') };
  check(Object.values(none).every((s) => s === 'Ningún proyecto cumple los filtros.') && await page.locator('#ab-chart').isHidden() && (await txt(page, 'ab-line')) === '',
    'filtro sin proyectos: «Ningún proyecto cumple los filtros.» en los 4, sin barra ni línea', '0 proyectos: ' + JSON.stringify(none));
  check(page.errors.length === 0, 'consola limpia', 'consola ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (5) tema, tamaños y capturas
console.log('(5) claro y oscuro · 400 / 768 / 1360 · capturas');
const hatch = {};
for (const scheme of ['light', 'dark']) {
  for (const width of [400, 768, 1360]) {
    const tag = `${width}px ${scheme}`;
    const page = await open(BASE + '?ccaa=Castilla y León', { width, scheme });
    const st = await page.evaluate(() => {
      const bg = getComputedStyle(document.querySelector('#ab-hatch .abp-bg')).fill, ln = getComputedStyle(document.querySelector('#ab-hatch .abp-ln')).stroke;
      const vw = document.documentElement.clientWidth, bad = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.table-scroll') && !el.classList.contains('table-scroll')) continue;
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'absolute') bad.push(el.tagName + '#' + el.id + '.' + el.className);
      }
      const svg = document.querySelector('#ab-chart svg');
      return { bg, ln, scroll: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 4), barW: +svg.getAttribute('width'), boxW: document.getElementById('ab-chart').clientWidth,
        heads: ['t-absor', 't-map', 't-rank', 't-years'].map((i) => document.getElementById(i).getBoundingClientRect().right <= vw + 0.5) };
    });
    hatch[scheme] = st.bg;
    check(st.scroll <= st.vw && !st.bad.length && st.heads.every(Boolean), `${tag}: sin scroll horizontal; los titulares caben`, `${tag}: desborde ${st.scroll}>${st.vw} ${st.bad.join(' | ')}`);
    check(st.barW === st.boxW, `${tag}: la barra ocupa el ancho disponible (${st.barW} px)`, `${tag}: barra ${st.barW} ≠ ${st.boxW}`);
    if (width === 400) {
      await page.locator('#ab-chart .ab-disp').tap().catch(async () => { await page.locator('#ab-chart .ab-disp').click(); });
      await settle(page, 100);
      const tip = await page.evaluate(() => { const t = document.getElementById('ab-tip'), r = t.getBoundingClientRect(); return { vis: !t.hidden, l: r.left, r: r.right, vw: document.documentElement.clientWidth }; });
      check(tip.vis && tip.l >= 0 && tip.r <= tip.vw, `${tag}: tocar un tramo muestra el tooltip dentro de la pantalla`, `${tag}: tooltip ${JSON.stringify(tip)}`);
      await page.keyboard.press('Escape');
    }
    await page.locator('#absor').screenshot({ path: resolve(shots, `tanda6-estado-${width}-${scheme}.png`) });
    await page.locator('.panel.geo .panel-head').screenshot({ path: resolve(shots, `tanda6-mapa-titular-${width}-${scheme}.png`) });
    await page.locator('#anios').screenshot({ path: resolve(shots, `tanda6-anios-${width}-${scheme}.png`) });
    if (width === 1360) { await page.evaluate(() => window.scrollTo(0, 0)); await settle(page, 200); }
    if (width === 1360) await page.screenshot({ path: resolve(shots, `tanda6-arriba-${width}-${scheme}.png`) });
    check(page.errors.length === 0, `${tag}: consola limpia`, `${tag}: consola ${page.errors.join(' | ')}`);
    await page.context().close();
  }
}
check(hatch.light !== hatch.dark, `el rayado cambia con el tema (${hatch.light} / ${hatch.dark})`, 'rayado igual en claro y oscuro');

await browser.close();
console.log(failures.length ? `\n${failures.length} fallo(s).` : '\nTodo correcto. Capturas en tests/screenshots/');
process.exit(failures.length ? 1 : 0);
