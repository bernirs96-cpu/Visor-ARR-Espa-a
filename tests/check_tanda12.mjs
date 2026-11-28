// Tanda 12 (página Promotores): t/ha con marca de atípicos, filtro «Tipo de promotor», búsqueda por
// siglas CMVMC, tooltip de «Cedible con saldo», filtros plegados en móvil y aviso del enlace.
// En Chrome headless sobre dist/index.html, escritorio y móvil, claro y oscuro.
// Uso: npm run check:tanda12
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(resolve(root, 'dist/index.html')).href;
const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const F = Object.fromEntries(data.fields.map((k, i) => [k, i]));
const es = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(v));
const THA_TXT = 'Dato tal como figura en el registro; conviene contrastarlo';
const OFERT_TIP = 'Habilitado para ceder según el registro. No implica que esté a la venta ni a qué precio.';

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const failures = [];
const fail = (m) => { failures.push(m); console.log('  ✗ ' + m); };
const ok = (m) => console.log('  ✓ ' + m);
const check = (cond, good, bad) => (cond ? ok(good) : fail(bad || 'NO: ' + good));

async function open(url, { width = 1360, height = 900, scheme = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(url);
  await page.waitForSelector('#pages a[aria-current="page"]');
  await page.waitForTimeout(300);
  return page;
}
const settle = (page, ms = 250) => page.waitForTimeout(ms);
const params = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));
const names = (page) => page.$$eval('#ptbody tr[data-p] .nm, #pcards > li[data-p] .card-nm .nm', (b) => b.map((x) => x.textContent));
const count = (page) => page.textContent('#t-count');

// Lo esperado, calculado aparte desde data.json: percentil 95 (interpolación lineal) de la t/ha de los proyectos.
const thaP = data.rows.filter((r) => r[F.ha] > 0).map((r) => r[F.prevista] / r[F.ha]).sort((a, b) => a - b);
const h = (thaP.length - 1) * 0.95, lo = Math.floor(h);
const P95 = thaP[lo] + (thaP[Math.ceil(h)] - thaP[lo]) * (h - lo);
const agg = {};
data.rows.forEach((r) => { const a = agg[r[F.promotor]] || (agg[r[F.promotor]] = { ha: 0, prev: 0 }); a.ha += r[F.ha]; a.prev += r[F.prevista]; });
const atip = Object.keys(agg).filter((i) => agg[i].prev / agg[i].ha > P95).map((i) => data.promotores[i]);

console.log('(a) t/ha y atípicos');
{
  check(es(P95) === '2.581', 'umbral: percentil 95 de los ' + es(thaP.length) + ' proyectos = ' + es(P95) + ' t/ha', 'umbral ' + P95);
  check(atip.length === 7 && atip.includes('SMARTREE DESARROLLOS 1, S.L.U') && atip.includes('KODAMA SPIRITS.L.') && !atip.includes('MADERAS VILLAPOL, S.A.'),
    'por encima: 7 promotores, Smartree Desarrollos 1 y Kodama Spirit entre ellos; Maderas Villapol (2.563) no', 'atípicos: ' + atip.join(', '));
  const page = await open(BASE + '?pag=promotores');
  const head = await page.$$eval('#pthead th button', (b) => b.map((x) => x.textContent.replace(/[▲▼]/g, '').trim()));
  check(head[3] === 'Prevista t' && head[4] === 't/ha', 'columna «t/ha» detrás de «Prevista»', 'encabezados: ' + head.join(' | '));
  await page.click('#pthead button[data-pk="tha"]'); await settle(page);
  check((await params(page)).porden === 'tha', 'ordenar por t/ha va a la URL (porden=tha)');
  const top = await page.$$eval('#ptbody tr[data-p]', (t) => t.slice(0, 9).map((r) => ({
    n: r.querySelector('.nm').textContent, v: r.querySelector('td.tha').firstChild.textContent || r.querySelector('td.tha').textContent,
    t: r.querySelector('td.tha .atip')?.getAttribute('title') || '', ico: !!r.querySelector('td.tha .atip svg') })));
  const marked = top.filter((x) => x.ico).map((x) => x.n);
  check(JSON.stringify(marked.slice().sort()) === JSON.stringify(atip.slice().sort()) && top.length > 7 && !top[7].ico,
    'orden descendente: los 7 primeros llevan el icono y el 8.º (Maderas Villapol) no', 'marcados: ' + marked.join(', '));
  const sm = await page.$eval('#ptbody tr[data-p] td.tha .atip', (s) => s.closest('tr').querySelector('.nm').textContent);
  const smartree = top.find((x) => x.n === 'SMARTREE DESARROLLOS 1, S.L.U'), kodama = top.find((x) => x.n === 'KODAMA SPIRITS.L.');
  check(smartree && /3\.057/.test(await page.$eval('#ptbody tr[data-p="' + data.promotores.indexOf('SMARTREE DESARROLLOS 1, S.L.U') + '"] td.tha', (t) => t.textContent)) &&
    kodama && /3\.335/.test(await page.$eval('#ptbody tr[data-p="' + data.promotores.indexOf('KODAMA SPIRITS.L.') + '"] td.tha', (t) => t.textContent)),
    'Smartree Desarrollos 1: 3.057 t/ha; Kodama Spirit: 3.335 t/ha (el dato no cambia)', 'cifras ' + JSON.stringify([smartree, kodama, sm]));
  check(top.filter((x) => x.ico).every((x) => x.t.startsWith(THA_TXT + '.')), 'cada marca lleva la nota «' + THA_TXT + '»');
  const note = await page.textContent('#tha-note');
  check(note.includes('7 promotores superan 2.581 t/ha') && note.includes(THA_TXT), 'nota bajo la tabla: «' + note.slice(0, 70) + '…»', 'nota: ' + note);
  const t = data.rows.reduce((s, r) => ({ ha: s.ha + r[F.ha], prev: s.prev + r[F.prevista] }), { ha: 0, prev: 0 });
  check((await page.textContent('#ptfoot td[data-k="tha"]')) === es(t.prev / t.ha), 'total: ' + es(t.prev / t.ha) + ' t/ha (prevista total ÷ superficie total)');
  check((await count(page)) === '460 promotores' && (await page.$$eval('.kpi .v', (v) => v[0].textContent)).startsWith('1.377'),
    'no se excluye nada: 460 promotores y 1.377 proyectos');
  // Con filtros, el umbral no cambia: Smartree sola sigue marcada.
  await page.fill('#f-q', 'Smartree'); await settle(page, 400);
  check((await page.$$('#ptbody td.tha .atip')).length === 1 && (await page.textContent('#tha-note')).includes('1 promotor supera 2.581'),
    'con un filtro, el umbral sigue en 2.581 (Smartree, marcada)');
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

console.log('(b) tooltip de «Cedible con saldo»');
{
  const page = await open(BASE + '?pag=promotores');
  check(!(await page.isVisible('#tip-ofert')), 'oculto de entrada');
  await page.hover('#pthead button[data-pk="ofert"]'); await settle(page, 150);
  check(await page.isVisible('#tip-ofert') && (await page.textContent('#tip-ofert')) === OFERT_TIP, 'con el ratón: «' + OFERT_TIP + '»');
  await page.mouse.move(5, 5); await settle(page, 150);
  await page.focus('#pthead button[data-pk="ofert"]'); await settle(page, 150);
  check(await page.isVisible('#tip-ofert'), 'también con el foco del teclado');
  check((await page.getAttribute('#pthead button[data-pk="ofert"]', 'aria-describedby')) === 'tip-ofert', 'descripción accesible (aria-describedby)');
  const box = await page.$eval('#tip-ofert', (t) => { const r = t.getBoundingClientRect(), s = t.closest('.table-scroll').getBoundingClientRect(); return r.left >= s.left && r.right <= s.right + 1; });
  check(box, 'el tooltip cabe en la tabla');
  await page.context().close();
}

console.log('(c) filtro «Tipo de promotor»');
{
  const page = await open(BASE + '?pag=promotores');
  const opts = await page.$$eval('#f-tipo option', (o) => o.map((x) => [x.value, x.textContent, x.disabled]));
  const lab = Object.fromEntries(data.tipos.map((t) => [t[0], t[1]]));
  const n = Object.fromEntries(data.tipos.map((t) => [t[0], 0]));
  data.promotor_tipo.forEach((i) => n[data.tipos[i][0]]++);
  check(JSON.stringify(opts.slice(1).map((o) => o[0])) === JSON.stringify(['comunidad_montes', 'ayuntamiento', 'empresa', 'fundacion_asociacion', 'intermediario', 'otros']),
    'opciones: comunidad de montes, ayuntamiento, empresa, fundación o asociación, intermediario, otros');
  check(opts.slice(1).every(([v, t, d]) => t === lab[v] + ' (' + es(n[v]) + ')' && d === (n[v] === 0)),
    'cada una con su número de promotores; las vacías, desactivadas: ' + opts.slice(1).map((o) => o[1]).join(', '));
  check(Object.values(n).reduce((a, b) => a + b, 0) === 460, 'los seis tipos suman los 460 promotores');
  await page.click('#f-more-btn');
  for (const [code] of data.tipos.filter((t) => n[t[0]] > 0)) {
    await page.selectOption('#f-tipo', code); await settle(page);
    const shown = await count(page);
    check(shown === es(n[code]) + (n[code] === 1 ? ' promotor' : ' promotores') && (await params(page)).tipo === code,
      `${lab[code]}: ${shown}, tipo=${code} en la URL`, `${code}: ${shown}`);
  }
  await page.selectOption('#f-tipo', 'ayuntamiento'); await settle(page);
  const ids = await page.$$eval('#ptbody tr[data-p]', (t) => t.map((r) => +r.dataset.p));
  check(ids.every((i) => data.tipos[data.promotor_tipo[i]][0] === 'ayuntamiento'), 'solo salen promotores de ese tipo');
  check((await page.textContent('#f-status')).includes('Tipo: Ayuntamiento') && (await page.textContent('#f-more-n')) === '1', 'chip «Tipo: Ayuntamiento» y «Más filtros 1»');
  const again = await open(page.url());
  check((await again.inputValue('#f-tipo')) === 'ayuntamiento' && (await count(again)) === '32 promotores', 'el enlace lo conserva al abrirlo de nuevo');
  await again.click('#f-status button[data-clear="tipo"]'); await settle(again);
  check((await again.inputValue('#f-tipo')) === '' && (await count(again)) === '460 promotores' && !(await params(again)).tipo, 'el chip lo quita');
  await again.context().close();
  await page.click('#f-clear'); await settle(page);
  check((await page.inputValue('#f-tipo')) === '' && (await count(page)) === '460 promotores', '«Limpiar filtros» también');
  const bad = await open(BASE + '?pag=promotores&tipo=intermediario');
  check((await count(bad)) === '460 promotores' && (await bad.textContent('#notice')).includes('tipo'), 'tipo=intermediario (sin promotores) se ignora y se avisa');
  await bad.context().close();
  await page.context().close();
}

console.log('(d) búsqueda por siglas');
{
  const page = await open(BASE + '?pag=promotores');
  const q = async (s) => { await page.fill('#f-q', s); await settle(page, 400); return names(page); };
  // Esperado, desde data.json: nombres con las siglas (también con puntos) o con la forma larga.
  // Además salen los promotores con algún proyecto cuyo nombre o localización lleva «CMVMC» (el monte de una comunidad).
  const fo = (x) => String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const isShort = (x) => /(^|[^a-z])c\.? ?m\.? ?v\.? ?m\.? ?c\.?($|[^a-z])/.test(fo(x));
  const isLong = (x) => /^comunidade? de montes vecin[a-z]* en mano? comun/.test(fo(x));
  const nShort = data.promotores.filter(isShort).length, nLong = data.promotores.filter(isLong).length;
  const viaProj = new Set(data.rows.filter((r) => !isShort(data.promotores[r[F.promotor]]) && !isLong(data.promotores[r[F.promotor]]) &&
    fo([r[F.nombre], r[F.localizacion], r[F.codigo_pa]].join(' ')).includes('cmvmc')).map((r) => r[F.promotor])).size;
  await q('CMVMC');
  check((await count(page)) === es(nShort + nLong + viaProj) + ' promotores',
    '«CMVMC» encuentra los ' + nShort + ' nombres con las siglas (también «C.M.V.M.C.»), los ' + nLong + ' con la forma larga y ' + viaProj +
    ' promotores con un proyecto «CMVMC…»', 'CMVMC → ' + (await count(page)));
  const a = await q('CMVMC Cepeda');
  check(a.length === 1 && a[0] === 'COMUNIDADE DE MONTES VECIÑAIS EN MAN COMÚN DE CEPEDA', '«CMVMC Cepeda» → «Comunidade de Montes Veciñais en Man Común de Cepeda»', 'cepeda → ' + a.join(', '));
  const b = await q('Comunidade de Montes Veciñais en Man Común de Cexo');
  check(b.length === 1 && b[0] === 'CMVMC DE CEXO', 'la forma larga encuentra «CMVMC DE CEXO»', 'larga → ' + b.join(', '));
  const c = await q('CMVMC de Cepeda');
  check(c.length === 1 && c[0] === 'COMUNIDADE DE MONTES VECIÑAIS EN MAN COMÚN DE CEPEDA', 'y al revés: «CMVMC de Cepeda» encuentra la forma larga', 'siglas → ' + c.join(', '));
  const d = await q('c.m.v.m.c. sabaxans');
  check(d.length === 1 && d[0] === 'C.M.V.M.C. DE SABAXANS', '«c.m.v.m.c.» con puntos, igual');
  const e = await q('Comunidad de Montes Vecinales en Mano Común de Cexo');
  check(e.length === 1 && e[0] === 'CMVMC DE CEXO', 'también la forma en castellano', 'castellano → ' + e.join(', '));
  await q('');
  check((await count(page)) === '460 promotores', 'no se fusiona ninguna comunidad: siguen siendo 460 promotores');
  await page.context().close();
}

console.log('(e) aviso de valores no válidos del enlace');
{
  const msg = 'Se han ignorado valores no válidos del enlace';
  const page = await open(BASE + '?pag=promotores&ces=S&tipo=xx&porden=zz');
  check(await page.isVisible('#notice') && (await page.textContent('#notice')).includes(msg), 'sale al abrir un enlace con valores no válidos');
  await page.click('#pages a[data-pag="proyectos"]'); await settle(page);
  check(!(await page.isVisible('#notice')), 'desaparece al cambiar de pestaña');
  await page.goBack(); await settle(page);
  check(!(await page.isVisible('#notice')), 'y no vuelve con «Atrás»');
  const p2 = await open(BASE + '?pag=promotores&ces=S&tipo=xx');
  await p2.click('#f-clear'); await settle(p2);
  check(!(await p2.isVisible('#notice')), 'desaparece al limpiar los filtros');
  const p3 = await open(BASE + '?pag=promotores&ces=S&tipo=xx');
  await p3.click('#f-status button[data-clear="ces"]'); await settle(p3);
  check(!(await p3.isVisible('#notice')), 'desaparece al quitar un filtro con su chip');
  const p4 = await open(BASE + '?pag=promotores&ids=' + encodeURIComponent(data.rows[0][F.codigo_pa]) + '&tipo=xx');
  await p4.click('#pages a[data-pag="resumen"]'); await settle(p4);
  check(await p4.isVisible('#notice') && (await p4.textContent('#notice')).includes('Lista compartida') && !(await p4.textContent('#notice')).includes(msg),
    'con una lista compartida, la lista sigue y solo se va el aviso');
  for (const p of [page, p2, p3, p4]) await p.context().close();
}

console.log('(f) móvil (375 px)');
for (const scheme of ['light', 'dark']) {
  const page = await open(BASE + '?pag=promotores', { width: 375, height: 812, scheme });
  const ph = await page.evaluate(() => {
    const i = document.getElementById('f-q'), cs = getComputedStyle(i), c = document.createElement('canvas').getContext('2d');
    c.font = cs.fontSize + ' ' + cs.fontFamily;
    return { t: i.placeholder, w: c.measureText(i.placeholder).width, room: i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
  });
  check(ph.w <= ph.room, `${scheme}: el texto del buscador cabe («${ph.t}», ${Math.round(ph.w)} de ${Math.round(ph.room)} px)`, `${scheme}: buscador ${JSON.stringify(ph)}`);
  check(await page.isVisible('#f-toggle') && !(await page.isVisible('#f-ccaa')) && !(await page.isVisible('#f-more-btn')) && !(await page.isVisible('#f-clear')),
    `${scheme}: filtros plegados tras «Filtros»`);
  const pos = await page.evaluate(() => ({ h: document.getElementById('h-table').getBoundingClientRect().top, card: document.querySelector('#pcards > li').getBoundingClientRect().top }));
  check(pos.h < 812 && pos.card < 812, `${scheme}: la primera pantalla llega a la primera tarjeta (encabezado ${Math.round(pos.h)} px, tarjeta ${Math.round(pos.card)} px de 812)`, `${scheme}: posiciones ${JSON.stringify(pos)}`);
  await page.click('#f-toggle'); await settle(page, 150);
  check((await page.getAttribute('#f-toggle', 'aria-expanded')) === 'true' && await page.isVisible('#f-ccaa') && await page.isVisible('#f-clear'), `${scheme}: «Filtros» los despliega`);
  const cut = await page.evaluate(() => [...document.querySelectorAll('.f-main select')].map((s) => {
    const cs = getComputedStyle(s), c = document.createElement('canvas').getContext('2d');
    c.font = cs.fontSize + ' ' + cs.fontFamily;
    const t = s.options[s.selectedIndex].text;
    return [t, c.measureText(t).width <= s.clientWidth - parseFloat(cs.paddingLeft) - 28];
  }));
  check(cut.every((x) => x[1]), `${scheme}: los desplegables se leen enteros (${cut.map((x) => x[0]).join(', ')})`, `${scheme}: cortados ${JSON.stringify(cut)}`);
  await page.selectOption('#f-ccaa', 'Galicia'); await settle(page);
  await page.click('#f-toggle'); await settle(page, 150);
  check((await page.textContent('#f-toggle-n')) === '1' && (await page.getAttribute('#f-toggle', 'aria-label')) === 'Filtros (1 activo)' && (await page.textContent('#f-status')).includes('Galicia'),
    `${scheme}: plegado, «Filtros» cuenta 1 y el chip sigue a la vista`);
  await page.selectOption('#f-ccaa', '').catch(() => {});
  await page.goto(BASE + '?pag=promotores&q=Smartree'); await settle(page, 400);
  const card = await page.$eval('#pcards > li', (l) => ({ chip: l.querySelector('.chip.tha.is-atip')?.textContent || '', note: l.querySelector('.card-atip')?.textContent || '', ofert: l.querySelector('.chip[title]')?.getAttribute('title') }));
  check(card.chip.startsWith('3.057') && card.note === '3.057 t/ha: dato tal como figura en el registro; conviene contrastarlo.' && card.ofert === OFERT_TIP,
    `${scheme}: tarjeta de Smartree con t/ha marcada, la nota visible y el tooltip en las cedibles`, `${scheme}: tarjeta ${JSON.stringify(card)}`);
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(ov <= 0, `${scheme}: sin desborde horizontal`, `${scheme}: desborde ${ov}`);
  // Contraste del icono ámbar sobre el fondo de su chip (≥ 3:1, gráfico).
  const ratio = await page.$eval('#pcards .chip.tha.is-atip', (c) => {
    const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
    const L = (v) => { const [r, g, b] = v.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const a = L(rgb(getComputedStyle(c.querySelector('.atip-ico')).color)), b = L(rgb(getComputedStyle(c).backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  check(ratio >= 3, `${scheme}: icono ámbar con contraste ${ratio.toFixed(1)}:1`, `${scheme}: contraste ${ratio}`);
  check(page.errors.length === 0, `${scheme}: consola limpia`, 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

console.log('(g) escritorio oscuro');
{
  const page = await open(BASE + '?pag=promotores&porden=tha', { scheme: 'dark' });
  const ratio = await page.$eval('#ptbody td.tha .atip', (s) => {
    const rgb = (x) => x.match(/[\d.]+/g).slice(0, 3).map(Number);
    const L = (v) => { const [r, g, b] = v.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    let bg = s.closest('td'), c = getComputedStyle(bg).backgroundColor;
    while (/rgba\(.*, 0\)|transparent/.test(c) && bg.parentElement) { bg = bg.parentElement; c = getComputedStyle(bg).backgroundColor; }
    const a = L(rgb(getComputedStyle(s.querySelector('.atip-ico')).color)), b = L(rgb(c));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  check(ratio >= 3, `icono ámbar en la tabla oscura: ${ratio.toFixed(1)}:1`, 'contraste oscuro ' + ratio);
  check(page.errors.length === 0, 'consola limpia', 'consola: ' + page.errors.join(' | '));
  await page.context().close();
}

await browser.close();
if (failures.length) { console.log(`\n${failures.length} fallo(s)`); process.exit(1); }
console.log('\nTodo bien');
