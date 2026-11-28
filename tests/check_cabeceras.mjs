// H4 (tarea 3): cabeceras de seguridad de un despliegue de Vercel y avisos de la CSP, en Chrome headless.
// Recorre las 4 páginas × móvil/escritorio × claro/oscuro; en cada una abre la ficha de un proyecto
// y en «Proyectos» descarga el CSV. Cualquier aviso de la CSP (también en Report-Only) cuenta como fallo,
// salvo los de la barra de Vercel (vercel.live), que solo existe en los preview y se listan aparte.
// Uso: VISOR_URL=https://… npm run check:cabeceras
import { chromium } from 'playwright-core';

// También vale http://localhost:… con un servidor que ponga las cabeceras de dist/vercel.json.
if (!/^(https:\/\/|http:\/\/localhost:)/.test(process.env.VISOR_URL || '')) { console.log('Falta VISOR_URL=https://… (un despliegue de Vercel)'); process.exit(2); }
const BASE = process.env.VISOR_URL.replace(/\/?$/, '/');
console.log('Página: ' + BASE);
const failures = [];
const bad = (m) => { failures.push(m); console.log('  ✗ ' + m); };

console.log('(1) Cabeceras de la respuesta');
const ESPERADAS = {
  'x-content-type-options': (v) => v === 'nosniff',
  'referrer-policy': (v) => v === 'strict-origin-when-cross-origin',
  'permissions-policy': (v) => /camera=\(\)/.test(v) && /geolocation=\(\)/.test(v) && /microphone=\(\)/.test(v),
  'x-frame-options': (v) => v === 'DENY',
  'content-security-policy': (v) => v === "frame-ancestors 'none'",
};
const mode = { ro: false, enforce: false };
for (const path of ['', 'data.json', 'grupos.js']) {
  const r = await fetch(BASE + path + '?v=' + Date.now());
  const h = Object.fromEntries(r.headers);
  for (const [k, ok] of Object.entries(ESPERADAS)) if (!h[k] || !ok(h[k])) bad(`/${path}: ${k} = ${h[k] ?? '(no está)'}`);
  if (path === '') {
    const ro = h['content-security-policy-report-only'] || '';
    mode.ro = /script-src 'self' 'sha256-/.test(ro);
    console.log('  CSP Report-Only: ' + (ro || '(no está)'));
    if (!mode.ro) bad('/: falta la Content-Security-Policy-Report-Only con el hash del script');
  }
}
const vj = await fetch(BASE + 'vercel.json');
if (vj.status !== 404) bad('/vercel.json se sirve (' + vj.status + ')');
if (!failures.length) console.log('  ✓ nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options y frame-ancestors en /, data.json y grupos.js; /vercel.json no se sirve');

console.log('(2) Avisos de la CSP: 4 páginas × móvil/escritorio × claro/oscuro');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
const VIEWS = { escritorio: { viewport: { width: 1360, height: 900 } }, movil: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } };
const toolbar = [];
for (const pag of ['resumen', 'proyectos', 'promotores', 'metodo']) {
  for (const [vn, vo] of Object.entries(VIEWS)) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ ...vo, colorScheme: scheme, acceptDownloads: true });
      await ctx.addInitScript(() => {
        window.__csp = [];
        document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ← ' + (e.blockedURI || 'inline') + (e.sourceFile ? ' (' + e.sourceFile + ':' + e.lineNumber + ')' : '')));
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e.message || e)));
      const label = `${pag.padEnd(10)} ${vn.padEnd(10)} ${scheme.padEnd(5)}`;
      try {
        await page.goto(BASE + (pag === 'resumen' ? '' : '?pag=' + pag), { waitUntil: 'load' });
        await page.waitForSelector('#pages a[aria-current="page"]', { timeout: 10000 });
        await page.waitForTimeout(400);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(300);
        if (pag === 'proyectos') {
          if (await page.isVisible('#t-csv')) await Promise.all([page.waitForEvent('download'), page.click('#t-csv')]);
          const nm = page.locator('#tbody button.nm[data-pa]:visible, #cards button.nm[data-pa]:visible').first();
          await nm.click();
          await page.waitForSelector('#sheet:not([hidden])', { timeout: 5000 });
          await page.waitForTimeout(300);
        }
        const v = await page.evaluate(() => window.__csp);
        const own = v.filter((x) => !/vercel\.live/.test(x));
        toolbar.push(...v.filter((x) => /vercel\.live/.test(x)));
        const errs = errors.filter((x) => !/vercel\.live/.test(x));
        if (own.length || errs.length) bad(label + ' ' + [...own, ...errs].slice(0, 3).join(' | '));
        else console.log('  ✓ ' + label + ' sin avisos de la CSP ni errores');
      } catch (e) {
        bad(label + ' ' + String(e.message || e).slice(0, 120));
      } finally {
        await ctx.close();
      }
    }
  }
}
await browser.close();
if (toolbar.length) console.log(`\nAvisos de la barra de Vercel (vercel.live, solo en preview; no cuentan): ${toolbar.length}, p. ej. ${toolbar[0]}`);
if (failures.length) { console.log('\nFALLOS: ' + failures.length); process.exit(1); }
console.log('\nTodo bien: cero avisos de la CSP');
