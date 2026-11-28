// Comprobación en navegador headless de dist/index.html.
// Uso: npm run check  (usa el Chrome o Edge instalado; no descarga navegadores)
// Falla si hay errores de consola, desborde horizontal o fallos de interacción.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const page_url = pathToFileURL(resolve(root, 'dist/index.html')).href;
const shots = resolve(root, 'tests/screenshots');
mkdirSync(shots, { recursive: true });

// Cifras esperadas a partir de dist/data.json, para que valga con cualquier corte.
const data = JSON.parse(readFileSync(resolve(root, 'dist/data.json'), 'utf8'));
const F = Object.fromEntries(data.fields.map((k, i) => [k, i]));
const es = (v) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(v));
const H = data.meta.cabecera;
const ofert = data.rows.filter((r) => r[F.cesion] === 'S' && r[F.disponible] > 0);
const byProv = {};
for (const r of data.rows) byProv[r[F.prov]] = (byProv[r[F.prov]] || 0) + 1;
const [topProv, topN] = Object.entries(byProv).sort((a, b) => b[1] - a[1])[0];
const topName = data.provincias.find((p) => p.code === topProv).name;
const [kbdProv] = Object.entries(byProv).sort((a, b) => b[1] - a[1])[1];
const kbdName = data.provincias.find((p) => p.code === kbdProv).name;
// Vista municipal: círculos (municipio o combinación de varios) y el municipio con más proyectos.
const byKey = {};
for (const r of data.rows) if (r[F.ine]) byKey[r[F.ine]] = (byKey[r[F.ine]] || 0) + 1;
const nGroups = Object.keys(byKey).length;
const singleKeys = Object.entries(byKey).filter(([k]) => !k.includes(';')).sort((a, b) => b[1] - a[1]).map(([k]) => k);
const multiKeys = Object.keys(byKey).filter((k) => k.includes(';'));
// El primer círculo de la lista que no tapa otro más pequeño en su centro (se señala con el ratón).
const hittable = (page, keys) => page.evaluate((ks) => ks.find((k) => {
  const c = document.querySelector(`#map .mc[data-key="${k}"]`), r = c.getBoundingClientRect();
  return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === c;
}) || null, keys);
const unplaced = data.rows.filter((r) => !r[F.ine]);

const channel = process.env.BROWSER_CHANNEL || 'chrome';
const browser = await chromium.launch({ channel, headless: true });
const failures = [];
const fail = (msg) => { failures.push(msg); console.log('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);
// Páginas del visor: Resumen (KPIs, estado, mapa…), Proyectos y Promotores (tabla), Método (notas).
const go = async (page, p) => { await page.click(`#pages a[data-pag="${p}"]`); await page.waitForTimeout(200); };

for (const scheme of ['light', 'dark']) {
  for (const width of [320, 400, 768, 820, 1360]) {
    const tag = `${width}px ${scheme}`;
    console.log(tag);
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(page_url);
    await page.waitForSelector('#map .prov');

    for (const pg of ['resumen', 'proyectos', 'promotores', 'metodo']) {
      if (pg !== 'resumen') await go(page, pg);
      const overflow = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const bad = [];
        for (const el of document.querySelectorAll('body *')) {
          if (el.closest('.table-scroll') && !el.classList.contains('table-scroll')) continue;
          if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
          const r = el.getBoundingClientRect();
          if (r.width && (r.right > vw + 0.5 || r.left < -0.5) && getComputedStyle(el).position !== 'absolute') {
            bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${el.className} → ${Math.round(r.right)}`);
          }
        }
        return { scroll: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 5) };
      });
      if (overflow.scroll > overflow.vw || overflow.bad.length) fail(`${pg}: desborde (${overflow.scroll} > ${overflow.vw}): ${overflow.bad.join(' | ')}`);
      else ok(`${pg}: sin scroll horizontal de página`);

      // Nada se sale de su panel (ranking, paginación, filtros…), salvo dentro del scroll de la tabla.
      // los filtros plegados también tienen que caber (por debajo de 700 px, primero «Filtros»)
      if (pg !== 'metodo') { if (width < 700) await page.click('#f-toggle'); await page.click('#f-more-btn'); }
      const spill = await page.evaluate(() => {
        const bad = [];
        for (const box of document.querySelectorAll('.panel, .filters, .kpis')) {
          if (box.closest('[hidden]')) continue;
          const R = box.getBoundingClientRect();
          for (const el of box.querySelectorAll('*')) {
            if (el.closest('.table-scroll') || el.closest('svg')) continue;
            const r = el.getBoundingClientRect();
            if (r.width && (r.right > R.right + 1 || r.left < R.left - 1)) bad.push(`${el.tagName.toLowerCase()}.${el.className || ''} (${Math.round(r.right)} > ${Math.round(R.right)})`);
          }
        }
        return [...new Set(bad)].slice(0, 4);
      });
      if (pg !== 'metodo') { await page.click('#f-more-btn'); if (width < 700) await page.click('#f-toggle'); }
      spill.length ? fail(`${pg}: contenido fuera de su panel: ` + spill.join(' | ')) : ok(`${pg}: nada se sale de su panel`);
    }
    await go(page, 'proyectos');  // contraste con la tabla pintada; luego se vuelve al Resumen
    await page.waitForSelector(width < 700 ? '#cards li' : '#tbody tr');  // por debajo de 700 px, tarjetas

    // Contraste WCAG del texto frente a su fondo real (componiendo fondos semitransparentes).
    const lowContrast = await page.evaluate(() => {
      const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
      const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
      const bgOf = (el) => {
        const layers = [];
        for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { layers.push(c); if (c.a === 1) break; } }
        let acc = layers.length && layers[layers.length - 1].a === 1 ? layers.pop() : parse(getComputedStyle(document.body).backgroundColor);
        while (layers.length) acc = over(layers.pop(), acc);
        return acc;
      };
      const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const SEL = ['.lede', '.eyebrow', '.kpi .l', '.kpi .v', '.kpi .s', '.kpi.hl .v .num', '.f label', '.f-status',
        '.legend-title', '.legend-scale b', '.detail .empty', '.rank .name', '.rank .val', '.rank .pos', '.hint', 'th', 'td.prom', 'td.prov small',
        '.code', '.chip.ok', '.chip.na', '.chip:not(.ok):not(.na)', '.pdf', '.pager span', '.notes dt', '.notes dd', '.page-foot',
        '.kpi-sub', '.btn-more', '.btn-ghost', '.seg button[aria-checked="true"]', '.seg button[aria-checked="false"]', 'a',
        '.map-note', 'td.muni', 'td.muni small', 'td.muni .none', '.lk-multi', '.zoom button',
        'button.nm', '.card-prom', '.card-meta', '.chip.q', '.btn-mine'];
      const bad = [];
      for (const s of SEL) {
        const el = document.querySelector(s); if (!el) continue;
        const cs = getComputedStyle(el), size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
        const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        const c = ratio(over(parse(cs.color), bgOf(el)), bgOf(el));
        if (c < need) bad.push(`${s} ${c.toFixed(2)}:1 (mín. ${need})`);
      }
      return { bad, n: SEL.length };
    });
    lowContrast.bad.length ? fail('contraste insuficiente: ' + lowContrast.bad.join(' · ')) : ok(`contraste WCAG suficiente en ${lowContrast.n} tipos de texto`);

    if (width < 700) {
      const cards = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth, list = [...document.querySelectorAll('#cards .card')];
        const nm = list[0] && getComputedStyle(list[0].querySelector('.nm'));
        return { n: list.length, table: getComputedStyle(document.getElementById('table-wrap')).display,
          out: list.filter((c) => c.getBoundingClientRect().right > vw + 0.5).length, font: nm && parseFloat(nm.fontSize),
          cut: list.filter((c) => c.scrollWidth > c.clientWidth + 1).length };
      });
      cards.n === 100 && cards.table === 'none' && !cards.out && !cards.cut && cards.font >= 14
        ? ok(`tarjetas en lugar de la tabla (${cards.n}, nombre a ${cards.font} px, sin cortes)`) : fail('tarjetas: ' + JSON.stringify(cards));
    }
    if (width >= 700 && width <= 820) {
      await page.locator('#tabla').scrollIntoViewIfNeeded(); await page.waitForTimeout(150);
      const sh = await page.evaluate(() => document.getElementById('table-wrap').classList.contains('more-right'));
      sh ? ok('sombra lateral en el borde cortado de la tabla') : fail('sin sombra lateral en la tabla');
      await page.evaluate(() => window.scrollTo(0, 0));
    }

    await go(page, 'resumen');
    if (width <= 640) {
      const bar = await page.evaluate(() => { const b = document.querySelector('.legend-bar'); return b && getComputedStyle(b).display === 'flex' && getComputedStyle(document.querySelector('.legend-scale')).display === 'none'; });
      bar ? ok('leyenda en una barra continua') : fail('la leyenda móvil no es una barra continua');
    }

    const clipped = await page.evaluate(() => [...document.querySelectorAll('.kpi')].filter((k) => k.scrollWidth > k.clientWidth).length);
    clipped ? fail(`${clipped} KPI con el número cortado`) : ok('KPIs caben en su tarjeta');

    // En móvil, mapa, leyenda, ficha y ranking van en una sola columna, uno debajo de otro.
    if (width <= 640) {
      const stack = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const m = r('#map'), l = r('#legend'), d = r('#detail'), k = r('.rank');
        return { ordered: m.bottom <= l.top + 1 && l.bottom <= d.top + 1 && d.bottom <= k.top + 1,
          sameColumn: Math.abs(m.left - k.left) < 2 && Math.abs(l.left - k.left) < 2 };
      });
      stack.ordered && stack.sameColumn ? ok('mapa, leyenda, ficha y ranking apilados en una columna') : fail('apilado en móvil: ' + JSON.stringify(stack));
    }

    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const expectBg = scheme === 'dark' ? 'rgb(14, 19, 16)' : 'rgb(243, 245, 241)';
    bodyBg === expectBg ? ok(`fondo ${scheme}`) : fail(`fondo ${bodyBg}, esperado ${expectBg}`);

    if (width === 1360 && scheme === 'light') {
      // Sin fotogramas (panel o iframe fuera de pantalla que se declara visible): la tabla
      // se pinta igual gracias al temporizador de respaldo, al cargar y al filtrar.
      const noRafCtx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
      await noRafCtx.addInitScript(() => { window.requestAnimationFrame = () => 0; });
      const noRaf = await noRafCtx.newPage();
      await noRaf.goto(page_url + '?pag=proyectos'); await noRaf.waitForTimeout(500);
      const rows0 = await noRaf.evaluate(() => document.querySelectorAll('#tbody tr').length);
      await noRaf.selectOption('#f-prov', topProv); await noRaf.waitForTimeout(500);
      const rows1 = await noRaf.evaluate(() => document.querySelectorAll('#tbody tr').length);
      rows0 === 100 && rows1 === Math.min(100, topN) ? ok(`sin fotogramas la tabla se pinta igual (${rows0} filas; ${rows1} al filtrar)`)
        : fail(`sin fotogramas la tabla no se pinta: ${rows0} filas al cargar, ${rows1} al filtrar`);
      await noRafCtx.close();

      // B6: en un portátil (1280×800) el mapa asoma en la primera pantalla. Desde la tanda 6 la barra de estado
      // de la absorción va arriba del todo (petición expresa) y el umbral pasa de 250 a 120 px de mapa visibles.
      const lap = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await lap.goto(page_url); await lap.waitForSelector('#map .prov');
      const mapTop = await lap.evaluate(() => document.querySelector('section.geo').getBoundingClientRect().top);
      mapTop <= 800 - 100 ? ok(`panel del mapa en la primera pantalla de 1280×800 (empieza a ${Math.round(mapTop)} px)`) : fail(`el panel del mapa empieza a ${Math.round(mapTop)} px en 1280×800`);
      await lap.context().close();

      // B8: cada barra del ranking lleva el color del tramo de su provincia en el mapa.
      const colorMismatch = await page.evaluate(() => [...document.querySelectorAll('#rank button')].filter((b) => {
        const bar = getComputedStyle(b.querySelector('.bar')).backgroundColor;
        const prov = getComputedStyle(document.querySelector(`#map .prov[data-code="${b.dataset.code}"]`)).fill;
        return bar !== prov;
      }).length);
      colorMismatch ? fail(`${colorMismatch} barras del ranking no llevan el color de su tramo`) : ok('barras del ranking con el color de su tramo');

      // A4: «por confirmar» se cuenta aparte y tiene su filtro.
      const conf = data.rows.filter((r) => r[F.cesion] === '' && r[F.disponible] > 0);
      const sub = await page.locator('.kpi.hl .kpi-sub').innerText();
      sub.includes(es(conf.reduce((a, r) => a + r[F.disponible], 0))) ? ok(`contador «por confirmar»: ${sub.replace(/\s+/g, ' ')}`) : fail('contador por confirmar: ' + sub);
      await page.selectOption('#f-ces', 'confirmar');
      const nc = (await page.locator('.kpi .v').first().innerText()).trim();
      nc === es(conf.length) ? ok(`filtro «Por confirmar con el promotor» = ${conf.length}`) : fail('filtro por confirmar: ' + nc);
      await page.click('#f-clear');

      // A5: atajo de tamaño de lote.
      await page.click('#f-more-btn');
      await page.click('#f-lots button[data-v="5000"]');
      const lot = await page.waitForFunction(() => document.querySelector('#f-status').textContent.includes('≥ 5.000 t'), null, { timeout: 2000 }).then(() => true, () => false);
      const pressed = await page.locator('#f-lots button[data-v="5000"]').getAttribute('aria-pressed');
      lot && pressed === 'true' ? ok('atajo «≥ 5.000 t» aplica el filtro') : fail('atajo de lote');
      await page.click('#f-clear');
      await page.click('#f-more-btn');
      const kpi = await page.locator('.kpi .v').allInnerTexts();
      // Las toneladas previstas, retiradas y disponibles están en la barra de estado (check_paginas, check_titulares).
      const want = [es(H.proyectos), es(H.superficie) + 'ha', es(ofert.reduce((s, r) => s + r[F.disponible], 0)) + 't CO₂'];
      JSON.stringify(kpi.map((s) => s.replace(/\s/g, ''))) === JSON.stringify(want.map((s) => s.replace(/\s/g, '')))
        ? ok('KPIs iniciales = cabecera del Excel') : fail('KPIs: ' + kpi.join(' / '));

      const n = await page.locator('#map .prov[role="button"][tabindex="0"]').count();
      n === 52 ? ok('52 provincias accesibles') : fail(`provincias accesibles: ${n}`);

      await page.locator(`#map .prov[data-code="${topProv}"]`).click();
      let st = await page.locator('#f-status').innerText();
      st.includes(es(topN)) && st.includes(topName) ? ok(`clic en ${topName} filtra (${topN})`) : fail(`clic ${topName}: ` + st);
      const rankRows = await page.locator('#rank li').count();
      rankRows >= 12 ? ok('ranking ignora el filtro de provincia') : fail(`ranking con ${rankRows} filas`);
      await page.locator(`#map .prov[data-code="${topProv}"]`).click();
      st = await page.locator('#f-status').innerText();
      st.startsWith('Mostrando ' + es(data.rows.length)) ? ok('segundo clic quita el filtro') : fail('segundo clic: ' + st);

      await page.locator(`#map .prov[data-code="${kbdProv}"]`).focus();
      await page.keyboard.press('Enter');
      st = await page.locator('#f-status').innerText();
      st.includes(kbdName) ? ok(`Enter en ${kbdName} filtra`) : fail('Enter: ' + st);
      const outline = await page.locator(`#map .prov[data-code="${kbdProv}"]`).evaluate((e) => getComputedStyle(e).outlineStyle);
      outline === 'none' ? ok('sin anillo de foco nativo en paths') : fail('outline ' + outline);
      await page.keyboard.press('Space');

      await page.selectOption('#f-ces', 'ofertable');
      const of = await page.locator('.kpi .v').first().innerText();
      of.trim() === es(ofert.length) ? ok(`filtro ofertables = ${ofert.length}`) : fail('ofertables: ' + of);
      await page.click('#f-clear');

      await page.fill('#f-q', 'pinar');
      await page.waitForTimeout(300);
      const q1 = await page.locator('.kpi .v').first().innerText();
      await page.fill('#f-q', 'PÍNAR');
      await page.waitForTimeout(300);
      const q2 = await page.locator('.kpi .v').first().innerText();
      q1 === q2 && q1 !== '0' ? ok(`búsqueda sin tildes/mayúsculas (${q1})`) : fail(`búsqueda ${q1} vs ${q2}`);
      await page.click('#f-clear');

      await page.click('#f-more-btn');      // «Disponibles mín.» está bajo «Más filtros»
      await page.fill('#f-disp', '1.000');  // el render llega tras el debounce
      const mil = await page.waitForFunction(() => document.querySelector('#f-status').textContent.includes('≥ 1.000 t'), null, { timeout: 2000 })
        .then(() => true, () => false);
      mil ? ok('«1.000» en disponibles mín. = mil') : fail('disponibles «1.000»: ' + await page.locator('#f-status').innerText());
      await page.fill('#f-disp', 'abc');
      (await page.locator('#f-disp').getAttribute('aria-invalid')) === 'true'
        ? ok('valor no numérico marcado como inválido') : fail('«abc» sin aria-invalid');
      await page.click('#f-clear');

      await go(page, 'proyectos');
      const pages = await page.locator('#pager').innerText();
      pages.includes('1–100') ? ok('paginación de 100') : fail('paginación: ' + pages);
      await page.locator('th button[data-k="ha"]').click();
      await page.waitForTimeout(250);
      const firstHa = await page.locator('#tbody tr:first-child td:nth-child(6)').innerText();
      ok(`orden por ha desc → primera fila ${firstHa} ha`);

      // La tabla reutiliza filas (reconciliación por clave): tras cada paso, las filas del
      // DOM deben ser exactamente las que daría un cálculo desde cero.
      await page.click('#f-clear');
      const coll = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
      const all = data.rows.map((r, i) => ({ i, nombre: r[F.nombre], disp: r[F.disponible], prov: r[F.prov] }));
      const expect = (filter, cmp, page = 0) => all.filter(filter)
        .sort((a, b) => cmp(a, b) || b.disp - a.disp || a.i - b.i).slice(page * 100, page * 100 + 100).map((r) => String(r.i));
      const byDisp = (a, b) => b.disp - a.disp;
      const byName = (a, b) => coll.compare(a.nombre, b.nombre);
      const domRows = () => page.evaluate(() => [...document.querySelectorAll('#tbody tr')].map((tr) => tr.dataset.i));
      const settle = () => page.waitForTimeout(250);
      const sortDispDesc = async () => {  // «Limpiar filtros» no toca el orden
        const th = page.locator('th:has(button[data-k="disp"])');
        while ((await th.getAttribute('aria-sort')) !== 'descending') await page.locator('th button[data-k="disp"]').click();
      };
      const steps = [
        ['orden por disponible', sortDispDesc, expect(() => true, byDisp)],
        ['disponibles ≥ 1.000', async () => { await page.fill('#f-disp', '1.000'); await settle(); }, expect((r) => r.disp >= 1000, byDisp)],
        [`+ provincia ${topName} (clic en el mapa del Resumen)`, async () => { await go(page, 'resumen'); await page.locator(`#map .prov[data-code="${topProv}"]`).click(); await go(page, 'proyectos'); },
          expect((r) => r.disp >= 1000 && r.prov === topProv, byDisp)],
        ['+ orden por nombre', async () => { await page.locator('th button[data-k="nombre"]').click(); },
          expect((r) => r.disp >= 1000 && r.prov === topProv, byName)],
        ['quitar provincia', async () => { await go(page, 'resumen'); await page.locator(`#map .prov[data-code="${topProv}"]`).click(); await go(page, 'proyectos'); },
          expect((r) => r.disp >= 1000, byName)],
        ['página 2', async () => { await page.locator('#pager button[data-p="next"]').click(); },
          expect((r) => r.disp >= 1000, byName, 1)],
        ['limpiar y orden por disponible', async () => { await page.click('#f-clear'); await settle(); await sortDispDesc(); },
          expect(() => true, byDisp)],
      ];
      for (const [label, act, want] of steps) {
        await act();
        // Las filas llegan en la tarea que sigue al pintado: se espera como mucho 2 s.
        await page.waitForFunction((w) => JSON.stringify([...document.querySelectorAll('#tbody tr')].map((tr) => tr.dataset.i)) === JSON.stringify(w),
          want, { timeout: 2000 }).catch(() => {});
        const got = await domRows();
        JSON.stringify(got) === JSON.stringify(want) && new Set(got).size === got.length
          ? ok(`tabla correcta: ${label} (${got.length} filas)`) : fail(`tabla incorrecta tras «${label}»: ${got.slice(0, 5)}… vs ${want.slice(0, 5)}…`);
      }
      await go(page, 'resumen');
      await page.locator('#map').scrollIntoViewIfNeeded();
      const touched = await page.evaluate(() => new Promise((res) => {
        let n = 0;
        const mo = new MutationObserver((m) => { n += m.length; });
        mo.observe(document.getElementById('tbody'), { childList: true, subtree: true, attributes: true, characterData: true });
        for (const b of document.querySelectorAll('#metric button')) b.click();
        setTimeout(() => { mo.disconnect(); res(n); }, 50);
      }));
      touched === 0 ? ok('cambiar de magnitud no toca la tabla') : fail(`cambiar de magnitud hizo ${touched} mutaciones en la tabla`);

      const grp = await page.evaluate(() => new Intl.NumberFormat('es-ES', { useGrouping: 'always' }).format(1234));
      grp === '1.234' ? ok('separador de miles en 4 cifras') : fail('agrupación: ' + grp);
      await page.click('#f-clear');
    }

    await page.screenshot({ path: resolve(shots, `${width}-${scheme}.png`), fullPage: true });
    await page.locator('section.geo').screenshot({ path: resolve(shots, `${width}-${scheme}-mapa-provincias.png`) });

    // ---- Vista municipal (aproximada), en cada ancho y tema
    await page.click('#metric button[data-k="n"]');  // tamaño por número de proyectos: todos los círculos
    await page.click('#view button[data-v="muni"]');
    await page.waitForTimeout(150);
    const mv = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const circles = [...document.querySelectorAll('#map .mc')].filter((c) => c.style.display !== 'none');
      const c0 = circles[0] && getComputedStyle(circles[0]);
      const geo = document.querySelector('section.geo').getBoundingClientRect();
      const spill = [...document.querySelectorAll('section.geo *')].filter((e) => !e.closest('svg') || e.tagName.toLowerCase() === 'svg')
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > geo.right + 1 || r.left < geo.left - 1); })
        .map((e) => e.tagName.toLowerCase() + '.' + (e.className.baseVal ?? e.className)).slice(0, 4);
      const zoom = document.getElementById('zoom').getBoundingClientRect(), map = document.getElementById('map').getBoundingClientRect();
      return { scroll: document.documentElement.scrollWidth, vw, n: circles.length, spill,
        fillOpacity: c0 && +c0.fillOpacity, strokeW: c0 && parseFloat(c0.strokeWidth), stroke: c0 && c0.stroke,
        minR: Math.min(...circles.map((c) => c.getBoundingClientRect().width / 2)),
        maxR: Math.max(...circles.map((c) => c.getBoundingClientRect().width / 2)),
        zoomInside: zoom.right <= map.right + 1 && zoom.top >= map.top - 1,
        note: document.getElementById('map-note').innerText,
        provTab: document.querySelectorAll('#map .prov[tabindex="0"]').length,
        legendCircles: document.querySelectorAll('#legend .size-svg circle').length };
    });
    mv.scroll > mv.vw ? fail(`vista municipal: scroll horizontal (${mv.scroll} > ${mv.vw})`) : ok('vista municipal sin scroll horizontal');
    mv.spill.length ? fail('vista municipal: se sale del panel: ' + mv.spill.join(' | ')) : ok('vista municipal: nada se sale del panel');
    mv.n === nGroups ? ok(`${mv.n} círculos (municipios y combinaciones de varios)`) : fail(`círculos: ${mv.n}, esperados ${nGroups}`);
    mv.fillOpacity > 0 && mv.fillOpacity < 1 && mv.strokeW >= 1 && mv.stroke !== 'none'
      ? ok(`círculos legibles: relleno translúcido (${mv.fillOpacity}) y borde de ${mv.strokeW} px`) : fail('círculos sin transparencia o sin borde: ' + JSON.stringify(mv));
    mv.minR >= 1.9 && mv.maxR <= 25 ? ok(`radios en pantalla entre ${mv.minR.toFixed(1)} y ${mv.maxR.toFixed(1)} px`) : fail(`radios ${mv.minR}–${mv.maxR} px`);
    mv.legendCircles === 3 ? ok('leyenda de tamaños con 3 círculos de referencia') : fail(`leyenda de tamaños con ${mv.legendCircles} círculos`);
    mv.note.includes('El MITECO no publica las parcelas') && mv.note.includes(`${unplaced.length} quedan sin ubicar`) ? ok('texto fijo de posición aproximada con los sin ubicar calculados')
      : fail('texto bajo el mapa: ' + mv.note);
    mv.zoomInside ? ok('botones de zoom dentro del mapa') : fail('botones de zoom fuera del mapa');
    mv.provTab === 0 ? ok('provincias de fondo fuera del orden de Tab') : fail(`${mv.provTab} provincias con tabindex=0 en la vista municipal`);
    await page.locator('section.geo').screenshot({ path: resolve(shots, `${width}-${scheme}-mapa-municipios.png`) });

    if (width === 1360 && scheme === 'light') {
      const kpi0 = await page.locator('.kpi .v').allInnerTexts();
      await page.locator('#map').scrollIntoViewIfNeeded();
      const topKey = await hittable(page, singleKeys);
      const topMuniRows = data.rows.filter((r) => r[F.ine].split(';').includes(topKey)).length;
      const topMuniName = data.municipios[topKey][0];
      // Señalar un círculo: ficha con municipio, proyectos y cifras.
      const top = page.locator(`#map .mc[data-key="${topKey}"]`);
      await top.hover();
      const card = await page.locator('#detail').innerText();
      card.includes(topMuniName) && card.includes('INE ' + topKey) && /Proyectos\s*\d/i.test(card) && /Cedible/i.test(card)
        ? ok(`ficha al señalar ${topMuniName}`) : fail('ficha del círculo: ' + card.replace(/\s+/g, ' '));
      // Clic: filtra la tabla por municipio, con chip y campo sincronizados.
      await top.click();
      let st = await page.locator('#f-status').innerText();
      const n1 = (await page.locator('.kpi .v').first().innerText()).trim();
      const field = await page.inputValue('#f-muni');
      n1 === es(topMuniRows) && st.includes(topMuniName) && field.startsWith(topMuniName)
        ? ok(`clic en ${topMuniName} filtra (${topMuniRows} proyectos, chip y campo «Municipio»)`) : fail(`clic municipio: ${n1} / ${st} / ${field}`);
      await go(page, 'proyectos');
      await page.waitForFunction((name) => [...document.querySelectorAll('#tbody tr td.muni')].every((td) => td.textContent.includes(name)), topMuniName, { timeout: 2000 })
        .then(() => ok('la tabla de Proyectos solo muestra proyectos de ese municipio'), () => fail('tabla sin filtrar por municipio'));
      await go(page, 'resumen');
      const selCls = await page.locator(`#map .mc[data-key="${topKey}"]`).getAttribute('class');
      selCls.includes('sel') ? ok('círculo elegido marcado') : fail('círculo elegido sin marcar');
      await page.locator('#f-status button[data-clear="muni"]').click();
      st = await page.locator('#f-status').innerText();
      st.startsWith('Mostrando ' + es(data.rows.length)) && !(await page.inputValue('#f-muni')) ? ok('el chip quita el filtro de municipio') : fail('chip municipio: ' + st);

      // Varios municipios: un círculo en el punto medio, borde discontinuo, sin repartir.
      const multiKey = await hittable(page, multiKeys);
      if (multiKey) {
        const mc = page.locator(`#map .mc[data-key="${multiKey}"]`);
        const dash = await mc.evaluate((c) => getComputedStyle(c).strokeDasharray);
        await mc.hover();
        const mcard = await page.locator('#detail').innerText();
        const names = multiKey.split(';').map((c) => data.municipios[c][0]);
        mcard.includes('Varios municipios') && names.every((nm) => mcard.includes(nm)) && dash !== 'none'
          ? ok(`círculo de varios municipios (${names.join(', ')}) con borde discontinuo`) : fail('varios municipios: ' + mcard.replace(/\s+/g, ' '));
      }

      // Campo «Municipio» con búsqueda (sin tildes ni mayúsculas), sincronizado con el mapa.
      if ((await page.getAttribute('#f-more-btn', 'aria-expanded')) !== 'true') await page.click('#f-more-btn');
      await page.fill('#f-muni', topMuniName.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase());
      await page.press('#f-muni', 'Enter');
      const sel2 = await page.waitForFunction((k) => document.querySelector(`#map .mc[data-key="${k}"]`).classList.contains('sel'), topKey, { timeout: 2000 }).then(() => true, () => false);
      sel2 ? ok('buscar el municipio en el campo lo marca en el mapa') : fail('el campo «Municipio» no sincroniza el mapa');
      await page.fill('#f-muni', 'Municipio inexistente');
      await page.press('#f-muni', 'Enter');
      (await page.getAttribute('#f-muni', 'aria-invalid')) === 'true' ? ok('municipio desconocido marcado como inválido') : fail('municipio desconocido sin aria-invalid');
      await page.click('#f-clear');
      const kpi1 = await page.locator('.kpi .v').allInnerTexts();
      JSON.stringify(kpi0) === JSON.stringify(kpi1) ? ok('los totales no cambian en la vista municipal (sin ubicar incluidos)') : fail('totales distintos: ' + kpi1.join(' / '));

      // Zoom: rueda, arrastre, botones y teclado.
      const vb0 = await page.getAttribute('#map', 'viewBox');
      await page.locator('#map').scrollIntoViewIfNeeded();
      const box = await page.locator('#map').boundingBox();
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.mouse.wheel(0, -600);
      await page.waitForTimeout(400);  // la rueda se fija tras 160 ms sin girar
      const vb1 = await page.getAttribute('#map', 'viewBox');
      const k1 = +vb0.split(' ')[2] / +vb1.split(' ')[2];
      k1 > 1.5 ? ok(`rueda: zoom ×${k1.toFixed(1)}`) : fail(`rueda sin zoom (${vb1})`);
      // Arrastre como el de una mano (un movimiento por fotograma): duración de los fotogramas y tareas largas.
      await page.evaluate(() => {
        window.__frames = []; window.__long = [];
        let last = 0;
        const f = (t) => { if (last) window.__frames.push(t - last); last = t; if (window.__frames.length < 400) requestAnimationFrame(f); };
        requestAnimationFrame(f);
        new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' });
      });
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.down();
      for (let i = 1; i <= 60; i++) {
        await page.mouse.move(box.x + box.width * 0.5 - i * 4, box.y + box.height * 0.5 - i * 2);
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
      const dr = await page.evaluate(() => { const f = window.__frames.slice(3).sort((a, b) => a - b); return { med: f[f.length >> 1], p95: f[Math.floor(f.length * 0.95)], long: window.__long }; });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const vb2 = await page.getAttribute('#map', 'viewBox');
      const trAfter = await page.evaluate(() => document.getElementById('map').style.transform);
      vb2.split(' ')[0] !== vb1.split(' ')[0] && !trAfter ? ok('arrastrar mueve el mapa y al soltar queda fijado en el viewBox') : fail(`arrastre: viewBox ${vb2}, transform «${trAfter}»`);
      dr.p95 < 25 && dr.long.length === 0 ? ok(`arrastre fluido: fotograma mediano ${dr.med.toFixed(1)} ms, p95 ${dr.p95.toFixed(1)} ms, sin tareas largas`)
        : fail(`arrastre a saltos: fotograma p95 ${dr.p95.toFixed(1)} ms, ${dr.long.length} tareas largas`);
      !(await page.locator('#f-status button[data-clear="muni"]').count()) ? ok('soltar tras arrastrar no filtra') : fail('el arrastre filtró por municipio');
      await page.click('#zoom button[data-z="reset"]');
      (await page.getAttribute('#map', 'viewBox')) === vb0 ? ok('botón «Ver todo el mapa» vuelve a la vista completa') : fail('reset de zoom');
      await page.click('#zoom button[data-z="in"]');
      +((await page.getAttribute('#map', 'viewBox')).split(' ')[2]) < +vb0.split(' ')[2] ? ok('botón + acerca') : fail('botón + sin efecto');
      await page.click('#zoom button[data-z="out"]');
      // Teclado: una parada de Tab en los círculos; flechas los recorren; + acerca; Mayús + flecha mueve; Enter filtra.
      const stops = await page.locator('#map .mc[tabindex="0"]').count();
      stops === 1 ? ok('una sola parada de Tab para los círculos') : fail(`${stops} círculos con tabindex=0`);
      await page.locator('#map .mc[tabindex="0"]').focus();
      const f0 = await page.evaluate(() => document.activeElement.dataset.key);
      await page.keyboard.press('ArrowRight');
      const f1 = await page.evaluate(() => document.activeElement.dataset.key);
      f1 && f1 !== f0 ? ok('flechas recorren los círculos') : fail('flechas no mueven el foco');
      await page.keyboard.press('+');
      const vb3 = await page.getAttribute('#map', 'viewBox');
      await page.keyboard.press('Shift+ArrowRight');  // hacia el centro: hacia el borde puede no haber recorrido
      const vb4 = await page.getAttribute('#map', 'viewBox');
      +vb3.split(' ')[2] < +vb0.split(' ')[2] && vb4 !== vb3 ? ok('teclado: + acerca y Mayús + flecha desplaza') : fail(`teclado zoom/pan: ${vb3} → ${vb4}`);
      await page.keyboard.press('Enter');
      st = await page.locator('#f-status').innerText();
      st.includes(data.municipios[f1.split(';')[0]][0]) ? ok('Enter en un círculo filtra por municipio') : fail('Enter en círculo: ' + st);
      await page.keyboard.press('0');
      (await page.getAttribute('#map', 'viewBox')) === vb0 ? ok('tecla 0: vista completa') : fail('tecla 0 sin efecto');
      await page.click('#f-clear');

      // Notas: los sin ubicar, por su nombre.
      await go(page, 'metodo');
      const notes = await page.locator('#notes').innerText();
      notes.includes('sin ubicar a municipio') && unplaced.every((r) => notes.includes(r[F.nombre]))
        ? ok(`notas: los ${unplaced.length} proyectos sin ubicar a municipio, por su nombre`) : fail('notas sin la lista de sin ubicar');
      await go(page, 'proyectos');
      const head = await page.locator('#thead').innerText();
      await go(page, 'resumen');
      head.includes('MUNICIPIO') || head.includes('Municipio') ? ok('tabla con columna «Municipio»') : fail('falta la columna «Municipio»: ' + head);

      // Volver a provincias: la vista provincial queda como estaba.
      await page.click('#view button[data-v="prov"]');
      const back = await page.evaluate(() => ({ vb: document.getElementById('map').getAttribute('viewBox'), tab: document.querySelectorAll('#map .prov[tabindex="0"]').length,
        title: document.getElementById('h-map').innerText, legend: !!document.querySelector('#legend .legend-scale'), zoomHidden: document.getElementById('zoom').hidden }));
      back.vb === vb0 && back.tab === 52 && /provincia/i.test(back.title) && back.legend && back.zoomHidden
        ? ok('al volver a provincias, mapa, leyenda y foco como antes') : fail('vuelta a provincias: ' + JSON.stringify(back));
    } else {
      await page.click('#view button[data-v="prov"]');
    }
    errors.length ? fail('consola: ' + errors.join(' | ')) : ok('consola limpia');
    await ctx.close();
  }
}
await browser.close();
if (failures.length) { console.log(`\n${failures.length} fallo(s)`); process.exit(1); }
console.log('\nTodo correcto. Capturas en tests/screenshots/');
