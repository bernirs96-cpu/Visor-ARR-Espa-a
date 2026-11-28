// Tanda 7: gráfico de concentración (Pareto) y avisos de calidad del dato, en Chrome headless
// sobre dist/index.html. Uso: npm run check:concentracion (usa el Chrome instalado).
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
const ctx0 = { module: { exports: {} }, Intl };
vm.runInNewContext(readFileSync(resolve(root, 'web/titulares.js'), 'utf8'), ctx0);
const T = ctx0.module.exports;
const fmt = (v) => T.fmt(v);
const provCcaa = Object.fromEntries(data.provincias.map((p) => [p.code, p.ccaa]));
const provName = Object.fromEntries(data.provincias.map((p) => [p.code, p.name]));
const R = data.rows.map((r) => ({
  nombre: r[F.nombre], prov: r[F.prov], ccaa: provCcaa[r[F.prov]], prev: r[F.prevista], disp: r[F.disponible], ret: r[F.retirada],
  ces: r[F.cesion], ine: r[F.ine] || '', year: r[F.fecha] ? +r[F.fecha].slice(0, 4) : null, periodo: r[F.periodo], pa: r[F.codigo_pa]
}));
// Mismo orden que la página: de mayor a menor y, a igual valor, el orden del registro.
const sorted = (rows, m) => rows.map((r, i) => ({ r, i })).sort((a, b) => (b.r[m] > 0 ? b.r[m] : 0) - (a.r[m] > 0 ? a.r[m] : 0) || a.i - b.i).map((x) => x.r);
const concOf = (rows, m) => T.concentracion(rows.map((r) => ({ v: r[m], r })));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [];
const fail = (m) => { failures.push(m); console.log('  ✗ ' + m); };
const ok = (m) => console.log('  ✓ ' + m);
const check = (cond, good, bad) => (cond ? ok(good) : fail(bad));

async function open(url, { width = 1360, scheme = 'light', touch = false, init = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, hasTouch: touch, isMobile: touch });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await page.waitForSelector('#t-conc', { state: 'attached' });
  await page.waitForTimeout(200);
  return page;
}
const settle = (page, ms = 250) => page.waitForTimeout(ms);
const txt = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
const toConc = async (page) => { await page.locator('#concentracion').scrollIntoViewIfNeeded(); await settle(page, 300); };
const chartBox = (page) => page.locator('#cchart svg').boundingBox();
// Páginas: el aviso de cesión va con la tabla (Proyectos); las notas, en Método.
const go = async (page, p) => { await page.click(`#pages a[data-pag="${p}"]`); await settle(page, 200); };

// ---------------------------------------------------------------- (1) titular y franjas sin filtros
console.log('(1) concentración sin filtros: titular, tramos y ceros');
{
  const page = await open(BASE);
  await toConc(page);
  const want = { prev: [151, '151 proyectos (11,0 % del total) concentran la mitad de la absorción prevista.'], disp: [120, null], ret: [40, '40 proyectos (2,9 % del total) concentran la mitad de las toneladas retiradas.'] };
  for (const m of ['prev', 'disp', 'ret']) {
    await page.click(`#cmetric button[data-k="${m}"]`); await settle(page);
    const c = concOf(R, m), head = await txt(page, '#t-conc');
    const exp = T.titularConcentracion(c, { metrica: m });
    check(c.k === want[m][0] && head === exp && (!want[m][1] || head === want[m][1]), `${m}: «${head}»`, `${m}: «${head}» vs «${exp}» (k=${c.k})`);
    const st = await page.evaluate(() => {
      const el = document.getElementById('cchart'), svg = el.querySelector('svg');
      return { max: +el.getAttribute('aria-valuemax'), paths: svg.querySelectorAll('path,rect').length, leg: [...document.querySelectorAll('#c-legend li')].map((l) => l.textContent) };
    });
    const zeroLeg = { prev: null, disp: `Sin toneladas disponibles: ${fmt(c.nZero)} proyectos`, ret: `Sin retiradas todavía: ${fmt(c.nZero)} proyectos` }[m];
    check(st.max === 1377 && st.paths <= 14, `${m}: los 1.377 proyectos en ${st.paths} trazados SVG (uno por color, no uno por proyecto)`, `${m}: ${st.max} proyectos, ${st.paths} elementos`);
    check(zeroLeg ? st.leg.includes(zeroLeg) : !st.leg.some((l) => l.startsWith('Sin ')), `${m}: ${zeroLeg ? '«' + zeroLeg + '»' : 'sin ceros'}`, `${m}: leyenda ${st.leg.join(' | ')}`);
    check(st.leg[0] === `Los ${fmt(c.k)} que llegan a la mitad: ${T.pct1(c.cum[c.k - 1], c.total)}`, `${m}: leyenda «${st.leg[0]}»`, `${m}: leyenda 0 «${st.leg[0]}»`);
  }
  // Ceros punteados y franjas que llenan el ancho
  const z = await page.evaluate(() => {
    const p = document.querySelector('#cchart .cs-zero'), s = getComputedStyle(p), svg = document.querySelector('#cchart svg');
    const bb = p.getBBox();
    return { fill: s.fill, dash: s.strokeDasharray, x1: bb.x + bb.width, W: +svg.getAttribute('width') };
  });
  check(z.fill.includes('c-dots') && z.dash !== 'none' && Math.abs(z.x1 - z.W) < 0.5, 'retiradas: los 913 sin retiradas, punteados al final de la franja', 'ceros: ' + JSON.stringify(z));
  // Tramos
  await page.click('#cmetric button[data-k="prev"]');
  for (const [k, max, cap] of [['10', 10, 'Arriba: los 10 primeros proyectos, de mayor a menor. Suman el 12,3 %.'], ['50', 151, 'Arriba: los 151 proyectos que llegan a la mitad, de mayor a menor.'], ['todos', 1377, 'Arriba: los 1.377 proyectos, de mayor a menor, con el mismo ancho cada uno.']]) {
    await page.click(`#ctramo button[data-k="${k}"]`); await settle(page);
    const s = await page.evaluate(() => ({ max: +document.getElementById('cchart').getAttribute('aria-valuemax'), cap: document.getElementById('c-cap-top').textContent, bot: document.getElementById('c-cap-bot').textContent, rest: !!document.querySelector('#cchart .cs-rest'), url: location.search }));
    const capOk = k === 'todos' ? /^Arriba: los 1\.377 proyectos, de mayor a menor, con el mismo ancho cada uno\.( Las marcas finas los agrupan de (\d+) en \2\.)?$/.test(s.cap) : s.cap === cap;
    check(s.max === max && capOk && s.rest === (k !== 'todos') && (k === 'todos' ? !s.url.includes('tramo') : s.url.includes('tramo=' + k)),
      `tramo ${k}: ${max} proyectos; «${cap}»${k !== 'todos' ? '; resto agrupado en gris abajo' : ''}`, `tramo ${k}: ${JSON.stringify(s)}`);
  }
  // Abajo, la escala es siempre el total: el Top 10 ocupa su parte real (12,3 %), no el 100 %.
  await page.click('#ctramo button[data-k="10"]'); await settle(page);
  const sc = await page.evaluate(() => { const r = document.querySelector('#cchart .cs-rest').getBBox(), W = +document.querySelector('#cchart svg').getAttribute('width'); return { restX: r.x, W }; });
  check(Math.abs(sc.restX / sc.W - concOf(R, 'prev').cum[9] / concOf(R, 'prev').total) < 0.002, `Top 10: abajo ocupan el ${(100 * sc.restX / sc.W).toFixed(1)} % del ancho (su parte real del total)`, 'escala Top 10: ' + JSON.stringify(sc));
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (2) ratón, teclado, toque y ficha
console.log('(2) interacción: ratón, teclado, toque; la ficha es la de siempre');
{
  const page = await open(BASE + '?tramo=50');
  await toConc(page);
  const order = sorted(R, 'prev');
  let box = await chartBox(page);
  // Ratón sobre el proyecto n.º 5 en la franja de arriba (151 segmentos iguales)
  const segW = box.width / 151;
  await page.mouse.move(box.x + segW * 4.5, box.y + 10); await settle(page, 100);
  const tip = await txt(page, '#c-tip');
  check(tip.startsWith(`5 de 1.377 · ${order[4].nombre} (${provName[order[4].prov]})`) && tip.includes(`${fmt(order[4].prev)} t CO₂ previstas`), `ratón: «${tip.slice(0, 90)}…»`, 'tooltip ratón: ' + tip);
  // Ratón sobre la franja de abajo: el ancho es proporcional
  const c = concOf(R, 'prev'), target = 30, xb = box.width * (c.cum[target - 1] - order[target - 1].prev / 2) / c.total;
  await page.mouse.move(box.x + xb, box.y + 26 + 58 + 10); await settle(page, 100);
  check((await txt(page, '#c-tip')).startsWith(`${target} de 1.377 · ${order[target - 1].nombre}`), `abajo (ancho proporcional) el puntero encuentra el n.º ${target}`, 'abajo: ' + await txt(page, '#c-tip'));
  // Clic → la ficha existente
  await page.mouse.click(box.x + segW * 4.5, box.y + 10); await settle(page, 300);
  const sh = await page.evaluate(() => ({ vis: !document.getElementById('sheet').hidden, name: document.querySelector('#sheet h2')?.textContent || '', hash: location.hash }));
  check(sh.vis && sh.name.includes(order[4].nombre) && sh.hash === '#p=' + encodeURIComponent(order[4].pa), `clic: abre la ficha de ${order[4].pa} (#p= en la URL)`, 'ficha: ' + JSON.stringify(sh));
  await page.keyboard.press('Escape'); await settle(page, 300);
  check(await page.evaluate(() => document.activeElement.id === 'cchart' && document.getElementById('sheet').hidden), 'Escape cierra la ficha y el foco vuelve al gráfico', 'foco tras cerrar: ' + await page.evaluate(() => document.activeElement.id));
  // Teclado
  await page.mouse.move(2, 2);
  // Se llega al gráfico con Tab desde el control anterior.
  await page.focus('#cchart'); await page.keyboard.press('Shift+Tab'); await settle(page, 100);
  await page.keyboard.press('Tab'); await settle(page, 100);
  const k0 = await page.evaluate(() => ({ id: document.activeElement.id, role: document.activeElement.getAttribute('role'), now: document.activeElement.getAttribute('aria-valuenow'), tip: !document.getElementById('c-tip').hidden }));
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await settle(page, 100);
  const k1 = await page.evaluate(() => ({ now: document.getElementById('cchart').getAttribute('aria-valuenow'), text: document.getElementById('cchart').getAttribute('aria-valuetext') }));
  await page.keyboard.press('PageUp'); const kpg = await page.evaluate(() => document.getElementById('cchart').getAttribute('aria-valuenow'));
  await page.keyboard.press('End'); const kend = await page.evaluate(() => document.getElementById('cchart').getAttribute('aria-valuenow'));
  check(k0.id === 'cchart' && k0.role === 'slider' && k0.now === '1' && k0.tip, 'Tab llega al gráfico (role=slider) y enseña el n.º 1', 'tab: ' + JSON.stringify(k0));
  check(k1.now === '3' && k1.text.startsWith(`3 de 1.377 · ${order[2].nombre}`) && kpg === '13' && kend === '151', `flechas, Re Pág y Fin: aria-valuetext «${k1.text.slice(0, 70)}…»`, 'teclas: ' + JSON.stringify({ k1, kpg, kend }));
  await page.keyboard.press('Enter'); await settle(page, 300);
  check((await page.evaluate(() => document.querySelector('#sheet h2')?.textContent || '')).includes(order[150].nombre), 'Enter abre la ficha del proyecto elegido (n.º 151)', 'Enter');
  await page.keyboard.press('Escape'); await settle(page, 200);
  // Resto agrupado (Top 10): clic → todos
  await page.click('#ctramo button[data-k="10"]'); await settle(page);
  box = await chartBox(page);
  await page.mouse.click(box.x + box.width - 5, box.y + 26 + 58 + 10); await settle(page);
  check((await page.evaluate(() => document.querySelector('#ctramo [aria-checked="true"]').dataset.k)) === 'todos', 'clic en el resto agrupado → tramo «Todos»', 'resto');
  // Tabla del tramo
  await page.click('#ctramo button[data-k="10"]'); await settle(page);
  await page.click('#cdetails summary'); await settle(page);
  const tb = await page.evaluate(() => [...document.querySelectorAll('#ctable tbody tr')].map((tr) => [...tr.cells].map((c) => c.textContent)));
  check(tb.length === 10 && tb[0][1] === order[0].nombre && tb[9][5] === '12,3 %', 'tabla del tramo: 10 filas, acumulado final 12,3 %', 'tabla: ' + JSON.stringify(tb.slice(0, 2)));
  await page.click('#ctable button[data-j="1"]'); await settle(page, 300);
  check((await page.evaluate(() => document.querySelector('#sheet h2')?.textContent || '')).includes(order[1].nombre), 'botón de la tabla → ficha', 'ficha desde tabla');
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
  // Toque: el primer toque enseña, el botón abre
  const tp = await open(BASE, { width: 400, touch: true });
  await toConc(tp);
  const tb2 = await chartBox(tp);
  await tp.touchscreen.tap(tb2.x + 3, tb2.y + 10); await settle(tp, 200);
  const t1 = await tp.evaluate(() => ({ tip: !document.getElementById('c-tip').hidden, btn: !!document.querySelector('#c-tip button[data-act="open"]'), sheet: !document.getElementById('sheet').hidden, txt: document.getElementById('c-tip').textContent }));
  check(t1.tip && t1.btn && !t1.sheet, `toque: enseña el proyecto («${t1.txt.slice(0, 40)}…») con un botón «Abrir la ficha», sin abrirla`, 'toque: ' + JSON.stringify(t1));
  await tp.locator('#c-tip button[data-act="open"]').tap(); await settle(tp, 300);
  check(await tp.evaluate(() => !document.getElementById('sheet').hidden), 'el botón del tooltip abre la ficha', 'botón táctil');
  check(tp.errors.length === 0, 'consola limpia (táctil)', 'consola: ' + tp.errors.join(' | '));
  await tp.context().close();
}

// ---------------------------------------------------------------- (3) filtros y URL
console.log('(3) filtros, muestra pequeña y URL');
{
  for (const [name, q, f, m] of [
    ['Castilla y León · retiradas', '?ccaa=Castilla y León&conc=ret', (r) => r.ccaa === 'Castilla y León', 'ret'],
    ['cede · disponibles', '?ces=S&conc=disp', (r) => r.ces === 'S', 'disp'],
    ['Galicia 2024 · prevista', '?ccaa=Galicia&y0=2024&y1=2024', (r) => r.ccaa === 'Galicia' && r.year === 2024, 'prev']
  ]) {
    const page = await open(BASE + q);
    const rows = R.filter(f), c = concOf(rows, m), head = await txt(page, '#t-conc');
    check(head === T.titularConcentracion(c, { metrica: m, filtrado: true }) && head.includes('de los filtrados'), `${name}: «${head}»`, `${name}: «${head}» (k=${c.k}, n=${c.n})`);
    await page.context().close();
  }
  const page = await open(BASE + '?q=chiruca');
  check((await txt(page, '#t-conc')).startsWith('Muestra pequeña:'), 'menos de 10 proyectos: «' + await txt(page, '#t-conc') + '»', 'muestra pequeña');
  await page.goto(BASE + '?q=zzqqxx'); await settle(page);
  check((await txt(page, '#t-conc')) === 'Ningún proyecto cumple los filtros.' && await page.locator('#cchart').isHidden(), 'sin proyectos: «Ningún proyecto cumple los filtros.» y sin gráfico', '0 proyectos');
  await page.goto(BASE + '?q=chiruca&conc=ret'); await settle(page);
  await page.goto(BASE + '?conc=disp&tramo=50'); await settle(page);
  const u = await page.evaluate(() => ({ m: document.querySelector('#cmetric [aria-checked="true"]').dataset.k, t: document.querySelector('#ctramo [aria-checked="true"]').dataset.k, s: location.search }));
  check(u.m === 'disp' && u.t === '50' && u.s === '?conc=disp&tramo=50', 'URL de ida y vuelta: conc=disp&tramo=50', 'URL: ' + JSON.stringify(u));
  await page.goto(BASE + '?conc=xx&tramo=7'); await settle(page);
  check((await txt(page, '#notice')).includes('conc, tramo'), 'valores no válidos en la URL: se avisa y se ignoran', 'aviso URL: ' + await txt(page, '#notice'));
  await page.context().close();
}

// ---------------------------------------------------------------- (4) avisos: cifras = notas, KPIs y filtros
console.log('(4) avisos de calidad: cifras calculadas y coherentes con notas, KPIs y filtros');
const count = (rows, f) => rows.filter(f).length;
{
  const page = await open(BASE + '?vista=municipios');
  const sd = R.filter((r) => r.ces === ''), conS = sd.filter((r) => r.disp > 0), tS = conS.reduce((a, r) => a + r.disp, 0);
  const ub = await txt(page, '#map-note'), ces = await txt(page, '#av-ces'), ex = await txt(page, '#av-exante');
  const notes = await page.evaluate(() => ({ unpl: document.getElementById('n-sin-ubicar').textContent, sinDato: document.getElementById('n-sin-dato').textContent, all: document.getElementById('notes').textContent }));
  const kpiConf = await page.evaluate(() => document.querySelector('.kpi-sub[title*="por confirmar"]')?.textContent || '');
  const nU = count(R, (r) => !r.ine), nM = count(R, (r) => r.ine.includes(';'));
  check(nU === 8 && nM === 23 && ub.includes(`De los 1.377 proyectos, ${nU} quedan sin ubicar a municipio`) && ub.includes(`y ${nM} se reparten entre varios municipios`) &&
    notes.unpl.startsWith(`Sin ubicar a municipio${nU} proyectos`) && notes.all.includes(`varios municipios (${nM} proyectos)`) && data.meta.geo.sin_ubicar === nU,
  `ubicación: ${nU} sin ubicar y ${nM} en varios municipios = notas «Sin ubicar» y «Vista por municipio» = prep.py`, 'ubicación: ' + ub + ' || ' + notes.unpl.slice(0, 80));
  check(sd.length === 175 && conS.length === 139 && ces.includes(`175 proyectos no indican si ceden`) && ces.includes(`139 de ellos tienen saldo (${fmt(tS)} t)`) && ces.includes('142 de los 175 (81 %) se inscribieron en 2021–2022') &&
    notes.sinDato.includes('En 175 proyectos') && notes.sinDato.includes('142 de los 175 son de 2021-2022') &&
    notes.all.includes(`139 de ellos tienen saldo disponible (${fmt(tS)} t)`) && (notes.sinDato.match(new RegExp(fmt(tS).replace('.', '\\.'), 'g')) || []).length === 1 && kpiConf === `+ ${fmt(tS)} t por confirmar (139)`,
  `cesión: 175 sin dato, 139 con saldo (${fmt(tS)} t), 142 en 2021–2022 = notas «Sin dato» y «Por confirmar» = KPI`, 'cesión: ' + ces + ' || KPI ' + kpiConf);
  check(ex.includes('(30–50 años)') && notes.all.includes('(30–50 años)'), 'ex ante: periodo 30–50 años, como la nota «Prevista»', 'ex ante: ' + ex);
  // Con el filtro de cesión, el recuento de la tabla coincide
  await page.goto(BASE + '?ces=-'); await settle(page);
  const st = await txt(page, '#f-status');
  check(st.includes('Mostrando 175 de 1.377'), 'filtro «Sin dato»: la tabla muestra 175 proyectos', 'f-status: ' + st);
  await page.goto(BASE + '?ces=confirmar'); await settle(page);
  check((await txt(page, '#f-status')).includes('Mostrando 139 de 1.377'), 'filtro «Por confirmar»: 139 proyectos', 'f-status confirmar');
  // Con filtros: hablan del conjunto filtrado y coinciden con el KPI filtrado
  for (const [name, q, f] of [['Castilla y León', '?ccaa=Castilla y León&vista=municipios', (r) => r.ccaa === 'Castilla y León'], ['Lugo 2022', '?prov=27&y0=2022&y1=2022&vista=municipios', (r) => r.prov === '27' && r.year === 2022]]) {
    await page.goto(BASE + q); await settle(page, 400);
    const rows = R.filter(f), s2 = rows.filter((r) => r.ces === ''), c2 = s2.filter((r) => r.disp > 0), t2 = c2.reduce((a, r) => a + r.disp, 0);
    const por = {}; s2.forEach((r) => { if (r.year) por[r.year] = (por[r.year] || 0) + 1; });
    const per = rows.map((r) => r.periodo).filter(Boolean);
    const expU = T.avisoUbicacion({ n: rows.length, sinUbicar: count(rows, (r) => !r.ine), multi: count(rows, (r) => r.ine.includes(';')), filtrado: true });
    const expC = T.avisoCesion({ n: rows.length, sinDato: s2.length, conSaldo: c2.length, tSaldo: t2, porAnio: por, filtrado: true });
    const expE = T.avisoExAnte({ pmin: Math.min(...per), pmax: Math.max(...per), filtrado: true });
    const got = { u: await txt(page, '#map-note .av-p'), c: await txt(page, '#av-ces .av-p'), e: await txt(page, '#av-exante .av-p'), kpi: await page.evaluate(() => document.querySelector('.kpi-sub[title*="por confirmar"]')?.textContent || '') };
    const exp = (a, link) => a.titulo + '. ' + a.texto + ' ' + link;
    check(got.u === exp(expU, 'Ver los sin ubicar') && got.c === exp(expC, 'Más sobre el dato de cesión') && got.e === exp(expE, 'Definición de «prevista»') &&
      got.u.includes(`De los ${fmt(rows.length)} proyectos filtrados`) && got.c.includes('proyectos filtrados') && got.e.includes('en los proyectos filtrados') &&
      (!c2.length || got.kpi === `+ ${fmt(t2)} t por confirmar (${c2.length})`),
    `${name}: los tres avisos hablan de los ${fmt(rows.length)} filtrados («${got.c.slice(0, 70)}…»)`, `${name}: ${JSON.stringify(got)}`);
  }
  // Sin «sin dato» en el filtro → el aviso de cesión no sale
  await page.goto(BASE + '?pag=proyectos&ces=S'); await settle(page);
  check(await page.locator('#av-ces').count() === 1 && await page.evaluate(() => document.getElementById('av-ces').hidden), 'con «Cede (SÍ)» no hay proyectos sin dato: el aviso de cesión no sale', 'aviso cesión con ces=S');
  // Posición aproximada solo en la vista municipal
  await page.goto(BASE); await settle(page);
  const pv = await page.locator('#map-note').isHidden();
  await page.click('#view button[data-v="muni"]'); await settle(page, 400);
  check(pv && await page.locator('#map-note').isVisible(), '«Posición aproximada» solo en la vista por municipio', 'map-note por vista');
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

// ---------------------------------------------------------------- (5) descartar y recordar
console.log('(5) avisos descartables, recordados en localStorage');
{
  const page = await open(BASE + '?pag=proyectos&vista=municipios');
  await page.locator('#av-ces').scrollIntoViewIfNeeded();
  await page.click('#av-ces .av-x'); await settle(page);
  const d1 = await page.evaluate(() => ({ hid: document.getElementById('av-ces').hidden, others: !document.getElementById('av-exante').hidden && !document.getElementById('map-note').hidden, ls: localStorage.getItem('visor-avisos-ocultos'), focus: document.activeElement.id }));
  check(d1.hid && d1.others && d1.ls === '["ces"]' && d1.focus === 'h-table', 'cerrar «Cesión sin dato»: se oculta solo ese, se guarda y el foco pasa al título del panel', 'cerrar: ' + JSON.stringify(d1));
  await page.reload(); await page.waitForSelector('#t-conc', { state: 'attached' }); await settle(page);
  const d2 = await page.evaluate(() => ({ hid: document.getElementById('av-ces').hidden, restore: !document.getElementById('av-restore').hidden, rt: document.getElementById('av-restore').textContent }));
  check(d2.hid && d2.restore && d2.rt === 'Volver a mostrar el aviso oculto', 'al recargar sigue oculto; en las notas: «Volver a mostrar el aviso oculto»', 'recarga: ' + JSON.stringify(d2));
  await go(page, 'metodo'); await page.click('#av-restore'); await settle(page);
  check(await page.evaluate(() => !document.getElementById('av-ces').hidden && localStorage.getItem('visor-avisos-ocultos') === '[]' && document.getElementById('av-restore').hidden), 'el botón de las notas los vuelve a mostrar', 'restaurar');
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
  // localStorage bloqueado: la página funciona y cerrar vale para esta visita
  const blocked = await open(BASE + '?vista=municipios', { init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('bloqueado'); } }); } });
  await blocked.locator('#av-exante').scrollIntoViewIfNeeded();
  await blocked.click('#av-exante .av-x'); await settle(blocked);
  check(await blocked.locator('#av-exante').isHidden() && (await txt(blocked, '#t-conc')).startsWith('151 proyectos') && blocked.errors.length === 0, 'sin localStorage: todo funciona y el aviso se cierra en esta visita', 'bloqueado: ' + blocked.errors.join(' | '));
  await blocked.context().close();
}

// ---------------------------------------------------------------- (6) contraste, rendimiento y capturas
console.log('(6) contraste, rendimiento, claro y oscuro · 400 / 768 / 1360 · capturas');
const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const scheme of ['light', 'dark']) {
  for (const width of [400, 768, 1360]) {
    const tag = `${width}px ${scheme}`;
    const page = await open(BASE + '?ccaa=Castilla y León&vista=municipios&conc=ret', { width, scheme });
    const st = await page.evaluate(() => {
      const cs = (s, p) => getComputedStyle(document.querySelector(s))[p];
      const vw = document.documentElement.clientWidth, bad = [];
      for (const el of document.querySelectorAll('#concentracion *, .aviso *')) {
        if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
        if (el.closest('.table-scroll') && !el.classList.contains('table-scroll')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'absolute') bad.push(el.tagName + '.' + el.className);
      }
      const svg = document.querySelector('#cchart svg');
      return {
        scroll: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 4), svgW: svg && +svg.getAttribute('width'), boxW: document.getElementById('cchart').clientWidth,
        bg: cs('#av-exante', 'backgroundColor'), ink: cs('#av-exante .av-p', 'color'), ico: cs('#av-exante .av-ico', 'color'), line: cs('#av-exante', 'borderLeftColor'),
        link: cs('#av-exante a', 'color'), panel: cs('#concentracion', 'backgroundColor'), hi: cs('#cchart .cs-hi', 'fill'), lo: cs('#cchart .cs-lo', 'fill')
      };
    });
    check(st.scroll <= st.vw && !st.bad.length, `${tag}: sin scroll horizontal ni desbordes`, `${tag}: ${st.scroll}>${st.vw} ${st.bad.join(' | ')}`);
    check(st.svgW === st.boxW, `${tag}: el gráfico ocupa el ancho disponible (${st.svgW} px)`, `${tag}: ${st.svgW} ≠ ${st.boxW}`);
    if (width === 1360) {
      const r = { texto: ratio(st.ink, st.bg), enlace: ratio(st.link, st.bg), icono: ratio(st.ico, st.bg), borde: ratio(st.line, st.panel), mitad: ratio(st.hi, st.lo), mitadFondo: ratio(st.hi, st.panel) };
      const f = (x) => x.toFixed(1).replace('.', ',');
      check(r.texto >= 4.5 && r.enlace >= 4.5 && r.icono >= 3 && r.borde >= 3 && r.mitad >= 1.9 && r.mitadFondo >= 3,
        `${scheme}: contraste aviso texto ${f(r.texto)}, enlace ${f(r.enlace)}, icono ${f(r.icono)}, borde ${f(r.borde)}; «mitad» frente a «resto» ${f(r.mitad)} y frente al panel ${f(r.mitadFondo)}`,
        `${scheme}: contraste ${JSON.stringify(r)}`);
    }
    await page.locator('#concentracion').scrollIntoViewIfNeeded(); await settle(page, 300);
    await page.locator('#concentracion').screenshot({ path: resolve(shots, `tanda7-concentracion-${width}-${scheme}.png`) });
    await page.locator('.panel.geo figcaption').screenshot({ path: resolve(shots, `tanda7-aviso-ubicacion-${width}-${scheme}.png`) });
    await go(page, 'proyectos');
    await page.locator('#av-ces').scrollIntoViewIfNeeded(); await settle(page, 200);
    await page.locator('#av-ces').screenshot({ path: resolve(shots, `tanda7-aviso-cesion-${width}-${scheme}.png`) });
    check(page.errors.length === 0, `${tag}: consola limpia`, `${tag}: consola ${page.errors.join(' | ')}`);
    await page.context().close();
  }
}
// Captura con el tooltip (sin filtros, todos, prevista)
{
  const page = await open(BASE);
  await toConc(page);
  const box = await chartBox(page);
  await page.mouse.move(box.x + box.width * 0.06, box.y + 50); await settle(page, 150);
  await page.locator('#concentracion').screenshot({ path: resolve(shots, 'tanda7-concentracion-tooltip-1360-light.png') });
  // Rendimiento: cambiar de magnitud con los 1.377 dibujados, hasta el siguiente fotograma
  const ms = await page.evaluate(async () => {
    const out = [];
    for (const k of ['disp', 'ret', 'prev', 'disp', 'ret', 'prev']) {
      const t0 = performance.now();
      document.querySelector(`#cmetric button[data-k="${k}"]`).click();
      document.getElementById('cchart').getBoundingClientRect();
      await new Promise((r) => requestAnimationFrame(() => r()));
      out.push(performance.now() - t0);
    }
    return out.sort((a, b) => a - b)[3];
  });
  check(ms < 50, `cambiar de magnitud con los 1.377 segmentos: ${ms.toFixed(1)} ms hasta el fotograma (mediana)`, `rendimiento: ${ms.toFixed(1)} ms`);
  await page.context().close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} fallo(s).` : '\nTodo correcto. Capturas en tests/screenshots/');
process.exit(failures.length ? 1 : 0);
