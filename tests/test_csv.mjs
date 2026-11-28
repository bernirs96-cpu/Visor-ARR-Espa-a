// csvCell (web/app.js): escape de las celdas del CSV exportado, incluida la inyección de fórmulas.
// La función está dentro del IIFE de app.js: se extrae su código fuente y se evalúa aparte.
// Los casos marcados `todo` son el hallazgo H8 de informe_revision_backend.md: hoy fallan.
// node:test los muestra como pendientes y no rompe la batería. Cuando pasen, quitar el `todo`.
// Uso: npm run test:csv
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(root, 'web/app.js'), 'utf8');
const m = src.match(/\n( *)function csvCell\(v\) \{[\s\S]*?\n\1\}/);
assert.ok(m, 'no se encuentra function csvCell en web/app.js');
const ctx = {};
vm.runInNewContext(m[0] + '\nthis.csvCell = csvCell;', ctx);
const { csvCell } = ctx;
const neutralizada = (s) => csvCell(s).replace(/^"/, '').startsWith("'");

test('texto normal y números, tal cual', () => {
  assert.equal(csvCell('Monte Vecinal de Cexo'), 'Monte Vecinal de Cexo');
  assert.equal(csvCell(1377), '1377');
  assert.equal(csvCell('12,5'), '12,5');
  assert.equal(csvCell(''), '');
});

test('separador, comillas y saltos de línea: entre comillas y comillas dobladas', () => {
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('dijo "sí"'), '"dijo ""sí"""');
  assert.equal(csvCell('l1\nl2'), '"l1\nl2"');
});

test('fórmulas con = + @ tabulador y CR: se antepone apóstrofo', () => {
  for (const s of ['=1+1', '+1+1', '@SUM(A1)', '\t=1', '\r=1', '=HYPERLINK("http://x";"y")']) {
    assert.ok(neutralizada(s), JSON.stringify(s) + ' → ' + JSON.stringify(csvCell(s)));
  }
});

test('fórmulas con - inicial (H8)', { todo: 'H8: csvCell no neutraliza «-»' }, () => {
  for (const s of ['-1+1', "-2+3+cmd|' /C calc'!A0"]) {
    assert.ok(neutralizada(s), JSON.stringify(s) + ' → ' + JSON.stringify(csvCell(s)));
  }
});

test('signos de ancho completo ＝ ＋ － ＠ (H8)', { todo: 'H8: csvCell no neutraliza los signos de ancho completo' }, () => {
  for (const s of ['＝1+1', '＋1+1', '－1+1', '＠SUM(A1)']) {
    assert.ok(neutralizada(s), JSON.stringify(s) + ' → ' + JSON.stringify(csvCell(s)));
  }
});

test('un número negativo sigue siendo número aunque se neutralice el «-»', () => {
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell('-3,5'), '-3,5');
});
