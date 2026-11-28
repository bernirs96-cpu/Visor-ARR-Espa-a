// Titulares de los gráficos: casos límite de las funciones puras de web/titulares.js.
// Uso: npm run test:titulares  (node:test, sin dependencias)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { module: { exports: {} }, Intl };
vm.runInNewContext(readFileSync(resolve(root, 'web/titulares.js'), 'utf8'), ctx);
const T = ctx.module.exports;

// Serie real sin filtros (proyectos por año de inscripción, corte 30/09/2026).
const REAL = { 2015: 1, 2016: 1, 2017: 5, 2018: 2, 2019: 4, 2020: 15, 2021: 93, 2022: 225, 2023: 268, 2024: 319, 2025: 297, 2026: 147 };
const serie = (o) => Object.entries(o).map(([y, v]) => ({ year: +y, v }));
const OP = { metrica: 'n', parcial: 2026, corte: '30/09/2026' };

test('anual: serie real → máximo 2024 y 2025 un 7 % menos; 2026 parcial no entra', () => {
  assert.equal(T.titularAnual(serie(REAL), { ...OP, n: 1377 }),
    'Las inscripciones alcanzaron su máximo en 2024, con 319 proyectos. En 2025, un 7 % menos.');
});
test('anual: el año parcial nunca se compara, aunque supere al máximo', () => {
  const s = T.titularAnual(serie({ 2024: 100, 2025: 90, 2026: 500 }), { ...OP, n: 690 });
  assert.equal(s, 'Las inscripciones alcanzaron su máximo en 2024, con 100 proyectos. En 2025, un 10 % menos.');
  assert.ok(!s.includes('2026'));
});
test('anual: serie vacía', () => {
  assert.equal(T.titularAnual([], { ...OP, n: 0 }), 'Ningún proyecto cumple los filtros.');
  assert.equal(T.titularAnual(undefined, { ...OP, n: 0 }), 'Ningún proyecto cumple los filtros.');
});
test('anual: filtro que deja 0 proyectos', () => {
  assert.equal(T.titularAnual(serie({ 2024: 0, 2025: 0, 2026: 0 }), { ...OP, n: 0 }), 'Ningún proyecto cumple los filtros.');
});
test('anual: muestra pequeña (< 10 proyectos) → texto neutro, sin conclusiones', () => {
  assert.equal(T.titularAnual(serie({ 2024: 5, 2025: 4 }), { ...OP, n: 9 }), 'Muestra pequeña: 9 proyectos.');
  assert.equal(T.titularAnual(serie({ 2024: 1 }), { ...OP, n: 1 }), 'Muestra pequeña: 1 proyecto.');
  assert.notEqual(T.titularAnual(serie({ 2024: 6, 2025: 4 }), { ...OP, n: 10 }), 'Muestra pequeña: 10 proyectos.');
});
test('anual: un solo año', () => {
  assert.equal(T.titularAnual(serie({ 2023: 12 }), { ...OP, parcial: null, n: 12 }), 'Todas las inscripciones de años completos son de 2023: 12 proyectos.');
  assert.equal(T.titularAnual(serie({ 2022: 0, 2023: 12, 2024: 0, 2026: 3 }), { ...OP, n: 15 }), 'Todas las inscripciones de años completos son de 2023: 12 proyectos.');
  assert.equal(T.titularAnual(serie({ 2026: 14 }), { ...OP, n: 14 }), 'Solo hay datos de 2026, año parcial (hasta el 30/09/2026).');
});
test('anual: empate en el máximo', () => {
  assert.equal(T.titularAnual(serie({ 2022: 40, 2023: 30, 2024: 40, 2025: 35 }), { ...OP, n: 145 }),
    'Las inscripciones alcanzaron su máximo, 40 proyectos por año, en 2022 y 2024. En 2025, un 13 % menos.');
  // empate que incluye el último año completo: no hay segunda frase
  assert.equal(T.titularAnual(serie({ 2023: 20, 2024: 10, 2025: 20 }), { ...OP, n: 50 }),
    'Las inscripciones alcanzaron su máximo, 20 proyectos por año, en 2023 y 2025.');
});
test('anual: el último año completo es el máximo → comparación con el anterior', () => {
  assert.equal(T.titularAnual(serie({ 2023: 10, 2024: 20, 2025: 25 }), { ...OP, n: 55 }),
    'Las inscripciones alcanzaron su máximo en 2025, con 25 proyectos. Es un 25 % más que en 2024.');
});
test('anual: último año completo a cero y variaciones menores del 1 %', () => {
  assert.equal(T.titularAnual(serie({ 2023: 10, 2024: 20, 2025: 0 }), { ...OP, n: 30 }),
    'Las inscripciones alcanzaron su máximo en 2024, con 20 proyectos. En 2025, ninguno.');
  assert.equal(T.titularAnual(serie({ 2024: 1000, 2025: 996 }), { ...OP, n: 1996 }),
    'Las inscripciones alcanzaron su máximo en 2024, con 1.000 proyectos. En 2025, un 0,4 % menos.');
});
test('anual: magnitudes en toneladas, con miles es-ES también de 4 cifras', () => {
  assert.equal(T.titularAnual(serie({ 2024: 1234, 2025: 2345.6 }), { ...OP, metrica: 'prev', n: 30 }),
    'La absorción prevista inscrita alcanzó su máximo en 2025, con 2.346 t CO₂. Es un 90 % más que en 2024.');
  assert.equal(T.titularAnual(serie({ 2024: 1234, 2025: 345 }), { ...OP, metrica: 'disp', n: 30 }),
    'Los proyectos inscritos en 2024 son los que más toneladas disponibles suman: 1.234 t CO₂. En 2025, un 72 % menos.');
});

const P = (nombre, v, n = 5) => ({ nombre, v, n });
test('mapa: provincia que concentra, con y sin filtros', () => {
  const it = [P('Cuenca', 300), P('Soria', 100), P('León', 600)];
  assert.equal(T.titularMapa(it, { metrica: 'prev' }), 'León concentra el 60,0 % de la absorción prevista del total.');
  assert.equal(T.titularMapa(it, { metrica: 'prev', filtrado: true }), 'León concentra el 60,0 % de la absorción prevista del filtro actual.');
  assert.equal(T.titularMapa(it, { metrica: 'n', ambito: 'del mapa municipal' }), 'León concentra el 60,0 % de los proyectos del mapa municipal.');
  assert.equal(T.titularMapa(it, { metrica: 'n', ambito: 'del mapa municipal', filtrado: true }), 'León concentra el 60,0 % de los proyectos del mapa municipal con el filtro actual.');
  assert.equal(T.titularMapa([P('Forcarei', 9), P('Lalín', 9), P('Silleda', 2)], { metrica: 'n', ambito: 'del mapa municipal', masc: true }), 'Forcarei y Lalín concentran el 45,0 % de los proyectos del mapa municipal cada uno.');
});
test('mapa: empate, una sola provincia, 0 proyectos, muestra pequeña y magnitud a cero', () => {
  assert.equal(T.titularMapa([P('Cuenca', 40), P('Soria', 40), P('León', 20)], { metrica: 'ha' }), 'Cuenca y Soria concentran el 40,0 % de la superficie del total cada una.');
  assert.equal(T.titularMapa([P('Cuenca', 40, 12)], { metrica: 'disp', filtrado: true }), 'Cuenca reúne el 100 % de las toneladas disponibles del filtro actual.');
  assert.equal(T.titularMapa([], { metrica: 'prev' }), 'Ningún proyecto cumple los filtros.');
  assert.equal(T.titularMapa([P('Cuenca', 40, 3), P('Soria', 4, 2)], { metrica: 'prev' }), 'Muestra pequeña: 5 proyectos.');
  assert.equal(T.titularMapa([P('Cuenca', 0, 8), P('Soria', 0, 8)], { metrica: 'ret' }), 'Ningún proyecto filtrado tiene toneladas retiradas.');
});
test('ranking: las 3 primeras, con nombres salvo empate en el corte', () => {
  const it = [P('A', 50), P('B', 30), P('C', 10), P('D', 6), P('E', 4)];
  assert.equal(T.titularRanking(it, { metrica: 'prev' }), 'Las 3 primeras provincias (A, B y C) reúnen el 90,0 % de la absorción prevista del total.');
  assert.equal(T.titularRanking([P('A', 50), P('B', 30), P('C', 10), P('D', 10)], { metrica: 'n' }), 'Las 3 primeras provincias reúnen el 90,0 % de los proyectos del total.');
  assert.equal(T.titularRanking([P('A', 50), P('B', 30)], { metrica: 'n' }), 'Solo 2 provincias tienen datos: A y B.');
  assert.equal(T.titularRanking([P('A', 50, 12)], { metrica: 'n' }), 'Solo 1 provincia tiene datos: A.');
});

test('composición: suma exacta y pendiente de emitir', () => {
  const t = { prev: 11315923.21, ret: 448440, disp: 1609011, bolsa: 205714, n: 1377 };
  const c = T.composicion(t);
  assert.equal(Math.round(c.pendiente), 9052758);
  assert.equal(c.segmentos.reduce((s, x) => s + x.v, 0), t.prev);
  assert.equal(c.anomalia, null);
  assert.equal(T.titularEstado(t), 'El MITECO habilita por adelantado el 20\u00a0% de lo previsto; el 80\u00a0% restante espera una metodología ex post que aún no se ha publicado.');
  // 205.714 / 2.263.165 = 9,1 % a la bolsa → ≈ 9 %; el resto, ≈ 91 %
  assert.equal(T.subEstado(t), 'De ese 20\u00a0%, ≈\u00a091\u00a0% disponible o retirada y ≈\u00a09\u00a0% a la bolsa de garantía.');
  assert.equal(T.lineaEstado(t), '11.315.923 t previstas, de las cuales el 20,0 % ya existe como unidad (retiradas, disponibles o en la bolsa de garantía).');
});
test('composición: pendiente negativo = anomalía, sin recortar', () => {
  const c = T.composicion({ prev: 1000, ret: 600, disp: 500, bolsa: 100, n: 20 });
  assert.equal(c.pendiente, -200);
  assert.equal(c.segmentos[3].v, -200);
  assert.equal(c.anomalia, 'Retiradas, disponibles y bolsa suman 1.200 t, 200 t más que la prevista (1.000 t).');
  assert.equal(T.titularEstado({ prev: 1000, ret: 600, disp: 500, bolsa: 100, n: 20 }), 'Las unidades emitidas superan la absorción prevista: revisa la anomalía.');
  assert.equal(T.subEstado({ prev: 1000, ret: 600, disp: 500, bolsa: 100, n: 20 }), '');
});
test('estado: porcentajes calculados, con un decimal solo si hace falta', () => {
  const t = { prev: 1000, ret: 50, disp: 100, bolsa: 46, n: 20 };
  assert.equal(T.titularEstado(t), 'El MITECO habilita por adelantado el 19,6\u00a0% de lo previsto; el 80,4\u00a0% restante espera una metodología ex post que aún no se ha publicado.');
  assert.equal(T.subEstado(t), 'De ese 19,6\u00a0%, ≈\u00a077\u00a0% disponible o retirada y ≈\u00a023\u00a0% a la bolsa de garantía.');
  assert.equal(T.titularEstado({ prev: 100, ret: 0, disp: 100, bolsa: 0, n: 20 }), 'El MITECO ya ha habilitado el 100\u00a0% de lo previsto.');
  assert.equal(T.subEstado({ prev: 100, ret: 0, disp: 0, bolsa: 0, n: 20 }), '');
});
test('estado: 0 proyectos y muestra pequeña', () => {
  assert.equal(T.titularEstado({ prev: 0, ret: 0, disp: 0, bolsa: 0, n: 0 }), 'Ningún proyecto cumple los filtros.');
  assert.equal(T.titularEstado({ prev: 100, ret: 1, disp: 10, bolsa: 2, n: 4 }), 'Muestra pequeña: 4 proyectos.');
  assert.equal(T.subEstado({ prev: 100, ret: 1, disp: 10, bolsa: 2, n: 4 }), '');
  assert.equal(T.subEstado({ prev: 0, ret: 0, disp: 0, bolsa: 0, n: 0 }), '');
});
test('titular(serie, opciones): punto de entrada único', () => {
  assert.equal(T.titular(serie(REAL), { ...OP, n: 1377 }), T.titularAnual(serie(REAL), { ...OP, n: 1377 }));
  assert.equal(T.titular([P('A', 1, 10)], { tipo: 'mapa', metrica: 'n' }), 'A reúne el 100 % de los proyectos del total.');
});

// ------------------------------------------------------------ tanda 7: concentración y avisos
const plain = (x) => JSON.parse(JSON.stringify(x));  // objetos creados en el contexto vm
const V = (...vs) => vs.map((v, i) => ({ id: 'p' + i, v }));
test('concentración: proyectos que llegan a la mitad, orden y ceros', () => {
  const c = T.concentracion(V(10, 40, 0, 30, 20, 0));
  assert.deepEqual(c.orden.map((x) => x.v), [40, 30, 20, 10, 0, 0]);
  assert.equal(c.total, 100); assert.equal(c.k, 2); assert.equal(c.nPos, 4); assert.equal(c.nZero, 2);
  assert.equal(c.parte, 0.7);
  assert.deepEqual(plain(c.cum), [40, 70, 90, 100, 100, 100]);
  // justo en el 50 %: basta con llegar
  assert.equal(T.concentracion(V(50, 25, 25)).k, 1);
  // empate en el corte: el número no depende de cuál de los empatados se elija; a igual valor, orden de entrada
  const e = T.concentracion(V(30, 30, 30, 10));
  assert.equal(e.k, 2); assert.deepEqual(e.orden.map((x) => x.id), ['p0', 'p1', 'p2', 'p3']);
  // coma flotante: 0,1 + 0,2 + … no deja el corte un proyecto más allá
  assert.equal(T.concentracion(V(0.1, 0.1, 0.1, 0.1)).k, 2);
});
test('concentración: vacía, todo ceros y un solo proyecto', () => {
  const z = T.concentracion([]);
  assert.equal(z.n, 0); assert.equal(z.k, 0); assert.equal(z.total, 0);
  assert.equal(T.titularConcentracion(z, { metrica: 'prev' }), 'Ningún proyecto cumple los filtros.');
  const c0 = T.concentracion(V(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
  assert.equal(c0.k, 0); assert.equal(c0.nZero, 11);
  assert.equal(T.titularConcentracion(c0, { metrica: 'ret' }), 'Ningún proyecto filtrado tiene toneladas retiradas.');
  assert.equal(T.titularConcentracion(T.concentracion(V(5, 4, 3)), { metrica: 'prev' }), 'Muestra pequeña: 3 proyectos.');
  const uno = T.concentracion(V(900, 1, 1, 1, 1, 1, 1, 1, 1, 1));
  assert.equal(T.titularConcentracion(uno, { metrica: 'disp', filtrado: true }), '1 proyecto (10,0 % de los filtrados) concentra la mitad de las toneladas disponibles.');
});
test('concentración: titular con las cifras reales sin filtros', () => {
  const c = { n: 1377, k: 151, total: 11315923 };
  assert.equal(T.titularConcentracion(c, { metrica: 'prev' }), '151 proyectos (11,0 % del total) concentran la mitad de la absorción prevista.');
  assert.equal(T.titularConcentracion({ n: 1377, k: 40, total: 448440 }, { metrica: 'ret' }), '40 proyectos (2,9 % del total) concentran la mitad de las toneladas retiradas.');
  assert.equal(T.titular(V(10, 40, 0, 30, 20, 0, 5, 5, 5, 5), { tipo: 'concentracion', metrica: 'prev' }), '2 proyectos (20,0 % del total) concentran la mitad de la absorción prevista.');
});
test('avisos: posición aproximada, con y sin filtros, singular y cero', () => {
  assert.equal(T.avisoUbicacion({ n: 1377, sinUbicar: 8, multi: 23 }).texto,
    'Cada proyecto se sitúa en el centro de su municipio (o en el punto medio de sus municipios, si nombra varios). El MITECO no publica las parcelas. ' +
    'De los 1.377 proyectos, 8 quedan sin ubicar a municipio (no salen en el mapa municipal) y 23 se reparten entre varios municipios.');
  assert.match(T.avisoUbicacion({ n: 222, sinUbicar: 1, multi: 0, filtrado: true }).texto,
    /De los 222 proyectos filtrados, 1 queda sin ubicar a municipio \(no salen en el mapa municipal\) y ninguno se reparte entre varios municipios\.$/);
  assert.match(T.avisoUbicacion({ n: 5, sinUbicar: 0, multi: 1, filtrado: true }).texto, /ninguno queda sin ubicar a municipio y 1 se reparte/);
  assert.ok(!/De los/.test(T.avisoUbicacion({ n: 0, sinUbicar: 0, multi: 0, filtrado: true }).texto));
});
test('avisos: par de años consecutivos', () => {
  assert.deepEqual(plain(T.parConsecutivo({ 2017: 1, 2020: 10, 2021: 28, 2022: 114, 2023: 12 })), { desde: 2021, hasta: 2022, n: 142, total: 165 });
  assert.deepEqual(plain(T.parConsecutivo({ 2022: 7 })), { desde: 2022, hasta: 2022, n: 7, total: 7 });
  assert.deepEqual(plain(T.parConsecutivo({ 2019: 5, 2022: 6 })), { desde: 2022, hasta: 2022, n: 6, total: 11 });
  assert.equal(T.parConsecutivo({}), null);
});
test('avisos: cesión sin dato', () => {
  const por = { 2017: 1, 2020: 10, 2021: 28, 2022: 114, 2023: 12, 2024: 6, 2025: 1, 2026: 3 };
  assert.equal(T.avisoCesion({ n: 1377, sinDato: 175, conSaldo: 139, tSaldo: 185023, porAnio: por }).texto,
    '175 proyectos no indican si ceden toneladas a terceros; 139 de ellos tienen saldo (185.023 t), por confirmar con el promotor. 142 de los 175 (81 %) se inscribieron en 2021–2022.');
  assert.equal(T.avisoCesion({ n: 222, sinDato: 30, conSaldo: 20, tSaldo: 1000, porAnio: { 2021: 9, 2022: 18, 2024: 3 }, filtrado: true }).texto,
    'De los 222 proyectos filtrados, 30 no indican si ceden toneladas a terceros; 20 de ellos tienen saldo (1.000 t), por confirmar con el promotor. 27 de los 30 (90 %) se inscribieron en 2021–2022.');
  // muestra pequeña: no se dice dónde se concentran; uno solo, en singular
  assert.equal(T.avisoCesion({ n: 50, sinDato: 1, conSaldo: 1, tSaldo: 12, porAnio: { 2022: 1 }, filtrado: true }).texto,
    'De los 50 proyectos filtrados, 1 no indica si cede toneladas a terceros; tiene saldo (12 t), por confirmar con el promotor.');
  // repartidos: si el par no reúne la mitad, no se afirma concentración
  assert.ok(!/se inscribieron/.test(T.avisoCesion({ n: 99, sinDato: 12, conSaldo: 0, tSaldo: 0, porAnio: { 2016: 3, 2018: 3, 2020: 3, 2022: 3 } }).texto));
  assert.match(T.avisoCesion({ n: 99, sinDato: 12, conSaldo: 12, tSaldo: 5, porAnio: { 2022: 12 } }).texto, /todos tienen saldo \(5 t\).* Todos se inscribieron en 2022\.$/);
  assert.equal(T.avisoCesion({ n: 99, sinDato: 0, conSaldo: 0, tSaldo: 0, porAnio: {} }), null);
});
test('avisos: ex ante con el periodo de permanencia', () => {
  assert.equal(T.avisoExAnte({ pmin: 30, pmax: 50 }).texto,
    'La absorción prevista es una estimación hecha al inscribir cada proyecto para todo su periodo de permanencia (30–50 años), no toneladas medidas. Las disponibles y las retiradas salen de esa estimación: no son toneladas ya absorbidas y verificadas.');
  assert.match(T.avisoExAnte({ pmin: 30, pmax: 30, filtrado: true }).texto, /\(30 años en los proyectos filtrados\)/);
  assert.match(T.avisoExAnte({ pmin: undefined }).texto, /permanencia, no toneladas/);
});
