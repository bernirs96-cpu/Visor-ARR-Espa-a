(function () {
  // Si el arranque falla (payload ilegible, navegador sin algo que se usa…), se avisa en la página
  // en vez de dejarla vacía (H12). Los errores posteriores, en eventos, no pasan por aquí.
  try { main(); } catch (e) { startError(e); }
  function startError(e) {
    if (window.console) console.error('El visor no ha podido arrancar:', e);
    var box = document.createElement('div');
    box.className = 'start-error';
    box.setAttribute('role', 'alert');
    var p = document.createElement('p');
    p.textContent = 'No se ha podido cargar el visor en este navegador. Prueba a recargar la página o a abrirla en otro navegador. Los datos son los del ';
    var a = document.createElement('a');
    a.href = 'https://www.miteco.gob.es/es/cambio-climatico/temas/mitigacion-politicas-y-medidas/registro-huella.html';
    a.rel = 'noopener'; a.target = '_blank';
    a.textContent = 'Registro de huella de carbono del MITECO';
    p.appendChild(a); p.appendChild(document.createTextNode('.'));
    box.appendChild(p);
    var main = document.getElementById('contenido') || document.body;
    main.insertBefore(box, main.firstChild);
  }
  function main() {
  'use strict';

  // JSON.parse es más rápido que un literal JS del mismo tamaño. Después se quita el
  // <script> para no tener el texto del payload (~0,5 MB) dos veces en memoria.
  var payloadEl = document.getElementById('payload');
  var P = JSON.parse(payloadEl.textContent);
  payloadEl.remove();
  var D = P.data, G = P.geo;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var PAGE = 100;
  var DEBOUNCE_MS = 120;

  // Sustituye el HTML de un nodo solo si ha cambiado: evita relayout y que aria-live
  // vuelva a anunciar lo mismo.
  function setHTML(node, html) {
    if (node._html !== html) { node.innerHTML = html; node._html = html; }
  }
  // Clave propia de un objeto usado como tabla. Con `M[v]` a secas, un valor del enlace o de
  // localStorage como «__proto__», «constructor» o «toString» encuentra las propiedades heredadas
  // de Object.prototype y pasa por válido (hallazgo H1 de informe_revision_backend.md).
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function debounce(fn, ms) {
    var t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  // ---------------------------------------------------------------- formato
  var nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
  var nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' });
  var nfp = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // Navegadores sin useGrouping:'always' no agrupan los números de 4 cifras en es-ES.
  var groupingOk = nf0.format(1234) === '1.234';
  function group(s) {
    if (groupingOk) return s;
    return s.replace(/^(-?\d+)/, function (m) { return m.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); });
  }
  function fmt(v) { return group(nf0.format(Math.round(v))); }
  function fmt1(v) { return group(nf1.format(v)); }
  function fmtLeg(v) { return v < 10 && !Number.isInteger(v) ? fmt1(v) : fmt(v); }
  // Lee números como los escribe alguien en España: «1.000» = mil, «12,5» = 12,5.
  // Un punto seguido de algo que no son grupos de 3 cifras se toma como decimal («1.5»).
  function parseNumES(s) {
    s = String(s).replace(/\s/g, '');
    if (!s) return 0;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d+(,\d+)?$/.test(s)) s = s.replace(',', '.');
    else if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    return Number(s);
  }
  var nfc = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
  function fmtCompact(v) { return v < 1000 ? fmtLeg(v) : (v >= 10000 ? nfc0 : nfc).format(v); }
  var nfc0 = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 0 });
  function pct(a, b) { return b > 0 ? nfp.format(100 * a / b) + ' %' : '–'; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fold(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  var collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  function fechaES(iso) { var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }

  // ---------------------------------------------------------------- datos
  var F = {};
  D.fields.forEach(function (k, i) { F[k] = i; });
  var PROV = {};
  D.provincias.forEach(function (p) { PROV[p.code] = p; });
  // Municipios con proyectos: código INE -> [nombre oficial, x, y]. (x, y) es el centro del
  // municipio en el sistema del mapa, con Canarias desplazada como su recuadro (prep.py).
  var MUNI = D.municipios;
  function joinY(list) {
    return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' y ' + list[list.length - 1];
  }

  // Búsqueda por siglas: «CMVMC» encuentra «Comunidade de Montes Veciñais en Man Común de …» y al
  // revés. Solo añade texto de búsqueda al proyecto: cada comunidad sigue siendo su propio promotor.
  var ACR_SHORT = /(^|[^a-z])c\.? ?m\.? ?v\.? ?m\.? ?c\.?($|[^a-z])/;
  var ACR_LONG = /\bcomunidade? d[eo]s? montes? vecin[a-z]* (en )?mano? comun\b/;
  var ACR_LONG_TXT = ' comunidad de montes vecinales en mano comun comunidade de montes vecinais en man comun';
  var aliasCache = {};
  function promAlias(i) {
    if (aliasCache[i] === undefined) {
      var f = fold(D.promotores[i]);
      aliasCache[i] = ACR_SHORT.test(f) || ACR_LONG.test(f) ? ACR_LONG_TXT + ' cmvmc' : '';  // las dos formas, en castellano y en gallego
    }
    return aliasCache[i];
  }
  // Lo tecleado, en trozos sin tildes; «C.M.V.M.C.» se lee como «cmvmc».
  function qTokensOf(q) {
    return fold(q).split(/\s+/).filter(Boolean).map(function (t) { return /^([a-z]\.){2,}[a-z]?$/.test(t) ? t.replace(/\./g, '') : t; });
  }
  // Tipo de promotor (prep.py, reglas de data/tipos_promotor.csv): un código por promotor.
  var TIPOS = D.tipos || [['otros', 'Otros']];
  function tipoOf(i) { return D.promotor_tipo ? TIPOS[D.promotor_tipo[i]][0] : 'otros'; }

  var rows = D.rows.map(function (r, i) {
    var url = r[F.url];
    if (url && !/^https?:\/\//i.test(url)) url = D.meta.url_prefix + url;  // prep.py acepta «HTTP://» (sin distinguir mayúsculas)
    var o = {
      i: i,
      nombre: r[F.nombre], loc: r[F.localizacion], prov: r[F.prov],
      ha: r[F.ha], prev: r[F.prevista], ret: r[F.retirada], disp: r[F.disponible],
      ces: r[F.cesion], periodo: r[F.periodo], promIdx: r[F.promotor],
      prom: D.promotores[r[F.promotor]], fecha: r[F.fecha], desc: r[F.descripcion],
      bolsa: r[F.bolsa], pa: r[F.codigo_pa], url: url, obs: r[F.observaciones],
      ine: r[F.ine] || '',                           // municipio(s) INE separados por «;»; vacío = sin ubicar
      ini: r[F.cod_ini] || ''                        // «Cód. t disponibles al inicio» sin el codigoPA delante
    };
    // El código se recompone tal cual está en el Excel; su tamaño (última − primera + 1) son las
    // toneladas de la serie inicial. Si no tiene esa forma, se muestra sin interpretarlo.
    o.iniCode = o.ini && o.ini.indexOf('/') < 0 ? o.pa + '/' + o.ini : o.ini;
    var mIni = /^(\d+)-(\d+)$/.exec(o.ini);
    o.tIni = mIni ? +mIni[2] - +mIni[1] + 1 : null;
    o.year = o.fecha ? +o.fecha.slice(0, 4) : null;
    o.ccaa = PROV[o.prov].ccaa;
    o.ofert = o.ces === 'S' && o.disp > 0;          // cedible con saldo
    o.conf = o.ces === '' && o.disp > 0;            // por confirmar con el promotor
    o.ines = o.ine ? o.ine.split(';') : [];
    o.muniName = o.ines.map(function (c) { return MUNI[c][0]; }).join(', ');
    o.hay = fold([o.nombre, o.prom, o.loc, o.pa, o.muniName].join(' ')) + promAlias(o.promIdx);
    o.tipo = tipoOf(o.promIdx);
    return o;
  });
  D.rows = null; // ya convertido en `rows`

  var provWithData = {};
  rows.forEach(function (r) { provWithData[r.prov] = (provWithData[r.prov] || 0) + 1; });

  var METRICS = [
    { k: 'n', label: 'Proyectos', unit: '', short: 'proyectos', get: function () { return 1; } },
    { k: 'ha', label: 'Superficie', unit: 'ha', short: 'ha', get: function (r) { return r.ha; } },
    { k: 'prev', label: 'Prevista', unit: 't CO₂', short: 't', get: function (r) { return r.prev; } },
    { k: 'ret', label: 'Retirada', unit: 't CO₂', short: 't', get: function (r) { return r.ret; } },
    { k: 'disp', label: 'Disponible', unit: 't CO₂', short: 't', get: function (r) { return r.disp; } },
    { k: 'ofert', label: 'Cedible', unit: 't CO₂', short: 't', get: function (r) { return r.ofert ? r.disp : 0; } }
  ];
  var MET = {};
  METRICS.forEach(function (m) { MET[m.k] = m; });

  var years = rows.map(function (r) { return r.year; }).filter(Boolean);
  var YMIN = Math.min.apply(null, years), YMAX = Math.max.apply(null, years);

  // ---------------------------------------------------------------- estado
  // muni: un código INE (proyectos de ese municipio, también los compartidos con otros) o
  // una lista «a;b;c» (el círculo de esos varios municipios). view: 'prov' o 'muni'.
  var S = {
    q: '', ccaa: '', prov: '', muni: '', ces: '', y0: YMIN, y1: YMAX, dmin: 0, hamin: 0,
    metric: 'n', sortK: 'disp', sortDir: -1, page: 0, hover: null, hoverM: null, view: 'prov',
    prom: -1,  // promotor elegido desde la ficha (índice en D.promotores)
    list: '',  // '' | 'mine' (Mi lista) | 'shared' (lista llegada en el enlace, ids=…)
    pag: 'resumen',  // página: 'resumen', 'proyectos', 'promotores' o 'metodo'
    tabla: 'proj', psK: 'n', psDir: -1,  // tabla por proyectos o por promotores (sale de la página) y orden de la de promotores
    tipo: '',  // tipo de promotor: '' o un código de D.tipos
    agrupar: false, grupo: -1,  // agrupar sociedades (grupos.js) y filtro exacto por grupo
    gm: 'n',   // magnitud del gráfico por año: 'n', 'prev' o 'disp'
    cm: 'prev', ct: 'todos'  // concentración: magnitud ('prev', 'disp', 'ret') y tramo ('10', '50', 'todos')
  };

  function inMuni(r, key) {
    return key.indexOf(';') >= 0 ? r.ine === key : r.ines.indexOf(key) >= 0;
  }

  // skip: filtro que no se aplica ('prov' para el mapa de provincias y su ranking, 'muni'
  // para los círculos), para que lo elegido pueda compararse con el resto.
  function pass(r, skip) {
    if (S.ccaa && r.ccaa !== S.ccaa) return false;
    if (skip !== 'prov' && S.prov && r.prov !== S.prov) return false;
    if (skip !== 'muni' && S.muni && !inMuni(r, S.muni)) return false;
    if (S.ces) {
      if (S.ces === 'ofertable') { if (!r.ofert) return false; }
      else if (S.ces === 'confirmar') { if (!r.conf) return false; }
      else if (S.ces === '-') { if (r.ces !== '') return false; }
      else if (r.ces !== S.ces) return false;
    }
    // Sin fecha de inscripción no se puede afirmar que esté en un rango acotado.
    // skip 'years': el gráfico por año compara cada año con el resto.
    if (skip !== 'years' && (r.year === null ? (S.y0 !== YMIN || S.y1 !== YMAX) : (r.year < S.y0 || r.year > S.y1))) return false;
    if (S.dmin > 0 && r.disp < S.dmin) return false;
    if (S.hamin > 0 && r.ha < S.hamin) return false;
    if (S.prom >= 0 && r.promIdx !== S.prom) return false;
    if (S.grupo >= 0 && GRP.of[r.promIdx] !== S.grupo) return false;
    if (S.tipo && r.tipo !== S.tipo) return false;
    if (S.list && !(S.list === 'mine' ? FAV : SHARED).has(r.pa)) return false;
    if (S.qTokens && S.qTokens.length) {
      for (var t = 0; t < S.qTokens.length; t++) if (r.hay.indexOf(S.qTokens[t]) < 0) return false;
    }
    return true;
  }

  // Suma por provincia (field 'prov') o por círculo municipal (field 'ine'; los sin ubicar no tienen).
  function aggregate(list, field) {
    var by = {};
    list.forEach(function (r) {
      var key = r[field || 'prov'];
      if (!key) return;
      var a = by[key] || (by[key] = { n: 0, ha: 0, prev: 0, ret: 0, disp: 0, ofert: 0 });
      a.n++; a.ha += r.ha; a.prev += r.prev; a.ret += r.ret; a.disp += r.disp;
      if (r.ofert) a.ofert += r.disp;
    });
    return by;
  }

  // ---------------------------------------------------------------- clases
  function niceRound(v) {
    if (v < 10) return Math.max(1, Math.round(v));
    var m = Math.pow(10, Math.floor(Math.log10(v)) - 1);
    return Math.round(v / m) * m;
  }
  function quantile(sorted, p) {
    var h = (sorted.length - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
  }
  function computeBreaks(values) {
    var v = values.filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
    if (!v.length) return { breaks: [], min: 0, max: 0, empty: true };
    var min = v[0], max = v[v.length - 1];
    var seen = {}, breaks = [];
    [0.2, 0.4, 0.6, 0.8].forEach(function (p) {
      var b = niceRound(quantile(v, p));
      if (b > min && b <= max && !seen[b]) { seen[b] = 1; breaks.push(b); }
    });
    breaks.sort(function (a, b) { return a - b; });
    return { breaks: breaks, min: min, max: max, empty: false };
  }
  function stepsFor(k) {
    if (k === 1) return [2];
    var out = [];
    for (var i = 0; i < k; i++) out.push(Math.round(i * 4 / (k - 1)));
    return out;
  }
  function classOf(v, br) {
    if (!(v > 0)) return -1;
    var c = 0;
    for (var i = 0; i < br.breaks.length; i++) if (v >= br.breaks[i]) c++;
    return c;
  }

  // ---------------------------------------------------------------- DOM
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    filters: document.querySelector('.filters'), fToggle: $('f-toggle'), fToggleN: $('f-toggle-n'), tipo: $('f-tipo'), thaNote: $('tha-note'),
    kpis: $('kpis'), q: $('f-q'), ccaa: $('f-ccaa'), prov: $('f-prov'), ces: $('f-ces'),
    y0: $('f-y0'), y1: $('f-y1'), disp: $('f-disp'), ha: $('f-ha'), clear: $('f-clear'),
    status: $('f-status'), metric: $('metric'), map: $('map'), legend: $('legend'),
    detail: $('detail'), rank: $('rank'), thead: $('thead'), tbody: $('tbody'),
    tcount: $('t-count'), pager: $('pager'), notes: $('notes'), hRank: $('h-rank'),
    lede: $('lede'), moreBtn: $('f-more-btn'), more: $('f-more'), moreN: $('f-more-n'),
    tableWrap: $('table-wrap'), tableScroll: document.querySelector('#table-wrap .table-scroll'),
    view: $('view'), hMap: $('h-map'), lMetric: $('l-metric'), zoom: $('zoom'), mapNote: $('map-note'),
    muni: $('f-muni'), muniList: $('f-muni-list'),
    mine: $('f-mine'), mineN: $('f-mine-n'), copy: $('f-copy'), copyMsg: $('copy-msg'),
    copyManual: $('copy-manual'), copyUrl: $('copy-url'), notice: $('notice'), csv: $('t-csv'),
    cards: $('cards'), sheet: $('sheet'), sheetBg: $('sheet-backdrop'), hTable: $('h-table'),
    pages: $('pages'), conc: $('conc'), ptableWrap: $('ptable-wrap'), pthead: $('pthead'), ptbody: $('ptbody'),
    ptfoot: $('ptfoot'), pcards: $('pcards'), ychart: $('ychart'), ylegend: $('ylegend'), ynote: $('ynote'),
    ytable: $('ytable'), ymetric: $('ymetric'),
    gbar: $('gbar'), gswitch: $('g-switch'), gnote: $('gnote'),
    kMap: $('k-map'), tMap: $('t-map'), kRank: $('k-rank'), tRank: $('t-rank'), tYears: $('t-years'),
    tAbsor: $('t-absor'), abChart: $('ab-chart'), abTip: $('ab-tip'), abWarn: $('ab-warn'),
    abLegend: $('ab-legend'), abLine: $('ab-line'), abNote: $('ab-note'), abSub: $('ab-sub'), abSrc: $('ab-src'),
    cmetric: $('cmetric'), ctramo: $('ctramo'), tConc: $('t-conc'), cchart: $('cchart'), cTip: $('c-tip'),
    cCapTop: $('c-cap-top'), cCapBot: $('c-cap-bot'), cLegend: $('c-legend'), cdetails: $('cdetails'), ctable: $('ctable'),
    avCes: $('av-ces'), avExante: $('av-exante'), avRestore: null
  };

  function opt(value, label) {
    var o = document.createElement('option');
    o.value = value; o.textContent = label;
    return o;
  }

  var ccaaList = Object.keys(rows.reduce(function (a, r) { a[r.ccaa] = 1; return a; }, {})).sort(collator.compare);
  ccaaList.forEach(function (c) { el.ccaa.appendChild(opt(c, c)); });

  function fillProvSelect() {
    var keep = S.prov;
    while (el.prov.options.length > 1) el.prov.remove(1);
    D.provincias
      .filter(function (p) { return provWithData[p.code] && (!S.ccaa || p.ccaa === S.ccaa); })
      .sort(function (a, b) { return collator.compare(a.name, b.name); })
      .forEach(function (p) { el.prov.appendChild(opt(p.code, p.name)); });
    el.prov.value = keep;
  }
  fillProvSelect();

  // Tipo de promotor: cada opción dice cuántos promotores tiene; un tipo sin ninguno queda desactivado.
  var TIPO_LABEL = {}, TIPO_N = {};
  TIPOS.forEach(function (t) { TIPO_LABEL[t[0]] = t[1]; TIPO_N[t[0]] = 0; });
  D.promotores.forEach(function (n, i) { TIPO_N[tipoOf(i)]++; });
  TIPOS.forEach(function (t) {
    var o = opt(t[0], t[1] + ' (' + fmt(TIPO_N[t[0]]) + ')');
    if (!TIPO_N[t[0]]) o.disabled = true;
    el.tipo.appendChild(o);
  });

  for (var y = YMIN; y <= YMAX; y++) {
    el.y0.appendChild(opt(y, y));
    el.y1.appendChild(opt(y, y));
  }
  el.y0.value = YMIN; el.y1.value = YMAX;

  METRICS.forEach(function (m) {
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.k = m.k; b.textContent = m.label;
    b.addEventListener('click', function () { S.metric = m.k; renderGeo(); });
    el.metric.appendChild(b);
  });
  el.metric.addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
    e.preventDefault();
    var i = METRICS.findIndex(function (m) { return m.k === S.metric; });
    i = (i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + METRICS.length) % METRICS.length;
    S.metric = METRICS[i].k; renderGeo();
    el.metric.children[i].focus();
  });

  // ---------------------------------------------------------------- mapa
  var vb = G.viewBox;
  el.map.setAttribute('viewBox', vb.join(' '));
  var cb = G.canaryBox;
  var box = document.createElementNS(SVGNS, 'rect');
  box.setAttribute('class', 'canary-box');
  box.setAttribute('x', cb[0]); box.setAttribute('y', cb[1]);
  box.setAttribute('width', cb[2]); box.setAttribute('height', cb[3]); box.setAttribute('rx', 4);
  el.map.appendChild(box);
  var cl = document.createElementNS(SVGNS, 'text');
  cl.setAttribute('class', 'canary-label');
  cl.setAttribute('x', cb[0] + cb[2]); cl.setAttribute('y', cb[1] + cb[3] + 4);
  cl.setAttribute('text-anchor', 'end'); cl.setAttribute('dominant-baseline', 'hanging');
  cl.textContent = 'Canarias (desplazada)';
  el.map.appendChild(cl);
  // Zoom de la vista municipal: se ve el rectángulo (x, y, ancho/k, alto/k) del mapa. Z es
  // el destino; C, lo que muestra el viewBox (durante un gesto van por separado, ver preview).
  var Z = { k: 1, x: 0, y: 0 }, C = { k: 1, x: 0, y: 0 };
  // Caja del SVG sin transformar (durante un gesto el SVG lleva un transform).
  var mapBox = el.map.parentNode;
  // Píxeles de pantalla por unidad del viewBox con el mapa entero. Con max-height el SVG
  // puede quedar limitado por el alto: la escala real es la menor. Se mide al cambiar de tamaño.
  var baseScale = 0;
  function measureMap() {
    var r = mapBox.getBoundingClientRect();
    baseScale = Math.min(r.width / vb[2], r.height / vb[3]);
    sizeLabel();
    if (S.view === 'muni') renderMuni();
  }
  // La etiqueta vive en unidades del viewBox: se reescala para que mida ~12 px en pantalla.
  function sizeLabel() {
    var scale = baseScale * C.k;
    if (scale > 0) cl.style.fontSize = (12 / scale).toFixed(1) + 'px';
  }
  if (window.ResizeObserver) new ResizeObserver(measureMap).observe(el.map);

  el.legend.title = 'Tramos por cuantiles de las provincias con datos; cada tramo incluye su límite inferior.';
  var paths = {};
  G.provinces.forEach(function (g) {
    var p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', g.d);
    p.setAttribute('class', 'prov');
    p.setAttribute('role', 'button');
    p.setAttribute('tabindex', '0');
    if (!provWithData[g.code]) p.setAttribute('aria-disabled', 'true');
    p.dataset.code = g.code;
    p.addEventListener('pointerenter', function () { setHover(g.code, false); });
    p.addEventListener('pointerleave', function () { if (S.hover === g.code) setHover(null); });
    p.addEventListener('focus', function () { setHover(g.code, p.matches(':focus-visible')); });
    p.addEventListener('blur', function () { if (S.hover === g.code) setHover(null); });
    p.addEventListener('click', function () { toggleProv(g.code); });
    p.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); toggleProv(g.code); }
    });
    el.map.appendChild(p);
    paths[g.code] = p;
  });
  // Contornos de selección y hover encima de todo, para que los vecinos no los tapen.
  // Copiar el trazado al contorno cuesta poco. Se probó a dibujar con <use> para no
  // copiarlo, y el hover salía un 22-53 % más caro: Chrome reconstruye el clon del <use>
  // y vuelve a analizar el trazado en cada cambio de href.
  function overlay(cls) {
    var o = document.createElementNS(SVGNS, 'path');
    o.setAttribute('class', cls);
    o.setAttribute('fill', 'none');
    o.setAttribute('pointer-events', 'none');
    o.setAttribute('aria-hidden', 'true');
    o.style.vectorEffect = 'non-scaling-stroke';
    o.style.strokeLinejoin = 'round';
    el.map.appendChild(o);
    return o;
  }
  // Muestra el contorno sobre una provincia, o lo quita si no hay ninguna.
  function pointOverlay(o, code) {
    if (code) o.setAttribute('d', paths[code].getAttribute('d'));
    else o.removeAttribute('d');
  }
  var ovSel = overlay('ov-sel'), ovHover = overlay('ov-hover');
  ovSel.style.stroke = 'var(--map-sel)'; ovSel.style.strokeWidth = '2.2';
  ovHover.style.stroke = 'var(--ink-2)'; ovHover.style.strokeWidth = '1.6';

  function setHover(code, keyboard) {
    S.hover = code;
    if (code) {
      pointOverlay(ovHover, code);
      ovHover.style.stroke = keyboard ? 'var(--focus)' : 'var(--ink-2)';
      ovHover.style.strokeWidth = keyboard ? '3' : '1.6';
    } else {
      pointOverlay(ovHover, null);
    }
    renderDetail();
  }

  function toggleProv(code) {
    if (S.prov === code) { S.prov = ''; }
    else {
      if (!provWithData[code]) { S.hover = code; renderDetail(); return; }
      S.prov = code;
      if (S.ccaa && PROV[code].ccaa !== S.ccaa) { S.ccaa = ''; el.ccaa.value = ''; fillProvSelect(); }
    }
    el.prov.value = S.prov;
    S.page = 0;
    render();
  }

  // ---------------------------------------------------------------- vista municipal (aproximada)
  // Un círculo por municipio y otro por cada combinación de varios municipios, en su punto
  // medio y con borde discontinuo: las toneladas de un proyecto no se reparten. El área es
  // proporcional al valor. Es el centro del municipio, nunca la parcela.
  var GROUPS = {}, groupList = [];
  rows.forEach(function (r) {
    if (!r.ine || GROUPS[r.ine]) return;
    var x = 0, y = 0;
    r.ines.forEach(function (c) { x += MUNI[c][1]; y += MUNI[c][2]; });
    var g = { key: r.ine, multi: r.ines.length > 1, prov: r.ine.slice(0, 2),
      x: x / r.ines.length, y: y / r.ines.length, v: 0, rpx: 0, on: false, el: null };
    GROUPS[r.ine] = g;
    groupList.push(g);
  });
  var multiRows = rows.filter(function (r) { return r.ines.length > 1; });
  var unplaced = rows.filter(function (r) { return !r.ine; });

  function muniNames(key) { return key.split(';').map(function (c) { return MUNI[c][0]; }); }
  // Texto del filtro, de su chip y de la lista de búsqueda: «Forcarei (Pontevedra)».
  function muniLabel(key) {
    var prov = ' (' + PROV[key.slice(0, 2)].name + ')';
    return key.indexOf(';') >= 0 ? 'Varios: ' + joinY(muniNames(key)) + prov : MUNI[key][0] + prov;
  }

  var ZMAX = 24, ZSTEP = 1.6, RMIN = 2, WHEEL_IDLE_MS = 160;
  var sizedK = 1;
  // Al acercarse, los círculos crecen menos que el mapa (k^0,4): se separan sin taparlo todo.
  function growth(k) { return Math.pow(k, 0.4); }
  // Radio máximo en pantalla, según el ancho del mapa (9-24 px).
  function rMaxPx() { return Math.max(9, Math.min(24, vb[2] * baseScale * 0.03)); }
  function radiusPx(v, max) { return max > 0 ? Math.max(RMIN, rMaxPx() * Math.sqrt(v / max)) : 0; }

  // Botones y teclado fijan el zoom en el acto ('now'). Rueda, arrastre y pellizco son gestos
  // ('gesture'): mientras duran, el SVG no se vuelve a pintar sino que se mueve y escala como
  // una capa de la GPU, y el viewBox se fija al terminar. Repintar las provincias en cada
  // fotograma costaba 30-50 ms a 1360 px; así el arrastre va a la frecuencia de la pantalla.
  function setZoom(k, x, y, mode) {
    k = Math.min(ZMAX, Math.max(1, k));
    Z.k = k;
    Z.x = Math.min(Math.max(x, 0), vb[2] - vb[2] / k);
    Z.y = Math.min(Math.max(y, 0), vb[3] - vb[3] / k);
    if (mode === 'gesture') preview(); else commit();
  }
  // Acerca o aleja dejando quieto en pantalla el punto p del mapa.
  function zoomAt(k, p, mode) {
    k = Math.min(ZMAX, Math.max(1, k));
    setZoom(k, p.x - (p.x - Z.x) * Z.k / k, p.y - (p.y - Z.y) * Z.k / k, mode);
  }
  var gesture = false, wheelTimer = 0;
  function preview() {
    if (!gesture) {
      gesture = true;
      // El origen de la escala es la esquina del mapa dentro del SVG (centrado si sobra ancho).
      var r = mapBox.getBoundingClientRect();
      el.map.style.transformOrigin = ((r.width - vb[2] * baseScale) / 2).toFixed(1) + 'px ' + ((r.height - vb[3] * baseScale) / 2).toFixed(1) + 'px';
      el.map.classList.add('gesture');
      mapBox.classList.add('clip');
    }
    var s = baseScale * Z.k;
    el.map.style.transform = 'translate(' + (s * (C.x - Z.x)).toFixed(1) + 'px,' + (s * (C.y - Z.y)).toFixed(1) + 'px) scale(' + (Z.k / C.k).toFixed(5) + ')';
  }
  var zoomBtns = {};
  Array.prototype.forEach.call(el.zoom.querySelectorAll('button[data-z]'), function (b) { zoomBtns[b.dataset.z] = b; });
  function commit() {
    clearTimeout(wheelTimer);
    if (gesture) { gesture = false; el.map.style.transform = ''; el.map.classList.remove('gesture'); }
    C.k = Z.k; C.x = Z.x; C.y = Z.y;
    el.map.setAttribute('viewBox', [C.x, C.y, vb[2] / C.k, vb[3] / C.k].map(function (v) { return +v.toFixed(2); }).join(' '));
    el.map.classList.toggle('zoomed', C.k > 1);
    // Con zoom, lo que queda fuera de la vista no puede asomar sobre el resto de la página.
    mapBox.classList.toggle('clip', C.k > 1);
    sizeLabel();
    if (sizedK !== C.k) { sizedK = C.k; sizeCircles(); renderSizeLegend(); }
    // aria-disabled y no disabled: un botón deshabilitado perdería el foco del teclado.
    zoomBtns['in'].setAttribute('aria-disabled', String(C.k >= ZMAX));
    zoomBtns.out.setAttribute('aria-disabled', String(C.k <= 1));
    zoomBtns.reset.setAttribute('aria-disabled', String(C.k <= 1));
  }
  // Coordenadas del mapa bajo un punto de la pantalla (con el gesto en curso ya contado).
  function toMap(cx, cy) {
    var r = mapBox.getBoundingClientRect(), s = baseScale * Z.k;
    return { x: Z.x + (cx - r.left - (r.width - vb[2] * baseScale) / 2) / s,
      y: Z.y + (cy - r.top - (r.height - vb[3] * baseScale) / 2) / s };
  }
  function viewCenter() { return { x: Z.x + vb[2] / Z.k / 2, y: Z.y + vb[3] / Z.k / 2 }; }

  el.zoom.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-z]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    if (b.dataset.z === 'reset') setZoom(1, 0, 0);
    else zoomAt(Z.k * (b.dataset.z === 'in' ? ZSTEP : 1 / ZSTEP), viewCenter());
  });
  el.map.addEventListener('wheel', function (e) {
    if (S.view !== 'muni' || (drag && drag.moved) || pinch) return;
    var dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    if (dy > 0 && Z.k <= 1) return;  // ya se ve todo: la rueda sigue desplazando la página
    e.preventDefault();
    zoomAt(Z.k * Math.exp(-dy * 0.002), toMap(e.clientX, e.clientY), 'gesture');
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(commit, WHEEL_IDLE_MS);
  }, { passive: false });

  // Arrastrar para moverse (ratón, lápiz o un dedo) y pellizcar con dos dedos para el zoom.
  var ptrs = new Map(), drag = null, pinch = null, dragged = false;
  function spread() {
    var p = Array.from(ptrs.values());
    return { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1, x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
  }
  el.map.addEventListener('pointerdown', function (e) {
    if (S.view !== 'muni' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      var s = spread();
      pinch = { d: s.d, k: Z.k, at: toMap(s.x, s.y) };
      drag = null;
    } else if (ptrs.size === 1) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, zx: Z.x, zy: Z.y, moved: false };
    }
  });
  el.map.addEventListener('pointermove', function (e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size === 2) { zoomAt(pinch.k * spread().d / pinch.d, pinch.at, 'gesture'); return; }
    if (!drag || drag.id !== e.pointerId) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Z.k <= 1 || Math.abs(dx) + Math.abs(dy) < 4) return;
      drag.moved = true;
      el.map.setPointerCapture(e.pointerId);
      el.map.classList.add('dragging');
    }
    var s = baseScale * Z.k;
    setZoom(Z.k, drag.zx - dx / s, drag.zy - dy / s, 'gesture');
  });
  function endPointer(e) {
    if (!ptrs.delete(e.pointerId)) return;
    if (pinch && ptrs.size < 2) { pinch = null; commit(); }
    if (drag && drag.id === e.pointerId) {
      // El clic que sigue a un arrastre no filtra.
      if (drag.moved) { dragged = true; setTimeout(function () { dragged = false; }, 0); commit(); }
      el.map.classList.remove('dragging');
      drag = null;
    }
  }
  el.map.addEventListener('pointerup', endPointer);
  el.map.addEventListener('pointercancel', endPointer);

  // Capa de círculos: se crea la primera vez que se abre la vista municipal.
  var layer = null, tabStop = null;
  function buildMuniLayer() {
    layer = document.createElementNS(SVGNS, 'g');
    layer.setAttribute('class', 'muni-layer');
    layer.setAttribute('role', 'group');
    layer.setAttribute('aria-label', 'Municipios con proyectos, de mayor a menor (posición aproximada)');
    groupList.forEach(function (g) {
      var c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', g.x); c.setAttribute('cy', g.y); c.setAttribute('r', 0);
      c.setAttribute('class', g.multi ? 'mc multi' : 'mc');
      c.setAttribute('role', 'button'); c.setAttribute('tabindex', '-1'); c.setAttribute('aria-pressed', 'false');
      // El nombre no cambia; las cifras las anuncia la ficha (aria-live) al enfocar.
      c.setAttribute('aria-label', (g.multi ? 'Varios municipios: ' + joinY(muniNames(g.key)) : MUNI[g.key][0]) + ', ' + PROV[g.prov].name);
      c.style.display = 'none';
      c.dataset.key = g.key;
      c._g = g; g.el = c;
      layer.appendChild(c);
    });
    el.map.appendChild(layer);
    layer.addEventListener('pointerover', function (e) { var g = e.target._g; if (g) setHoverM(g.key); });
    layer.addEventListener('pointerleave', function () { setHoverM(null); });
    layer.addEventListener('click', function (e) { var g = e.target._g; if (g && !dragged) toggleMuni(g.key); });
    layer.addEventListener('focusin', function (e) {
      var g = e.target._g;
      if (!g) return;
      setRoving(g);
      showCircle(g);
      setHoverM(g.key);
    });
    layer.addEventListener('focusout', function (e) { if (!layer.contains(e.relatedTarget)) setHoverM(null); });
    layer.addEventListener('keydown', circleKey);
  }
  // Una sola parada de Tab en la capa; las flechas recorren los círculos.
  function setRoving(g) {
    if (tabStop === g) return;
    if (tabStop) tabStop.el.setAttribute('tabindex', '-1');
    tabStop = g;
    if (g) g.el.setAttribute('tabindex', '0');
  }
  // Si el círculo enfocado queda fuera de la vista, se centra en él.
  function showCircle(g) {
    var w = vb[2] / Z.k, h = vb[3] / Z.k, m = Math.min(w, h) * 0.05;
    if (g.x < Z.x + m || g.x > Z.x + w - m || g.y < Z.y + m || g.y > Z.y + h - m) setZoom(Z.k, g.x - w / 2, g.y - h / 2);
  }
  function circleKey(e) {
    var g = e.target._g;
    if (!g) return;
    var k = e.key, order = cache.muniOrder || [], i = order.indexOf(g), next = null;
    if (k === 'Enter' || k === ' ' || k === 'Spacebar') { e.preventDefault(); toggleMuni(g.key); return; }
    // Con el teclado, el zoom se centra en el círculo enfocado.
    if (k === '+' || k === '=' || k === '-' || k === '_') {
      var nk = Math.min(ZMAX, Math.max(1, Z.k * (k === '+' || k === '=' ? ZSTEP : 1 / ZSTEP)));
      setZoom(nk, g.x - vb[2] / nk / 2, g.y - vb[3] / nk / 2);
    }
    else if (k === '0') setZoom(1, 0, 0);
    else if (e.shiftKey && /^Arrow/.test(k)) {
      var step = 0.2 / Z.k;
      setZoom(Z.k, Z.x + (k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0) * vb[2] * step,
        Z.y + (k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0) * vb[3] * step);
    }
    else if (k === 'ArrowRight' || k === 'ArrowDown') next = order[Math.min(i + 1, order.length - 1)];
    else if (k === 'ArrowLeft' || k === 'ArrowUp') next = order[Math.max(i - 1, 0)];
    else if (k === 'Home') next = order[0];
    else if (k === 'End') next = order[order.length - 1];
    else return;
    e.preventDefault();
    if (next && next !== g) { setRoving(next); next.el.focus(); }
  }

  function setHoverM(key) {
    if (S.hoverM === key) return;
    var old = S.hoverM && GROUPS[S.hoverM];
    if (old) old.el.classList.remove('hov');
    S.hoverM = key;
    if (key && GROUPS[key]) GROUPS[key].el.classList.add('hov');
    renderDetail();
  }
  function toggleMuni(key) { setMuni(S.muni === key ? '' : key); }
  // Elegir un municipio quita la provincia o comunidad elegidas si no son las suyas.
  function setMuni(key) {
    S.muni = key;
    if (key) {
      var prov = key.slice(0, 2);
      if (S.prov && S.prov !== prov) { S.prov = ''; el.prov.value = ''; }
      if (S.ccaa && PROV[prov].ccaa !== S.ccaa) { S.ccaa = ''; el.ccaa.value = ''; fillProvSelect(); }
    }
    el.muni.value = key ? muniLabel(key) : '';
    el.muni.removeAttribute('aria-invalid');
    S.page = 0;
    render();
  }
  // Y al revés: un municipio fuera de la provincia o comunidad elegidas deja de filtrar.
  function fitMuni() {
    if (!S.muni) return;
    var prov = S.muni.slice(0, 2);
    if ((S.prov && prov !== S.prov) || (S.ccaa && PROV[prov].ccaa !== S.ccaa)) { S.muni = ''; el.muni.value = ''; }
  }

  function renderMuni() {
    if (!baseScale) return;
    if (!layer) buildMuniLayer();
    if (!cache.byKey) {
      // Todos los filtros salvo el de municipio: el elegido se compara con el resto.
      cache.byKey = aggregate(S.muni ? rows.filter(function (r) { return pass(r, 'muni'); }) : cache.list, 'ine');
    }
    var by = cache.byKey, max = 0;
    groupList.forEach(function (g) {
      var a = by[g.key];
      g.v = a ? a[S.metric] : 0;
      if (g.v > max) max = g.v;
    });
    cache.muniMax = max;
    var order = groupList.filter(function (g) { return g.v > 0; })
      .sort(function (a, b) { return b.v - a.v || (a.key < b.key ? -1 : 1); });
    cache.muniOrder = order;
    groupList.forEach(function (g) {
      var on = g.v > 0, sel = S.muni === g.key;
      if (g.on !== on) { g.el.style.display = on ? '' : 'none'; g.on = on; }
      if (g.sel !== sel) { g.el.classList.toggle('sel', sel); g.el.setAttribute('aria-pressed', String(sel)); g.sel = sel; }
      g.rpx = on ? radiusPx(g.v, max) : 0;
    });
    // De mayor a menor en el DOM: los pequeños quedan encima y se pueden señalar.
    var sig = order.map(function (g) { return g.key; }).join('|');
    if (layer._sig !== sig) {
      var f = document.activeElement;
      order.forEach(function (g) { layer.appendChild(g.el); });
      layer._sig = sig;
      if (f && f._g && f !== document.activeElement) f.focus({ preventScroll: true });
    }
    sizedK = C.k;
    sizeCircles();
    var sel = S.muni && GROUPS[S.muni];
    if (!tabStop || !tabStop.on) setRoving(sel && sel.on ? sel : order[0] || null);
    renderSizeLegend();
  }
  function sizeCircles() {
    if (!layer || !baseScale) return;
    var f = growth(C.k) / (baseScale * C.k);
    groupList.forEach(function (g) {
      if (!g.on) return;
      var r = +(g.rpx * f).toFixed(2);
      if (g.r !== r) { g.el.setAttribute('r', r); g.r = r; }
    });
  }

  // Leyenda de tamaños: tres círculos de referencia anidados, con el tamaño que tienen ahora en el mapa.
  function niceDown(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  }
  function renderSizeLegend() {
    if (S.view !== 'muni' || !baseScale) return;
    var m = MET[S.metric], max = cache.muniMax;
    var html = '<div class="legend-title">' + esc(m.label) + (m.unit ? ' · <span class="u">' + esc(m.unit) + '</span>' : '') + ' · área del círculo</div>';
    if (!(max > 0)) {
      setHTML(el.legend, html + '<p class="legend-empty">Ningún municipio con valor &gt; 0 con estos filtros.</p>');
      return;
    }
    var refs = [niceRound(max), niceDown(max / 4), niceDown(max / 20)].filter(function (v, i, a) {
      return v > 0 && (m.k !== 'n' || v >= 1) && a.indexOf(v) === i;
    });
    var gk = growth(C.k), R = refs.map(function (v) { return radiusPx(v, max) * gk; });
    var cx = R[0] + 1, base = 2 * R[0] + 1, lx = 2 * R[0] + 14, ys = [], last = -Infinity;
    R.forEach(function (r) { var y = Math.max(base - 2 * r, last + 14); ys.push(y); last = y; });
    var H = Math.ceil(Math.max(base + 1, last + 8)), W = Math.ceil(lx + 84);
    html += '<div class="size-legend"><svg class="size-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
      R.map(function (r, i) {
        var top = base - 2 * r;
        return '<circle cx="' + cx.toFixed(1) + '" cy="' + (base - r).toFixed(1) + '" r="' + r.toFixed(1) + '"/>' +
          '<path d="M' + cx.toFixed(1) + ' ' + top.toFixed(1) + 'L' + (lx - 4).toFixed(1) + ' ' + ys[i].toFixed(1) + '"/>' +
          '<text x="' + lx.toFixed(1) + '" y="' + ys[i].toFixed(1) + '">' + fmtLeg(refs[i]) + '</text>';
      }).join('') + '</svg>' +
      '<p class="sr-only">Círculos de referencia: ' + joinY(refs.map(fmtLeg)) + (m.unit ? ' ' + esc(m.unit) : ' proyectos') + '.</p>' +
      '<span class="lk-multi"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7"/></svg>' +
      'Varios municipios: un círculo en su punto medio</span></div>';
    setHTML(el.legend, html);
  }

  // Vista del mapa: provincias (por defecto) o municipios (aproximado).
  var VIEW_TITLE = { prov: 'Mapa por provincia', muni: 'Mapa por municipio (aproximado)' };
  function setMapView(v) {
    if (S.view === v) return;
    S.view = v;
    var muni = v === 'muni';
    el.map.classList.toggle('muni', muni);
    // En la vista municipal las provincias son solo fondo: ni foco ni lectores de pantalla.
    Object.keys(paths).forEach(function (c) {
      paths[c].setAttribute('tabindex', muni ? '-1' : '0');
      if (muni) paths[c].setAttribute('aria-hidden', 'true'); else paths[c].removeAttribute('aria-hidden');
    });
    setText(el.kMap, VIEW_TITLE[v]);
    setText(el.lMetric, muni ? 'Tamaño según' : 'Colorear por');
    el.map.setAttribute('aria-label', muni ? 'Mapa de municipios con proyectos: centro de cada municipio, posición aproximada' : 'Mapa de provincias de España');
    show(el.zoom, muni);
    avVisible();
    if (layer) layer.style.display = muni ? '' : 'none';
    if (S.hoverM) setHoverM(null);
    if (S.hover) setHover(null);
    if (!muni) setZoom(1, 0, 0);  // la vista provincial queda como siempre
    renderViewButtons();
    renderGeo();
  }
  function renderViewButtons() {
    Array.prototype.forEach.call(el.view.children, function (b) {
      var on = b.dataset.v === S.view;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  el.view.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-v]');
    if (b) setMapView(b.dataset.v);
  });
  el.view.addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
    e.preventDefault();
    setMapView(S.view === 'prov' ? 'muni' : 'prov');
    el.view.querySelector('[data-v="' + S.view + '"]').focus();
  });

  // ---------------------------------------------------------------- render
  var cache = {};

  // Filtros cambiados: se recalcula todo. La magnitud solo afecta al mapa, la
  // leyenda y el ranking (renderGeo), y la página u orden solo a la tabla.
  function render() {
    fitMuni();
    var all = rows.filter(function (r) { return pass(r, 'prov'); });
    var list = S.prov ? all.filter(function (r) { return r.prov === S.prov; }) : all;
    // Si el filtro deja exactamente los mismos proyectos, se conserva la lista anterior
    // y la tabla reutiliza su orden ya calculado.
    if (sameRows(list, cache.list)) list = cache.list;
    cache.byProv = aggregate(all);
    cache.list = list;
    cache.byKey = null;  // círculos municipales: se suman al dibujarlos
    renderKpis(list);
    renderEstado(list);
    renderStatus(list);
    renderLots();
    renderMoreBadge();
    renderGeo();
    renderYears();
    renderConc(list);
    renderAvisos(list);
    scheduleTable();
  }

  // Maquetar 100 filas es lo único caro (10-15 ms; 4 veces más en un móvil). Tras un
  // cambio de filtros o de orden se pinta primero lo demás (mapa, KPIs, flecha de orden)
  // y la tabla se actualiza en la tarea que sigue al pintado, así la respuesta al clic
  // (INP) no espera a la tabla. Paginar no tiene otra respuesta visible que las filas
  // nuevas, así que sigue siendo síncrono.
  var TABLE_FALLBACK_MS = 100;
  var tablePending = false;
  function scheduleTable() {
    if (tablePending) return;
    tablePending = true;
    var done = false;
    var run = function () { if (done) return; done = true; tablePending = false; renderTable(); };
    // En una pestaña oculta no hay fotogramas: no se espera al pintado.
    if (document.hidden) { setTimeout(run, 0); return; }
    requestAnimationFrame(function () { setTimeout(run, 0); });
    // Respaldo: hay contextos que se declaran visibles pero no generan fotogramas (un panel
    // o un iframe fuera de pantalla). Sin esto, la tabla no se pintaría hasta mostrarse.
    setTimeout(run, TABLE_FALLBACK_MS);
  }

  function renderGeo() {
    renderMetricButtons();
    renderMap();  // también en la vista municipal: da el color de las provincias y sus etiquetas
    if (S.view === 'muni') renderMuni();
    renderRank();
    renderGeoTitulares();
    renderDetail();
    syncURL();    // también cubre render(), que acaba aquí
  }

  function sameRows(a, b) {
    if (!b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function sum(list, k) { var s = 0; for (var i = 0; i < list.length; i++) s += list[i][k]; return s; }

  function renderKpis(list) {
    var prom = {}, provs = {}, nOf = 0, tOf = 0, nConf = 0, tConf = 0;
    list.forEach(function (r) {
      prom[r.promIdx] = 1; provs[r.prov] = 1;
      if (r.ofert) { nOf++; tOf += r.disp; }
      if (r.conf) { nConf++; tConf += r.disp; }
    });
    // Las toneladas previstas, retiradas y disponibles están en la barra de estado: aquí no se repiten.
    var nProm = Object.keys(prom).length;
    var k = [
      ['Proyectos', fmt(list.length), '', fmt(nProm) + (nProm === 1 ? ' promotor' : ' promotores')],
      ['Superficie', fmt(sum(list, 'ha')), 'ha', (function (n) { return 'en ' + n + (n === 1 ? ' provincia' : ' provincias'); })(Object.keys(provs).length)],
      ['Cedibles con saldo', fmt(tOf), 't CO₂', fmt(nOf) + (nOf === 1 ? ' proyecto «cede»' : ' proyectos «cede»')]
    ];
    var HL = 2;
    setHTML(el.kpis, k.map(function (x, i) {
      return '<div class="kpi' + (i === HL ? ' hl' : '') + '"><div class="l">' + esc(x[0]) + '</div>' +
        '<div class="v"><span class="num">' + x[1] + '</span>' + (x[2] ? ' <small>' + x[2] + '</small>' : '') + '</div>' +
        '<div class="s">' + esc(x[3]) + '</div>' +
        // Tercer estado, junto a los cedibles y sin sumarse a ellos.
        (i === HL ? '<div class="kpi-sub" title="Proyectos sin dato de cesión con saldo disponible: por confirmar con el promotor">' +
          '<b>+ ' + fmt(tConf) + ' t</b> por confirmar (' + fmt(nConf) + ')</div>' : '') + '</div>';
    }).join(''));
  }

  function chipBtn(key, text, label) {
    return '<button type="button" class="fchip" data-clear="' + key + '" aria-label="Quitar filtro: ' + esc(label || text) + '">' +
      esc(text) + '<span aria-hidden="true">×</span></button>';
  }
  // Filtros activos: [clave, texto, etiqueta accesible]. Dan los chips y la etiqueta sobre los KPIs.
  function activeFilters() {
    var f = [];
    if (S.q) f.push(['q', '«' + S.q + '»', 'texto ' + S.q]);
    if (S.ccaa) f.push(['ccaa', S.ccaa]);
    if (S.prov) f.push(['prov', PROV[S.prov].name]);
    if (S.muni) f.push(['muni', muniLabel(S.muni), 'municipio ' + muniLabel(S.muni)]);
    if (S.prom >= 0) f.push(['prom', 'Promotor: ' + D.promotores[S.prom]]);
    if (S.grupo >= 0) f.push(['grupo', 'Grupo: ' + GRP.list[S.grupo].name]);
    if (S.list) f.push(['list', (S.list === 'mine' ? 'Mi lista (' + FAV.size : 'Lista compartida (' + SHARED.size) + ')']);
    if (S.ces) f.push(['ces', el.ces.options[el.ces.selectedIndex].text]);
    if (S.tipo) f.push(['tipo', 'Tipo: ' + TIPO_LABEL[S.tipo], 'tipo de promotor ' + TIPO_LABEL[S.tipo]]);
    if (S.y0 !== YMIN || S.y1 !== YMAX) f.push(['years', S.y0 === S.y1 ? 'Inscritos en ' + S.y0 : 'Inscritos ' + S.y0 + '–' + S.y1]);
    if (S.dmin > 0) f.push(['dmin', '≥ ' + fmt(S.dmin) + ' t disponibles']);
    if (S.hamin > 0) f.push(['hamin', '≥ ' + fmt1(S.hamin) + ' ha']);
    return f;
  }
  function renderStatus(list) {
    var f = activeFilters();
    setHTML(el.status, '<span class="count">Mostrando <b>' + fmt(list.length) + '</b> de ' + fmt(rows.length) + ' proyectos</span>' +
      f.map(function (x) { return chipBtn(x[0], x[1], x[2]); }).join(''));
  }
  // Móvil (< 700 px): el buscador queda a la vista y el resto se pliega tras «Filtros», para que el
  // contenido empiece en la primera pantalla. El texto de ayuda del buscador se acorta para caber.
  var NARROW = window.matchMedia('(max-width: 699.98px)');
  var Q_PH = el.q.getAttribute('placeholder'), Q_PH_SHORT = 'Proyecto, promotor o municipio';
  function applyNarrow() { el.q.setAttribute('placeholder', NARROW.matches ? Q_PH_SHORT : Q_PH); }
  if (NARROW.addEventListener) NARROW.addEventListener('change', applyNarrow); else if (NARROW.addListener) NARROW.addListener(applyNarrow);
  applyNarrow();
  el.fToggle.addEventListener('click', function () {
    var open = el.fToggle.getAttribute('aria-expanded') !== 'true';
    el.fToggle.setAttribute('aria-expanded', String(open));
    el.filters.classList.toggle('f-open', open);
  });
  // Filtros secundarios plegados bajo «Más filtros»; el botón cuenta los que están activos.
  el.moreBtn.addEventListener('click', function () {
    var open = el.moreBtn.getAttribute('aria-expanded') !== 'true';
    el.moreBtn.setAttribute('aria-expanded', String(open));
    el.more.hidden = !open;
  });
  function renderMoreBadge() {
    var n = (S.muni ? 1 : 0) + (S.y0 !== YMIN || S.y1 !== YMAX ? 1 : 0) + (S.dmin > 0 ? 1 : 0) + (S.hamin > 0 ? 1 : 0) + (S.tipo ? 1 : 0);
    setHTML(el.moreN, n ? String(n) : '');
    el.moreN.hidden = !n;
    el.moreBtn.setAttribute('aria-label', 'Más filtros' + (n ? ' (' + n + ' activo' + (n > 1 ? 's' : '') + ')' : ''));
    // «Filtros» (móvil) cuenta todo lo que pliega: los desplegables y «Más filtros».
    var m = n + (S.ccaa ? 1 : 0) + (S.prov ? 1 : 0) + (S.ces ? 1 : 0);
    setHTML(el.fToggleN, m ? String(m) : '');
    el.fToggleN.hidden = !m;
    el.fToggle.setAttribute('aria-label', 'Filtros' + (m ? ' (' + m + ' activo' + (m > 1 ? 's' : '') + ')' : ''));
  }

  // Cada chip quita su filtro y devuelve el foco al control correspondiente.
  var CLEAR = {
    q: function () { S.q = ''; S.qTokens = []; el.q.value = ''; return el.q; },
    ccaa: function () { S.ccaa = ''; el.ccaa.value = ''; fillProvSelect(); return el.ccaa; },
    prov: function () { S.prov = ''; el.prov.value = ''; return el.prov; },
    muni: function () {
      S.muni = ''; el.muni.value = ''; el.muni.removeAttribute('aria-invalid');
      return el.more.hidden ? el.moreBtn : el.muni;
    },
    ces: function () { S.ces = ''; el.ces.value = ''; return el.ces; },
    tipo: function () { S.tipo = ''; el.tipo.value = ''; return el.more.hidden ? el.moreBtn : el.tipo; },
    years: function () { S.y0 = YMIN; S.y1 = YMAX; el.y0.value = YMIN; el.y1.value = YMAX; return el.y0; },
    dmin: function () { S.dmin = 0; el.disp.value = ''; el.disp.removeAttribute('aria-invalid'); return el.disp; },
    hamin: function () { S.hamin = 0; el.ha.value = ''; el.ha.removeAttribute('aria-invalid'); return el.ha; },
    prom: function () { S.prom = -1; refreshSheet(); return el.q; },
    grupo: function () { S.grupo = -1; return el.q; },
    list: function () { var mine = S.list === 'mine'; leaveList(); return mine ? el.mine : el.q; }
  };
  el.status.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-clear]');
    if (!b || !CLEAR[b.dataset.clear]) return;
    var target = CLEAR[b.dataset.clear]();
    dropLinkWarnings();
    S.page = 0; render();
    target.focus();
  });

  function renderMetricButtons() {
    Array.prototype.forEach.call(el.metric.children, function (b) {
      var on = b.dataset.k === S.metric;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }

  function provValue(code) {
    var a = cache.byProv[code];
    return a ? a[S.metric] : 0;
  }

  function renderMap() {
    var m = MET[S.metric];
    var vals = G.provinces.map(function (g) { return provValue(g.code); });
    var br = computeBreaks(vals);
    var k = br.breaks.length + 1;
    var steps = stepsFor(k);
    var ints = vals.every(function (v) { return Number.isInteger(v); });
    cache.fill = {};
    G.provinces.forEach(function (g) {
      var p = paths[g.code], v = provValue(g.code), c = classOf(v, br);
      var fill = c < 0 ? 'var(--map-zero)' : 'var(--c' + (steps[c] + 1) + ')';
      cache.fill[g.code] = fill;
      var name = PROV[g.code].name, sel = S.prov === g.code;
      var label = !provWithData[g.code] ? name + ': sin proyectos inscritos'
        : name + ': ' + fmtLeg(v) + ' ' + (m.unit || 'proyectos') + (sel ? '. Filtro activo; pulsa para quitarlo' : '. Pulsa para filtrar');
      // Solo se tocan los atributos que cambian: cada escritura invalida estilo y accesibilidad.
      if (p._fill !== fill) { p.style.fill = fill; p._fill = fill; }
      if (p._label !== label) { p.setAttribute('aria-label', label); p._label = label; }
      if (p._sel !== sel) { p.setAttribute('aria-pressed', String(sel)); p.classList.toggle('sel', sel); p._sel = sel; }
    });
    if (ovSel._code !== S.prov) {
      pointOverlay(ovSel, S.prov);
      ovSel._code = S.prov;
    }

    var html = '<div class="legend-title">' + esc(m.label) + (m.unit ? ' · <span class="u">' + esc(m.unit) + '</span>' : '') + '</div><div class="legend-scale">';
    if (!br.empty) {
      for (var i = 0; i < k; i++) {
        var lo = i === 0 ? br.min : br.breaks[i - 1];
        // Con valores enteros los tramos no se solapan (2–4, 5–12…); si no, cada tramo incluye su límite inferior.
        var hi = i === k - 1 ? br.max : (ints ? br.breaks[i] - 1 : br.breaks[i]);
        var txt = lo === hi ? fmtLeg(lo) : fmtLeg(lo) + '–' + fmtLeg(hi);
        html += '<span class="lk"><i style="background:var(--c' + (steps[i] + 1) + ')"></i><b>' + txt + '</b></span>';
      }
    }
    html += '<span class="lk zero"><i style="background:var(--map-zero)"></i><b>0</b></span></div>';
    // Móvil: una sola barra continua; debajo, los cortes entre tramos en formato compacto.
    if (!br.empty) {
      var lows = [br.min].concat(br.breaks);
      html += '<div class="legend-bar"><span class="lb-zero"><i></i><b>0</b></span><div class="lb-main"><div class="lb-segs">' +
        steps.map(function (st, i) {
          var hi = i === k - 1 ? br.max : (ints ? br.breaks[i] - 1 : br.breaks[i]);
          return '<i style="background:var(--c' + (st + 1) + ')" title="' + fmtLeg(lows[i]) + '–' + fmtLeg(hi) + '"></i>';
        }).join('') + '</div><div class="lb-ticks">' +
        lows.map(function (v) { return '<b>' + fmtCompact(v) + '</b>'; }).join('') +
        '</div></div></div>';
    }
    if (S.view === 'prov') setHTML(el.legend, html);  // en la municipal, la de tamaños
  }

  // Ficha de provincia. Se construye una vez y en cada hover solo cambian los textos:
  // recrearla con innerHTML costaba 2,5 veces más (nodos nuevos y rejilla desde cero).
  var DETAIL_ITEMS = [['n', 'Proyectos', ''], ['ha', 'Superficie', 'ha'], ['prev', 'Prevista', 't'],
    ['ret', 'Retirada', 't'], ['disp', 'Disponible', 't'], ['ofert', 'Cedible', 't']];
  var HINT = {
    prov: 'Pasa el ratón por una provincia, o recórrelas con Tab, para ver sus cifras. Pulsa en ella, o Enter, para filtrar.',
    muni: 'Pasa el ratón por un círculo para ver sus cifras y pulsa para filtrar por municipio. Con el teclado: Tab hasta los círculos, ' +
      'flechas para recorrerlos de mayor a menor y Enter para filtrar. Zoom con la rueda, los botones o + y −; para moverte, arrastra o usa Mayús + flechas.'
  };
  el.detail.innerHTML =
    '<p class="empty">' + HINT.prov + '</p>' +
    '<div class="d-head" hidden><strong></strong><span></span><span class="tag" hidden>Filtro activo</span></div>' +
    '<p class="empty" hidden></p>' +
    '<dl hidden>' + DETAIL_ITEMS.map(function (x) {
      return '<div><dt>' + x[1] + '</dt><dd><span></span>' + (x[2] ? ' <small>' + x[2] + '</small>' : '') + '</dd></div>';
    }).join('') + '</dl>' +
    '<p class="d-note" hidden></p>' +
    '<div class="d-proj" hidden></div>';
  var dHint = el.detail.children[0], dHead = el.detail.children[1], dMsg = el.detail.children[2], dList = el.detail.children[3];
  var dNote = el.detail.children[4], dProj = el.detail.children[5];
  var dName = dHead.children[0], dCcaa = dHead.children[1], dTag = dHead.children[2];
  var dCells = Array.prototype.slice.call(dList.children);
  function setText(node, t) { if (node.textContent !== t) node.textContent = t; }
  function show(node, on) { if (node.hidden === on) node.hidden = !on; }

  function renderDetail() {
    setText(dHint, HINT[S.view]);
    // Vista municipal: el círculo señalado o, si no se señala nada, el municipio elegido.
    var key = S.view === 'muni' ? S.hoverM || (!S.hover && S.muni) : null;
    if (key) { renderMuniDetail(key); return; }
    show(dNote, false);
    show(dProj, false);
    var code = S.hover || S.prov;
    show(dHint, !code);
    show(dHead, !!code);
    if (!code) { show(dMsg, false); show(dList, false); return; }
    var p = PROV[code], a = cache.byProv[code];
    setText(dName, p.name);
    setText(dCcaa, p.ccaa);
    show(dTag, S.prov === code);
    var msg = !provWithData[code] ? 'Sin proyectos inscritos en el registro.'
      : !a ? 'Ningún proyecto de esta provincia cumple los filtros.' : '';
    fillDetail(a, msg);
  }
  function fillDetail(a, msg) {
    setText(dMsg, msg);
    show(dMsg, !!msg);
    show(dList, !msg);
    if (msg) return;
    DETAIL_ITEMS.forEach(function (x, i) {
      var cell = dCells[i], on = x[0] === S.metric;
      setText(cell.lastChild.firstChild, fmt(a[x[0]]));
      if (cell._on !== on) { cell.classList.toggle('on', on); cell._on = on; }
    });
  }
  function renderMuniDetail(key) {
    var multi = key.indexOf(';') >= 0, prov = PROV[key.slice(0, 2)].name, a = cache.byKey && cache.byKey[key];
    show(dHint, false);
    show(dHead, true);
    setText(dName, multi ? 'Varios municipios' : MUNI[key][0]);
    setText(dCcaa, multi ? joinY(muniNames(key)) + ' (' + prov + ') · punto medio' : prov + ' · INE ' + key);
    show(dTag, S.muni === key);
    fillDetail(a, a ? '' : GROUPS[key] ? 'Ningún proyecto de este círculo cumple los filtros.'
      : 'No tiene círculo propio: sus proyectos son de varios municipios.');
    // Los proyectos de varios municipios van en su propio círculo: se avisa, sin sumarlos aquí.
    var shared = 0;
    if (!multi) multiRows.forEach(function (r) { if (r.ines.indexOf(key) >= 0 && pass(r, 'muni')) shared++; });
    var note = multi ? 'Cifras del conjunto de proyectos de estos municipios; no se reparten entre ellos.'
      : shared ? '+ ' + fmt(shared) + (shared === 1 ? ' proyecto' : ' proyectos') + ' de varios municipios que incluyen este, en su círculo de borde discontinuo (no se suman aquí).' : '';
    setText(dNote, note);
    show(dNote, !!note);
    // Los proyectos del círculo elegido (con los filtros), para abrir su ficha. Solo del elegido:
    // si siguieran al ratón, cambiarían al cruzar otros círculos camino de la lista.
    var chosen = S.muni === key;
    var list = a && chosen ? rows.filter(function (r) { return r.ine === key && pass(r, 'muni'); })
      .sort(function (x, y) { return y.disp - x.disp || x.i - y.i; }) : [];
    var MAXP = 5;
    setHTML(dProj, list.length ? '<p class="d-proj-h">' + (list.length === 1 ? 'Su proyecto' : 'Proyectos (' + fmt(list.length) + ')') + '</p><ul>' +
      list.slice(0, MAXP).map(function (r) {
        return '<li><button type="button" class="d-open" data-i="' + r.i + '">' + esc(r.nombre) + '</button><span>' + fmt(r.disp) + ' t disp.</span></li>';
      }).join('') + '</ul>' +
      (list.length > MAXP ? '<p class="d-proj-more">y ' + fmt(list.length - MAXP) + ' más en la tabla, filtrada por este círculo.</p>' : '')
      : a ? '<p class="d-proj-more">Pulsa el círculo para ver sus proyectos y abrir su ficha.</p>' : '');
    show(dProj, !!a);
  }

  function renderRank() {
    var m = MET[S.metric];
    var ranked = Object.keys(cache.byProv)
      .map(function (c) { return { code: c, v: cache.byProv[c][S.metric] }; })
      .filter(function (x) { return x.v > 0; })
      .sort(function (a, b) { return b.v - a.v || collator.compare(PROV[a.code].name, PROV[b.code].name); });
    // La unidad va en el encabezado y cambia con la magnitud: «· prevista (tCO₂)».
    var rankUnit = m.k === 'n' ? '' : ' (' + (m.unit === 'ha' ? 'ha' : 'tCO₂') + ')';
    setHTML(el.kRank, 'Las 12 primeras · ' + esc(m.label.toLowerCase() + rankUnit));
    if (!ranked.length) { setHTML(el.rank, '<li class="empty">Sin datos con estos filtros.</li>'); return; }
    var max = ranked[0].v;
    var top = ranked.slice(0, 12);
    var selIdx = S.prov ? ranked.findIndex(function (x) { return x.code === S.prov; }) : -1;
    if (selIdx >= 12) top.push(ranked[selIdx]);
    setHTML(el.rank, top.map(function (x, i) {
      var pos = i < 12 ? i + 1 : selIdx + 1;
      var w = Math.max(0.004, x.v / max);
      var unit = m.k === 'n' ? '' : ' ' + m.short;
      var name = PROV[x.code].name;
      return '<li' + (i === 12 ? ' class="sep"' : '') + '>' +
        '<button type="button" data-code="' + x.code + '" aria-pressed="' + (S.prov === x.code) + '" ' +
        'aria-label="' + esc(pos + '. ' + name + ': ' + fmtLeg(x.v) + (m.unit ? ' ' + m.unit : ' proyectos')) + '">' +
        '<span class="pos" aria-hidden="true">' + pos + '</span>' +
        '<span class="name" title="' + esc(name) + '">' + esc(name) + '</span>' +
        // La barra lleva el color del tramo de esa provincia en el mapa: mapa y ranking se leen juntos.
        // En la vista municipal el mapa no colorea provincias: barras del color de los círculos.
        '<span class="track"><span class="bar" style="width:calc(' + w.toFixed(4) + ' * (100% - 5.5rem));background:' + (S.view === 'muni' ? 'var(--bar)' : cache.fill[x.code]) + '"></span>' +
        '<span class="val">' + fmtLeg(x.v) + unit + '</span></span></button></li>';
    }).join(''));
  }
  dProj.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-i]');
    if (b) openSheet(rows[+b.dataset.i], b);
  });
  el.rank.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-code]');
    if (b) toggleProv(b.dataset.code);
  });
  el.rank.addEventListener('pointerover', function (e) {
    var b = e.target.closest('button[data-code]');
    if (b && S.hover !== b.dataset.code) setHover(b.dataset.code, false);
  });
  el.rank.addEventListener('pointerleave', function () { setHover(null); });

  // ---------------------------------------------------------------- tabla
  function cesRank(r) { return r.ofert ? 0 : r.ces === 'S' ? 1 : r.ces === 'N' ? 2 : 3; }
  var COLS = [
    { k: 'nombre', label: 'Proyecto', key: function (r) { return r.nombre; }, text: true },
    { k: 'prom', label: 'Promotor', key: function (r) { return r.prom; }, text: true },
    { k: 'prov', label: 'Provincia', key: function (r) { return PROV[r.prov].name; }, text: true },
    { k: 'muni', label: 'Municipio', key: function (r) { return r.muniName; }, text: true, emptyLast: true },
    { k: 'fecha', label: 'Año', key: function (r) { return r.fecha; }, n: true, text: true },
    { k: 'ha', label: '<span class="u">ha</span>', key: function (r) { return r.ha; }, n: true },
    { k: 'prev', label: 'Prevista <span class="u">t</span>', key: function (r) { return r.prev; }, n: true },
    { k: 'ret', label: 'Retirada <span class="u">t</span>', key: function (r) { return r.ret; }, n: true },
    { k: 'disp', label: 'Disponible <span class="u">t</span>', key: function (r) { return r.disp; }, n: true },
    { k: 'ces', label: 'Cesión', key: cesRank },
    { k: 'url', label: 'Ficha' }
  ];

  function renderHead() {
    setHTML(el.thead, COLS.map(function (c) {
      var cls = c.n ? ' class="n"' : '';
      if (!c.key) return '<th scope="col"' + cls + '>' + c.label + '</th>';
      var on = S.sortK === c.k;
      var aria = on ? (S.sortDir > 0 ? 'ascending' : 'descending') : 'none';
      var arr = on ? (S.sortDir > 0 ? '▲' : '▼') : '';
      return '<th scope="col"' + cls + ' aria-sort="' + aria + '"><button type="button" data-k="' + c.k + '">' +
        c.label + '<span class="arr" aria-hidden="true">' + arr + '</span></button></th>';
    }).join(''));
  }
  el.thead.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-k]');
    if (!b) return;
    var c = COLS.find(function (x) { return x.k === b.dataset.k; });
    if (S.sortK === c.k) S.sortDir = -S.sortDir;
    else { S.sortK = c.k; S.sortDir = defaultDir(c.k); }
    S.page = 0;
    // La flecha del encabezado responde al clic en el acto; las filas llegan tras el pintado.
    renderHead();
    var nb = el.thead.querySelector('button[data-k="' + c.k + '"]');
    if (nb) nb.focus();
    scheduleTable();
    syncURL();
  });
  // Texto de A a Z; cifras y año de mayor a menor; cesión con los cedibles primero.
  function defaultDir(k) {
    var c = COLS.find(function (x) { return x.k === k; });
    return (c.text && c.k !== 'fecha') || c.k === 'ces' ? 1 : -1;
  }

  function chip(r) {
    if (r.ofert) return '<span class="chip ok" title="Marcado «cede» en el registro y con saldo disponible">Cedible</span>';
    if (r.ces === 'S') return '<span class="chip ok cede0" title="Cede a terceros pero no le quedan absorciones disponibles">Cede · 0 disp.</span>';
    if (r.ces === 'N') return '<span class="chip no">No cede</span>';
    // role="note": aria-label no es válido en un <span> sin rol y los lectores lo ignorarían.
    return '<span class="chip na" role="note" title="' + SIN_DATO + '" aria-label="' + SIN_DATO + '">Sin dato</span>';
  }
  var SIN_DATO = 'El registro no indica si este proyecto cede toneladas a terceros';

  // Orden de texto precalculado: el Collator se usa una vez por columna (n·log n) y
  // después cada ordenación compara enteros. Claves iguales comparten rango, así los
  // desempates (disponible, orden original) se mantienen.
  var textRanks = {};
  function textRank(c) {
    if (!textRanks[c.k]) {
      // emptyLast: los vacíos (sin ubicar) al final en orden A-Z.
      var cmp = function (a, b) {
        var x = c.key(a), y = c.key(b);
        return (c.emptyLast ? (x === '') - (y === '') : 0) || collator.compare(x, y);
      };
      var order = rows.slice().sort(cmp);
      var rk = new Int32Array(rows.length), r = 0;
      order.forEach(function (row, j) {
        if (j && cmp(row, order[j - 1]) !== 0) r = j;
        rk[row.i] = r;
      });
      textRanks[c.k] = rk;
    }
    return textRanks[c.k];
  }

  // La lista ordenada se reutiliza mientras no cambien los filtros ni el orden (paginar no reordena).
  var sorted = { list: null, k: null, dir: 0, out: null };
  function sortedList() {
    if (sorted.list !== cache.list || sorted.k !== S.sortK || sorted.dir !== S.sortDir) {
      var c = COLS.find(function (x) { return x.k === S.sortK; });
      var dir = S.sortDir, key = c.key;
      if (c.text) { var rk = textRank(c); key = function (r) { return rk[r.i]; }; }
      sorted = {
        list: cache.list, k: S.sortK, dir: dir,
        out: cache.list.slice().sort(function (a, b) {
          return (key(a) - key(b)) * dir || b.disp - a.disp || a.i - b.i;
        })
      };
    }
    return sorted.out;
  }

  function rowHTML(r) {
    return r._html || (r._html = buildRowHTML(r));
  }
  function buildRowHTML(r) {
    var link = r.url
      ? '<a class="pdf" href="' + esc(r.url) + '" target="_blank" rel="noopener" aria-label="Ficha MITECO de ' + esc(r.nombre) + ' (PDF)">PDF <span aria-hidden="true">↗</span></a>'
      : '<span class="hint" title="El registro no enlaza ficha para este proyecto">—</span>';
    return '<tr data-i="' + r.i + '">' +
      '<td class="proj"><div class="nm-row"><button type="button" class="nm" data-pa="' + esc(r.pa) + '">' + esc(r.nombre) + '</button>' + starHTML(r) + '</div>' +
      (r.desc ? '<div class="ds" title="' + esc(r.desc) + '">' + esc(r.desc) + '</div>' : '') +
      '<div class="loc"><span>' + esc(r.loc) + '</span>' + (r.pa ? '<span class="code">' + esc(r.pa) + '</span>' : '') + '</div></td>' +
      '<td class="prom">' + esc(r.prom) + '</td>' +
      '<td class="prov">' + esc(PROV[r.prov].name) + '<small>' + esc(r.ccaa) + '</small></td>' +
      '<td class="muni">' + (r.ines.length
        ? esc(r.muniName) + '<small>' + (r.ines.length > 1 ? 'Varios · INE ' : 'INE ') + r.ines.join(' · ') + '</small>'
        : '<span class="none" title="No se ha podido ubicar a municipio">Sin ubicar</span>') + '</td>' +
      '<td class="n" title="Inscrito el ' + (r.fecha ? fechaES(r.fecha) : '—') + '">' + (r.year || '—') + '</td>' +
      '<td class="n">' + fmtLeg(r.ha) + '</td>' +
      '<td class="n">' + fmt(r.prev) + '</td>' +
      '<td class="n">' + fmt(r.ret) + '</td>' +
      '<td class="n">' + fmt(r.disp) + '</td>' +
      '<td>' + chip(r) + '</td>' +
      '<td>' + link + '</td></tr>';
  }

  // Reconciliación por clave: las filas que siguen en la página conservan su nodo (y su
  // layout); solo se crean las nuevas y se mueven o quitan las que cambian. Una fila
  // depende solo de su proyecto, nunca de los filtros, así que reutilizarla es seguro.
  // Las filas que salen se guardan en una caché acotada: al volver a una provincia o a
  // una página anterior se reutilizan sin analizar HTML.
  var ROW_CACHE_MAX = 300;
  var rowCache = new Map();
  function cacheRow(tr) {
    rowCache.delete(tr.dataset.i);
    rowCache.set(tr.dataset.i, tr);
    if (rowCache.size > ROW_CACHE_MAX) rowCache.delete(rowCache.keys().next().value);
  }

  function patchRows(slice) {
    var tb = el.tbody, have = {}, node;
    tb._html = null;
    for (node = tb.firstElementChild; node; node = node.nextElementSibling) {
      if (node.dataset.i) have[node.dataset.i] = node;
    }
    var missing = [];
    slice.forEach(function (r) {
      if (have[r.i]) return;
      var cached = rowCache.get(String(r.i));
      if (cached) { have[r.i] = cached; rowCache.delete(String(r.i)); } else missing.push(r);
    });
    if (missing.length) {
      var tpl = document.createElement('template');
      tpl.innerHTML = missing.map(rowHTML).join('');
      Array.prototype.forEach.call(tpl.content.children, function (tr) { have[tr.dataset.i] = tr; });
    }
    node = tb.firstElementChild;
    slice.forEach(function (r) {
      var want = have[r.i];
      if (node === want) node = node.nextElementSibling;
      else tb.insertBefore(want, node);
    });
    // Lo que queda detrás de la última fila buscada sobra: se quita de una sola vez
    // (nodo a nodo costaba ~4 ms por clic) y las filas van a la caché.
    if (node) {
      for (var n = node; n; n = n.nextElementSibling) if (n.dataset.i) cacheRow(n);
      var range = document.createRange();
      range.setStartBefore(node);
      range.setEndAfter(tb.lastChild);
      range.deleteContents();
    }
  }

  // Sombras de la tabla: a la derecha mientras quede contenido por ver y junto a la
  // columna fija cuando ya se ha desplazado. Así se sabe que hay «Cesión» y «Ficha».
  var shadowQueued = false;
  function updateTableShadows() {
    shadowQueued = false;
    var sc = el.tableScroll, max = sc.scrollWidth - sc.clientWidth;
    el.tableWrap.classList.toggle('more-right', sc.scrollLeft < max - 1);
    el.tableWrap.classList.toggle('scrolled', sc.scrollLeft > 0);
  }
  el.tableScroll.addEventListener('scroll', function () {
    if (!shadowQueued) { shadowQueued = true; requestAnimationFrame(updateTableShadows); }
  }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(updateTableShadows).observe(el.tableScroll);

  function renderTable() {
    var mobile = MOBILE.matches, promView = S.tabla === 'prom';
    show(el.ptableWrap, promView && !mobile);
    show(el.pcards, promView && mobile);
    show(el.conc, promView);
    if (!promView) { show(el.gbar, false); show(el.gnote, false); show(el.thaNote, false); }
    if (promView) {
      show(el.tableWrap, false); show(el.cards, false); el.csv.hidden = true;
      renderPromTable(mobile);
      return;
    }
    renderHead();
    var list = sortedList();
    var n = list.length, pages = Math.max(1, Math.ceil(n / PAGE));
    S.page = Math.min(Math.max(S.page, 0), pages - 1);
    var start = S.page * PAGE, slice = list.slice(start, start + PAGE);
    setHTML(el.tcount, '');  // el recuento de proyectos ya está en el estado de los filtros, justo encima
    el.csv.hidden = !S.list || dlOff;
    // Por debajo de 700 px, tarjetas con los mismos datos, orden y paginación.
    show(el.tableWrap, !mobile);
    show(el.cards, mobile);
    var none = S.list === 'mine' && !FAV.size ? 'Tu lista está vacía: pulsa la estrella de un proyecto para añadirlo.' : 'Ningún proyecto cumple los filtros.';
    if (mobile) setHTML(el.cards, n ? slice.map(cardHTML).join('') : '<li class="empty">' + none + '</li>');
    else if (!n) setHTML(el.tbody, '<tr><td class="empty" colspan="' + COLS.length + '">' + none + '</td></tr>');
    else patchRows(slice);
    syncStars(mobile ? el.cards : el.tbody);
    renderPager(n, start, slice.length, pages);
  }
  function renderPager(n, start, len, pages) {
    if (pages <= 1) { setHTML(el.pager, n ? '<span>' + fmt(n) + ' de ' + fmt(n) + '</span>' : ''); return; }
    setHTML(el.pager,
      '<span>' + fmt(start + 1) + '–' + fmt(start + len) + ' de ' + fmt(n) + '</span>' +
      '<button type="button" data-p="prev"' + (S.page === 0 ? ' disabled' : '') + '>← Anterior</button>' +
      '<span>Página ' + (S.page + 1) + ' de ' + pages + '</span>' +
      '<button type="button" data-p="next"' + (S.page >= pages - 1 ? ' disabled' : '') + '>Siguiente →</button>');
  }
  el.pager.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-p]');
    if (!b || b.disabled) return;
    S.page += b.dataset.p === 'next' ? 1 : -1;
    renderTable();
    document.getElementById('tabla').scrollIntoView({ block: 'start' });
    var nb = el.pager.querySelector('button[data-p="' + b.dataset.p + '"]:not([disabled])');
    if (nb) nb.focus();
  });

  // ---------------------------------------------------------------- filtros
  // Los campos de texto esperan a que se deje de teclear: «10000» son 5 eventos y un solo render.
  el.q.addEventListener('input', debounce(function () {
    S.q = el.q.value.trim();
    S.qTokens = qTokensOf(S.q);
    S.page = 0; render();
  }, DEBOUNCE_MS));
  el.ccaa.addEventListener('change', function () {
    S.ccaa = el.ccaa.value;
    if (S.prov && S.ccaa && PROV[S.prov].ccaa !== S.ccaa) S.prov = '';
    fillProvSelect();
    S.page = 0; render();
  });
  el.prov.addEventListener('change', function () { S.prov = el.prov.value; S.page = 0; render(); });
  el.ces.addEventListener('change', function () { S.ces = el.ces.value; S.page = 0; render(); });
  el.tipo.addEventListener('change', function () { S.tipo = el.tipo.value; S.page = 0; render(); });
  el.y0.addEventListener('change', function () {
    S.y0 = +el.y0.value;
    if (S.y0 > S.y1) { S.y1 = S.y0; el.y1.value = S.y1; }
    S.page = 0; render();
  });
  el.y1.addEventListener('change', function () {
    S.y1 = +el.y1.value;
    if (S.y1 < S.y0) { S.y0 = S.y1; el.y0.value = S.y0; }
    S.page = 0; render();
  });
  function numInput(input, key) {
    var apply = debounce(function () {
      var v = parseNumES(input.value);
      S[key] = isFinite(v) && v > 0 ? v : 0;
      S.page = 0; render();
    }, DEBOUNCE_MS);
    input.addEventListener('input', function () {
      // La marca de valor inválido es inmediata; el render espera al debounce.
      if (isFinite(parseNumES(input.value))) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid', 'true');
      apply();
    });
  }
  numInput(el.disp, 'dmin');
  // Atajos de tamaño de lote: rellenan «Disponibles mín.» como si se hubiera tecleado.
  var lotButtons = Array.prototype.slice.call(document.querySelectorAll('#f-lots button'));
  lotButtons.forEach(function (b) {
    b.addEventListener('click', function () {
      var v = +b.dataset.v;
      el.disp.value = S.dmin === v ? '' : fmt(v);
      el.disp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  function renderLots() {
    lotButtons.forEach(function (b) { b.setAttribute('aria-pressed', String(S.dmin === +b.dataset.v)); });
  }
  numInput(el.ha, 'hamin');

  // Municipio: búsqueda con la lista de municipios con proyectos, sincronizada con el mapa.
  // La lista (unos 460) se rellena la primera vez que se usa el campo.
  var muniByLabel = null;
  function muniIndex() {
    if (!muniByLabel) {
      muniByLabel = {};
      Object.keys(MUNI).forEach(function (c) { muniByLabel[fold(muniLabel(c))] = c; });
      groupList.forEach(function (g) { if (g.multi) muniByLabel[fold(muniLabel(g.key))] = g.key; });
    }
    return muniByLabel;
  }
  el.muni.addEventListener('focus', function () {
    if (el.muniList.options.length) return;
    var frag = document.createDocumentFragment();
    Object.keys(MUNI).map(muniLabel).sort(collator.compare).forEach(function (t) { frag.appendChild(opt(t, t)); });
    el.muniList.appendChild(frag);
  });
  // Vale el texto de la lista o un nombre oficial que sea de un solo municipio (sin tildes ni mayúsculas).
  function resolveMuni(text) {
    var t = fold(text.trim());
    if (!t) return '';
    var idx = muniIndex();
    if (own(idx, t)) return idx[t];  // own(): lo tecleado puede ser «constructor» o «__proto__»
    var hits = Object.keys(MUNI).filter(function (c) { return fold(MUNI[c][0]) === t; });
    return hits.length === 1 ? hits[0] : null;
  }
  el.muni.addEventListener('input', function () {
    var v = el.muni.value.trim();
    if (!v) { el.muni.removeAttribute('aria-invalid'); if (S.muni) setMuni(''); return; }
    var idx = muniIndex(), key = own(idx, fold(v)) ? idx[fold(v)] : '';  // elegido de la lista: se aplica en el acto
    if (key && key !== S.muni) setMuni(key);
  });
  el.muni.addEventListener('change', function () {
    var key = resolveMuni(el.muni.value);
    if (key === null) { el.muni.setAttribute('aria-invalid', 'true'); return; }
    if (key !== S.muni) setMuni(key);
    else { el.muni.removeAttribute('aria-invalid'); if (key) el.muni.value = muniLabel(key); }
  });

  el.clear.addEventListener('click', function () {
    S.q = ''; S.qTokens = []; S.ccaa = ''; S.prov = ''; S.ces = ''; S.tipo = ''; el.tipo.value = '';
    warnings = [];
    S.y0 = YMIN; S.y1 = YMAX; S.dmin = 0; S.hamin = 0; S.page = 0;
    S.muni = ''; el.muni.value = ''; el.muni.removeAttribute('aria-invalid');
    S.prom = -1; S.grupo = -1; S.list = ''; SHARED = new Set(); refreshSheet(); renderFavUI(); renderNotice();
    el.q.value = ''; el.ccaa.value = ''; el.ces.value = ''; el.disp.value = ''; el.ha.value = '';
    el.disp.removeAttribute('aria-invalid'); el.ha.removeAttribute('aria-invalid');
    el.y0.value = YMIN; el.y1.value = YMAX;
    fillProvSelect(); el.prov.value = '';
    render();
  });

  // ---------------------------------------------------------------- mi lista (favoritos)
  // Se guarda en localStorage del navegador; si no se puede (modo privado, bloqueo), funciona
  // solo en memoria. Los códigos se validan contra los del corte: los desconocidos se ignoran.
  var BYPA = {};
  rows.forEach(function (r) { BYPA[r.pa] = r; });
  var LIST_MAX = 80;  // códigos que caben en un enlace compartido
  var FAV_KEY = 'visor-absorcion-co2:mi-lista';
  var FAV = new Set(), SHARED = new Set();
  var favIgnored = 0, favMemoryOnly = false;
  (function loadFav() {
    var raw = null, list = null;
    try { raw = window.localStorage.getItem(FAV_KEY); } catch (e) { favMemoryOnly = true; }
    if (!raw) return;
    try { list = JSON.parse(raw); } catch (e) { list = null; }
    if (!Array.isArray(list)) return;
    list.forEach(function (c) { if (typeof c === 'string' && own(BYPA, c)) FAV.add(c); else favIgnored++; });
  })();
  function saveFav() {
    try { window.localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(FAV))); }
    catch (e) { if (!favMemoryOnly) { favMemoryOnly = true; renderNotice(); } }
  }
  function toggleFav(pa) {
    if (FAV.has(pa)) FAV.delete(pa); else FAV.add(pa);
    saveFav();
    renderFavUI();
    if (S.list === 'mine') render();  // la tabla recoloca la página si sobra
    else if (S.list === 'shared') renderNotice();
  }
  function starHTML(r) {
    return '<button type="button" class="star" data-pa="' + esc(r.pa) + '" aria-pressed="false" aria-label="Mi lista: ' + esc(r.nombre) + '" title="Mi lista">' +
      '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.6 1.9 4 4.4.5-3.3 3 .9 4.3L8 11.2l-3.9 2.2.9-4.3-3.3-3 4.4-.5z"/></svg></button>';
  }
  function syncStars(root) {
    Array.prototype.forEach.call(root.querySelectorAll('button.star[data-pa]'), function (b) {
      var on = FAV.has(b.dataset.pa);
      if (b._on !== on) { b._on = on; b.setAttribute('aria-pressed', String(on)); }
    });
  }
  function renderFavUI() {
    setText(el.mineN, String(FAV.size));
    el.mine.setAttribute('aria-pressed', String(S.list === 'mine'));
    syncStars(el.tbody); syncStars(el.cards); syncStars(el.sheet);
    if (S.list === 'mine') renderStatus(cache.list);  // el chip lleva el recuento
  }
  el.mine.addEventListener('click', function () {
    S.list = S.list === 'mine' ? '' : 'mine';
    SHARED = new Set();
    S.page = 0;
    render(); renderFavUI(); renderNotice();
  });
  function leaveList() { S.list = ''; SHARED = new Set(); renderFavUI(); renderNotice(); }
  // Estrellas y apertura de la ficha, en la tabla y en las tarjetas.
  function onListClick(e) {
    var star = e.target.closest('button.star');
    if (star) { toggleFav(star.dataset.pa); return; }
    if (e.target.closest('a')) return;
    var item = e.target.closest('[data-i]');
    if (!item || !item.dataset.i) return;
    // Quien selecciona texto de la fila no quiere abrir la ficha.
    if (!e.target.closest('button') && window.getSelection && String(window.getSelection())) return;
    openSheet(rows[+item.dataset.i], item.querySelector('button.nm'));
  }
  el.tbody.addEventListener('click', onListClick);
  el.cards.addEventListener('click', onListClick);

  // ---------------------------------------------------------------- tarjetas (móvil)
  var MOBILE = window.matchMedia('(max-width: 699.98px)');
  function onMedia(mq, fn) { if (mq.addEventListener) mq.addEventListener('change', fn); else mq.addListener(fn); }
  onMedia(MOBILE, function () { renderTable(); });
  function cardHTML(r) {
    return r._card || (r._card = '<li class="card" data-i="' + r.i + '">' +
      '<div class="card-top"><h3 class="card-nm"><button type="button" class="nm" data-pa="' + esc(r.pa) + '">' + esc(r.nombre) + '</button></h3>' + starHTML(r) + '</div>' +
      '<p class="card-prom">' + esc(r.prom) + '</p>' +
      '<p class="card-meta">' + esc(PROV[r.prov].name) + ' · ' + (r.year || 'sin fecha') + '</p>' +
      '<div class="card-chips"><span class="chip q">' + fmtLeg(r.ha) + ' ha</span><span class="chip q">' + fmt(r.disp) + ' t disponibles</span>' + chip(r) + '</div></li>');
  }

  // ---------------------------------------------------------------- ficha de proyecto
  // Escritorio (≥ 1100 px): panel fijo a la derecha, no modal (la tabla sigue a mano y otra fila
  // cambia la ficha). Por debajo: hoja inferior modal, casi a pantalla completa, que se cierra
  // deslizándola hacia abajo.
  var DESK = window.matchMedia('(min-width: 1100px)');
  var sheet = { r: null, origin: null };
  el.hTable.setAttribute('tabindex', '-1');
  function setModal() {
    var modal = !!sheet.r && !DESK.matches;
    el.sheet.setAttribute('aria-modal', String(modal));
    el.sheetBg.hidden = !modal;
    document.documentElement.classList.toggle('sheet-lock', modal);
  }
  onMedia(DESK, setModal);
  function openSheet(r, origin) {
    if (!r) return;
    sheet.r = r; sheet.origin = origin || null;
    renderSheet();
    el.sheet.hidden = false;
    el.sheet.style.transform = '';
    setModal();
    el.sheet.scrollTop = 0;
    el.sheet.focus({ preventScroll: true });
    syncURL();
  }
  function closeSheet() {
    if (!sheet.r) return;
    var pa = sheet.r.pa, origin = sheet.origin;
    sheet.r = null; sheet.origin = null;
    el.sheet.hidden = true;
    setModal();
    syncURL();
    // El foco vuelve a la fila de origen; si ya no está (otra página u otros filtros), a la
    // fila del mismo proyecto si se ve, y si no, al título de la tabla.
    var back = origin && origin.isConnected && origin.offsetParent !== null ? origin
      : document.querySelector('#tbody button.nm[data-pa="' + pa + '"], #cards button.nm[data-pa="' + pa + '"]');
    (back && back.offsetParent !== null ? back : pageHeading()).focus();
  }
  function refreshSheet() { if (sheet.r) renderSheet(); }
  function pageHeading() {
    var h = document.querySelector('main > section:not([hidden]) h2');
    if (h && !h.hasAttribute('tabindex')) h.tabIndex = -1;
    return h || document.getElementById('contenido');
  }

  var SEGS = [['ret', 'Retiradas', 'compensadas, canceladas o traspasadas'], ['disp', 'Disponibles', 'se pueden usar hoy'],
    ['bolsa', 'Bolsa de garantía', 'reserva del registro'], ['rest', 'Resto de la prevista', 'aún no disponible']];
  function creditsHTML(r) {
    var prev = r.prev, used = r.ret + r.disp + r.bolsa;
    var rest = Math.round((prev - used) * 100) / 100;
    var vals = { ret: r.ret, disp: r.disp, bolsa: r.bolsa, rest: rest };
    var fits = prev > 0 && rest >= 0;
    var html = '<h3 class="sh-h">Créditos <span class="u">(t CO₂)</span></h3>' +
      '<p class="sh-prev">Prevista en el periodo de permanencia: <b class="num">' + fmt(prev) + ' t</b></p>';
    if (fits) {
      html += '<div class="cb-bar" role="img" aria-label="' + esc('Reparto de la prevista: ' + SEGS.map(function (x) {
        return x[1].toLowerCase() + ' ' + pct(vals[x[0]], prev);
      }).join(', ')) + '">' + SEGS.map(function (x) {
        var v = vals[x[0]];
        return v > 0 ? '<i class="cb-' + x[0] + '" style="flex-grow:' + v + '"></i>' : '';
      }).join('') + '</div>';
    } else {
      html += '<p class="sh-warn" role="note">' + (prev > 0 ? 'Las cifras del registro no suman la prevista: retiradas + disponibles + bolsa (' + fmt(used) + ' t) superan la prevista. Se muestran tal cual, sin barra.'
        : 'El registro no da absorción prevista para este proyecto.') + '</p>';
    }
    html += '<dl class="cb-legend">' + SEGS.map(function (x) {
      if (x[0] === 'rest' && !fits) return '';
      return '<div><dt><i class="cb-' + x[0] + '" aria-hidden="true"></i><span>' + x[1] + ' <small>' + x[2] + '</small></span></dt>' +
        '<dd><span class="num">' + fmt(vals[x[0]]) + ' t</span><small class="num">' + (prev > 0 ? pct(vals[x[0]], prev) : '–') + '</small></dd></div>';
    }).join('') + '</dl>';
    if (r.iniCode) {
      html += '<p class="sh-ini">Disponibles al inicio' + (r.tIni !== null ? ': <b class="num">' + fmt(r.tIni) + ' t</b>, según' : ':') +
        ' el código de su serie <span class="code">' + esc(r.iniCode) + '</span>' +
        (r.tIni !== null && r.tIni !== Math.round(r.ret + r.disp)
          ? '. <span class="sh-off">No coincide con retiradas + disponibles (' + fmt(r.ret + r.disp) + ' t); se muestra tal como viene en el registro.</span>' : '') + '</p>';
    }
    return html;
  }
  function factRow(dt, dd) { return '<div><dt>' + dt + '</dt><dd>' + dd + '</dd></div>'; }
  function renderSheet() {
    var r = sheet.r, p = PROV[r.prov], promOn = S.prom === r.promIdx;
    var nProm = 0;
    if (promOn) rows.forEach(function (x) { if (x.promIdx === r.promIdx) nProm++; });
    el.sheet.setAttribute('aria-label', 'Ficha del proyecto: ' + r.nombre);
    var link = r.url
      ? '<a class="pdf" href="' + esc(r.url) + '" target="_blank" rel="noopener">Ficha en el registro del MITECO (PDF) <span aria-hidden="true">↗</span></a>'
      : '<span class="sh-none">Sin ficha en el registro</span>';
    el.sheet.innerHTML =
      '<div class="sh-grab" aria-hidden="true"><span></span></div>' +
      '<div class="sh-top"><span class="sh-kicker">Ficha del proyecto</span>' + starHTML(r) +
        '<button type="button" class="sh-close" data-sh="close" aria-label="Cerrar ficha"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m3 3 8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>' +
      '<h2 class="sh-title">' + esc(r.nombre) + '</h2>' +
      '<p class="sh-code"><span class="code">' + esc(r.pa) + '</span>' + chip(r) + '</p>' +
      '<dl class="sh-facts">' +
        factRow('Promotor', '<button type="button" class="sh-prom" data-sh="prom" aria-pressed="' + promOn + '">' + esc(r.prom) + '</button>' +
          '<small class="sh-prom-msg">' + (promOn ? 'Filtro activo: ' + fmt(nProm) + (nProm === 1 ? ' proyecto' : ' proyectos') + ' de este promotor. Vuelve a pulsar o usa su chip para quitarlo.'
            : 'Pulsa para ver solo sus proyectos.') + '</small>') +
        factRow('Municipio', esc(r.loc || '—') + '<small>' + (r.ines.length ? 'En el mapa municipal (aprox.): ' + esc(r.muniName) : 'Sin ubicar a municipio') + '</small>') +
        factRow('Provincia', esc(p.name) + '<small>' + esc(r.ccaa) + '</small>') +
        factRow('Inscripción', (r.fecha ? fechaES(r.fecha) : 'Sin fecha')) +
        factRow('Permanencia', r.periodo ? fmt(r.periodo) + ' años' : '—') +
        factRow('Superficie', '<span class="num">' + fmtLeg(r.ha) + '</span> ha') +
      '</dl>' +
      '<section class="sh-sec" aria-label="Créditos">' + creditsHTML(r) + '</section>' +
      '<section class="sh-sec"><h3 class="sh-h">Descripción</h3><p class="sh-text">' + (r.desc ? esc(r.desc) : '<span class="sh-none">Sin descripción en el registro</span>') + '</p></section>' +
      '<section class="sh-sec"><h3 class="sh-h">Observaciones</h3><p class="sh-text">' + (r.obs ? esc(r.obs) : '<span class="sh-none">Sin observaciones</span>') + '</p></section>' +
      '<p class="sh-link">' + link + '</p>';
    syncStars(el.sheet);
  }
  el.sheet.addEventListener('click', function (e) {
    if (!sheet.r) return;
    if (e.target.closest('[data-sh="close"]')) { closeSheet(); return; }
    if (e.target.closest('button.star')) { toggleFav(sheet.r.pa); return; }
    if (e.target.closest('[data-sh="prom"]')) {
      // Filtro exacto por la clave del promotor (no el buscador de texto, que es por subcadena).
      S.prom = S.prom === sheet.r.promIdx ? -1 : sheet.r.promIdx;
      S.page = 0;
      if (S.pag === 'promotores') setPag('proyectos', { push: true, quiet: true });
      render();
      renderSheet();
      var b = el.sheet.querySelector('[data-sh="prom"]');
      if (b) b.focus();
    }
  });
  el.sheetBg.addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (e) {
    if (!sheet.r) return;
    var modal = el.sheet.getAttribute('aria-modal') === 'true';
    if (e.key === 'Escape' || e.key === 'Esc') {
      // Fuera de la ficha (panel de escritorio), Esc en un campo de texto sigue siendo del campo.
      if (!modal && !el.sheet.contains(e.target) && e.target.matches && e.target.matches('input, select, textarea')) return;
      e.preventDefault();
      closeSheet();
      return;
    }
    if (e.key !== 'Tab' || !modal) return;
    // Hoja modal: el foco no sale de la ficha.
    var f = Array.prototype.filter.call(el.sheet.querySelectorAll('button, a[href]'), function (n) { return n.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || at === el.sheet || !el.sheet.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !el.sheet.contains(at))) { e.preventDefault(); first.focus(); }
  });
  // Hoja inferior: se arrastra hacia abajo desde el asa o la cabecera para cerrarla.
  var sd = null;
  el.sheet.addEventListener('pointerdown', function (e) {
    if (DESK.matches || !e.target.closest('.sh-grab, .sh-top') || e.target.closest('button, a')) return;
    sd = { id: e.pointerId, y: e.clientY, dy: 0 };
    el.sheet.setPointerCapture(e.pointerId);
    el.sheet.classList.add('dragging');
  });
  el.sheet.addEventListener('pointermove', function (e) {
    if (!sd || sd.id !== e.pointerId) return;
    sd.dy = Math.max(0, e.clientY - sd.y);
    el.sheet.style.transform = 'translateY(' + sd.dy + 'px)';
  });
  function endSheetDrag(e) {
    if (!sd || sd.id !== e.pointerId) return;
    var close = sd.dy > Math.min(140, el.sheet.offsetHeight * 0.25);
    sd = null;
    el.sheet.classList.remove('dragging');
    el.sheet.style.transform = '';
    if (close) closeSheet();
  }
  el.sheet.addEventListener('pointerup', endSheetDrag);
  el.sheet.addEventListener('pointercancel', endSheetDrag);

  function sheetNote() {
    var withIni = 0, match = 0, over = 0;
    rows.forEach(function (r) {
      if (r.tIni !== null) { withIni++; if (r.tIni === Math.round(r.ret + r.disp)) match++; }
      if (r.ret + r.disp + r.bolsa > r.prev) over++;
    });
    return 'Al pulsar un proyecto de la tabla (o de un círculo del mapa municipal) se abre su ficha, con un enlace propio (<code>#p=codigoPA</code>). ' +
      'La barra de créditos reparte la absorción prevista en retiradas, disponibles, bolsa de garantía y <b>resto de la prevista (aún no disponible)</b>, que es la diferencia: los cuatro tramos suman exactamente la prevista. ' +
      (over ? fmt(over) + ' proyectos tienen retiradas + disponibles + bolsa por encima de la prevista: su ficha muestra las cifras tal cual, sin barra, con un aviso. '
        : 'En este corte ningún proyecto tiene retiradas + disponibles + bolsa por encima de la prevista. ') +
      '«Disponibles al inicio» se lee del campo «Cód. t disponibles al inicio», que no da toneladas sino el código de la serie (p. ej. 2022-b254/00001-41625 son 41.625 t): ' +
      'su tamaño coincide con retiradas + disponibles en ' + fmt(match) + ' de ' + fmt(withIni) + ' proyectos; la ficha avisa en el que no.';
  }

  // ---------------------------------------------------------------- estado en la URL
  // Solo se escriben los parámetros que difieren del valor por defecto. Al cargar, cada uno se
  // valida: lo desconocido o fuera de rango se ignora y se avisa, sin romper la página.
  var CES_VALUES = ['ofertable', 'confirmar', 'S', 'N', '-'];
  // prom= lleva la clave exacta del promotor (mayúsculas, sin tildes ni puntuación). Los enlaces
  // antiguos, con el nombre tal cual, dan la misma clave y siguen funcionando.
  var PROM_BY_KEY = {};
  D.promotores.forEach(function (n, i) { PROM_BY_KEY[promKey(n)] = i; PROM_BY_KEY[D.promotor_keys[i]] = i; });
  var nfIn = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 6, useGrouping: 'always' });
  function inputNum(v) { return group(nfIn.format(v)); }  // como lo teclearía alguien: «1.000», «2,5»
  function numStr(v) { return String(+v.toFixed(6)); }
  function listIds() {
    var set = S.list === 'mine' ? FAV : S.list === 'shared' ? SHARED : null;
    return set && set.size && set.size <= LIST_MAX ? Array.from(set) : null;
  }
  function stateQuery() {
    var p = [];
    var add = function (k, v) { p.push(k + '=' + encodeURIComponent(v)); };
    if (S.q) add('q', S.q);
    if (S.ccaa) add('ccaa', S.ccaa);
    if (S.prov) add('prov', S.prov);
    if (S.muni) add('muni', S.muni);
    if (S.prom >= 0) add('prom', D.promotor_keys[S.prom]);
    if (S.grupo >= 0) add('grupo', GRP.list[S.grupo].id);
    if (S.ces) add('ces', S.ces);
    if (S.tipo) add('tipo', S.tipo);
    if (S.y0 !== YMIN) add('y0', S.y0);
    if (S.y1 !== YMAX) add('y1', S.y1);
    if (S.dmin > 0) add('dmin', numStr(S.dmin));
    if (S.hamin > 0) add('hmin', numStr(S.hamin));
    if (S.metric !== 'n') add('m', S.metric);
    if (S.view === 'muni') add('vista', 'municipios');
    if (S.sortK !== 'disp') add('orden', S.sortK);
    if (S.sortDir !== defaultDir(S.sortK)) add('dir', S.sortDir > 0 ? 'asc' : 'desc');
    if (S.pag !== 'resumen') add('pag', S.pag);
    if (S.agrupar) add('agrupar', '1');
    if (S.psK !== 'n') add('porden', S.psK);
    if (S.psDir !== pDefaultDir(S.psK)) add('pdir', S.psDir > 0 ? 'asc' : 'desc');
    if (S.gm !== 'n') add('graf', S.gm);
    if (S.cm !== 'prev') add('conc', S.cm);
    if (S.ct !== 'todos') add('tramo', S.ct);
    // Mi lista viaja como sus códigos (así el enlace muestra lo mismo en otro navegador). Con
    // más de 80 no cabe: queda «lista=mia», que solo vale en este navegador.
    var ids = listIds();
    if (ids) p.push('ids=' + ids.map(encodeURIComponent).join(','));
    else if (S.list === 'mine') add('lista', 'mia');
    return p.join('&');
  }
  var lastURL = null, pushNext = false;
  function syncURL() {
    var qs = stateQuery();
    renderPageLinks();
    var keep = location.hash && !/^#p=/.test(location.hash) ? location.hash : '';
    var url = location.pathname + (qs ? '?' + qs : '') + (sheet.r ? '#p=' + encodeURIComponent(sheet.r.pa) : keep);
    if (url === lastURL) return;
    lastURL = url;
    try {
      // Cambiar de página crea una entrada en el historial (Atrás vuelve a la anterior); lo demás la reemplaza.
      if (pushNext) history.pushState(null, '', url); else history.replaceState(history.state, '', url);
    } catch (e) { /* p. ej. dentro de un iframe aislado */ }
    pushNext = false;
  }
  // Ida y vuelta: lee la URL actual y deja S y los controles como los describe.
  var warnings = [], sharedUnknown = 0;
  function readURL() {
    var qp = new URLSearchParams(location.search), out = { view: 'prov', open: null, pag: null }, bad = [];
    var get = function (k) { var v = qp.get(k); return v === null ? null : v.trim(); };
    var v;
    if ((v = get('q'))) { S.q = v.slice(0, 200); S.qTokens = qTokensOf(S.q); el.q.value = S.q; }
    if ((v = get('ccaa')) !== null) { if (ccaaList.indexOf(v) >= 0) S.ccaa = v; else bad.push('ccaa'); }
    if ((v = get('prov')) !== null) {
      if (own(provWithData, v) && (!S.ccaa || PROV[v].ccaa === S.ccaa)) S.prov = v; else bad.push('prov');
    }
    if ((v = get('muni')) !== null) {
      var mp = v.slice(0, 2);
      if ((own(MUNI, v) || own(GROUPS, v)) && (!S.prov || mp === S.prov) && (!S.ccaa || PROV[mp].ccaa === S.ccaa)) S.muni = v; else bad.push('muni');
    }
    if ((v = get('prom')) !== null) { if (own(PROM_BY_KEY, promKey(v))) S.prom = PROM_BY_KEY[promKey(v)]; else bad.push('prom'); }
    if ((v = get('ces')) !== null) { if (CES_VALUES.indexOf(v) >= 0) S.ces = v; else bad.push('ces'); }
    if ((v = get('tipo')) !== null) { if (own(TIPO_N, v) && TIPO_N[v]) S.tipo = v; else bad.push('tipo'); }
    var y0 = get('y0'), y1 = get('y1');
    var yr = function (x) { return x !== null && /^\d{4}$/.test(x) && +x >= YMIN && +x <= YMAX ? +x : null; };
    var a0 = y0 === null ? YMIN : yr(y0), a1 = y1 === null ? YMAX : yr(y1);
    if (a0 === null || a1 === null || a0 > a1) { if (y0 !== null || y1 !== null) bad.push('y0/y1'); }
    else { S.y0 = a0; S.y1 = a1; }
    var pos = function (x) { return x !== null && /^\d+(\.\d+)?$/.test(x) && +x > 0 && isFinite(+x) ? +x : null; };
    if ((v = get('dmin')) !== null) { if (pos(v) !== null) S.dmin = pos(v); else bad.push('dmin'); }
    if ((v = get('hmin')) !== null) { if (pos(v) !== null) S.hamin = pos(v); else bad.push('hmin'); }
    if ((v = get('m')) !== null) { if (own(MET, v)) S.metric = v; else bad.push('m'); }
    if ((v = get('vista')) !== null) { if (v === 'municipios') out.view = 'muni'; else if (v !== 'provincias') bad.push('vista'); }
    var ok = get('orden');
    if (ok !== null) { if (COLS.some(function (c) { return c.k === ok && c.key; })) S.sortK = ok; else bad.push('orden'); }
    S.sortDir = defaultDir(S.sortK);
    if ((v = get('dir')) !== null) { if (v === 'asc' || v === 'desc') S.sortDir = v === 'asc' ? 1 : -1; else bad.push('dir'); }
    // agrupar y grupo solo existen con grupos.js; sin él, se ignoran como cualquier valor desconocido.
    if ((v = get('agrupar')) !== null) { if (GRP && v === '1') S.agrupar = true; else if (!(GRP && v === '0')) bad.push('agrupar'); }
    if ((v = get('grupo')) !== null) { if (GRP && own(GRP.byId, v)) S.grupo = GRP.byId[v]; else bad.push('grupo'); }
    if ((v = get('pag')) !== null) { if (own(PAGES, v)) out.pag = v; else bad.push('pag'); }
    // Enlaces de antes de las páginas: «tabla=promotores» abre la página de promotores.
    else if ((v = get('tabla')) !== null) { if (v === 'promotores' || v === 'proyectos') out.pag = v; else bad.push('tabla'); }
    if (!out.pag && /^#n-/.test(location.hash)) out.pag = 'metodo';
    var pk = get('porden');
    if (pk !== null) { if (PCOLS.some(function (c) { return c.k === pk; })) S.psK = pk; else bad.push('porden'); }
    S.psDir = pDefaultDir(S.psK);
    if ((v = get('pdir')) !== null) { if (v === 'asc' || v === 'desc') S.psDir = v === 'asc' ? 1 : -1; else bad.push('pdir'); }
    if ((v = get('graf')) !== null) { if (v === 'prev' || v === 'disp') S.gm = v; else if (v !== 'n') bad.push('graf'); }
    if ((v = get('conc')) !== null) { if (['prev', 'disp', 'ret'].indexOf(v) >= 0) S.cm = v; else bad.push('conc'); }
    if ((v = get('tramo')) !== null) { if (['10', '50', 'todos'].indexOf(v) >= 0) S.ct = v; else bad.push('tramo'); }
    if ((v = get('ids')) !== null) {
      var codes = [];
      v.split(',').forEach(function (c) { c = c.trim(); if (c && codes.indexOf(c) < 0) codes.push(c); });
      if (codes.length > LIST_MAX) warnings.push('El enlace trae una lista de ' + fmt(codes.length) + ' proyectos y el máximo es ' + LIST_MAX + ': no se muestra.');
      else {
        var valid = codes.filter(function (c) { return own(BYPA, c); });
        sharedUnknown = codes.length - valid.length;
        var same = valid.length > 0 && valid.length === FAV.size && valid.every(function (c) { return FAV.has(c); });
        if (same) S.list = 'mine';
        else if (valid.length) { S.list = 'shared'; SHARED = new Set(valid); }
        if (sharedUnknown) warnings.push(fmt(sharedUnknown) + (sharedUnknown === 1 ? ' código de la lista no existe' : ' códigos de la lista no existen') + ' en este corte del registro y ' + (sharedUnknown === 1 ? 'se ha ignorado.' : 'se han ignorado.'));
      }
    } else if (get('lista') === 'mia') S.list = 'mine';
    var hp = /^#p=([^&]*)/.exec(location.hash), pa = hp ? safeDecode(hp[1]) : get('p');
    if (pa) { if (own(BYPA, pa)) out.open = BYPA[pa]; else warnings.push('El proyecto «' + pa.slice(0, 40) + '» del enlace no está en este corte del registro.'); }
    if (bad.length) warnings.push('Se han ignorado valores no válidos del enlace (' + bad.join(', ') + ').');
    if (favIgnored) warnings.push(fmt(favIgnored) + (favIgnored === 1 ? ' proyecto guardado en Mi lista ya no está' : ' proyectos guardados en Mi lista ya no están') + ' en este corte y no se muestran.');
    // Controles sincronizados con el estado leído.
    el.ccaa.value = S.ccaa; fillProvSelect(); el.prov.value = S.prov;
    el.ces.value = S.ces; el.tipo.value = S.tipo; el.y0.value = S.y0; el.y1.value = S.y1;
    el.disp.value = S.dmin ? inputNum(S.dmin) : ''; el.ha.value = S.hamin ? inputNum(S.hamin) : '';
    el.muni.value = S.muni ? muniLabel(S.muni) : '';
    return out;
  }
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function onHash() {
    if (/^#n-/.test(location.hash)) { goNote(location.hash.slice(1)); return; }
    var hp = /^#p=([^&]*)/.exec(location.hash);
    if (hp) {
      var k = safeDecode(hp[1]), r = own(BYPA, k) ? BYPA[k] : null;
      if (r && r !== sheet.r) openSheet(r, document.activeElement);
    } else if (sheet.r) { lastURL = null; syncURL(); }  // un ancla de la página: la ficha sigue abierta
  }

  // Los avisos de lo ignorado al leer el enlace valen para la vista con la que se abrió: al cambiar
  // de página, quitar un filtro o limpiar, desaparecen. La lista compartida sigue (es un estado).
  function dropLinkWarnings() {
    if (!warnings.length) return;
    warnings = [];
    renderNotice();
  }
  // Aviso: lista compartida y lo que se ha ignorado al leer el enlace o Mi lista.
  function renderNotice() {
    var parts = [];
    if (S.list === 'shared') {
      var all = Array.from(SHARED).every(function (c) { return FAV.has(c); });
      parts.push('<p class="nt-list"><strong>Lista compartida (' + fmt(SHARED.size) + (SHARED.size === 1 ? ' proyecto' : ' proyectos') + ')</strong>' +
        '<span>Ves solo los proyectos del enlace.</span>' +
        (all ? '<span class="nt-ok">Ya están en Mi lista.</span>' : '<button type="button" class="btn-ghost" data-nt="save">Guardar en mi lista</button>') +
        '<button type="button" class="btn-ghost" data-nt="leave">Ver todos los proyectos</button></p>');
    }
    if (favMemoryOnly) parts.push('<p>Este navegador no deja guardar datos: Mi lista funciona mientras la página esté abierta.</p>');
    warnings.forEach(function (w) { parts.push('<p>' + esc(w) + '</p>'); });
    if (warnings.length) parts.push('<button type="button" class="nt-x" data-nt="dismiss" aria-label="Cerrar avisos">×</button>');
    setHTML(el.notice, parts.join(''));
    el.notice.hidden = !parts.length;
  }
  el.notice.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-nt]');
    if (!b) return;
    var act = b.dataset.nt;
    if (act === 'save') {
      var added = 0;
      SHARED.forEach(function (c) { if (!FAV.has(c)) { FAV.add(c); added++; } });
      saveFav(); renderFavUI(); renderNotice();
      flash('Añadidos a Mi lista: ' + fmt(added) + (added === 1 ? ' proyecto' : ' proyectos') + '.');
      el.mine.focus();
    } else if (act === 'leave') { leaveList(); S.page = 0; render(); el.q.focus(); }
    else if (act === 'dismiss') { warnings = []; renderNotice(); el.copy.focus(); }
  });

  // ---------------------------------------------------------------- copiar enlace
  var flashTimer = 0;
  function flash(msg) {
    clearTimeout(flashTimer);
    el.copyMsg.textContent = msg;
    flashTimer = setTimeout(function () { el.copyMsg.textContent = ''; }, 5000);
  }
  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea'), done = false;
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { done = document.execCommand('copy'); } catch (e) { done = false; }
      ta.remove();
      if (done) resolve(); else reject(new Error('copy'));
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return legacyCopy(text);
  }
  el.copy.addEventListener('click', function () {
    lastURL = null; syncURL();
    var url = location.href;
    var tooLong = S.list === 'mine' && FAV.size > LIST_MAX;
    var what = tooLong ? 'Enlace copiado, pero sin tu lista: tiene ' + fmt(FAV.size) + ' proyectos y el máximo para compartir es ' + LIST_MAX + '.'
      : listIds() ? 'Enlace copiado, con la lista de ' + fmt(listIds().length) + (listIds().length === 1 ? ' proyecto.' : ' proyectos.') : 'Enlace copiado.';
    copyText(url).then(function () {
      el.copyManual.hidden = true;
      el.copy.focus();
      flash(what);
    }, function () {
      el.copyUrl.value = url;
      el.copyManual.hidden = false;
      el.copyUrl.focus(); el.copyUrl.select();
      flash('No se ha podido copiar automáticamente: el enlace está seleccionado en el campo.');
    });
  });

  // ---------------------------------------------------------------- exportar CSV
  // UTF-8 con BOM y «;» para que Excel en español lo abra con tildes y columnas. Sin contacto.
  // Celda que empieza por = + - @ tabulador o CR (o sus formas de ancho completo ＝＋－＠): Excel la
  // evaluaría como fórmula al abrir el CSV. Se antepone «'». Un número negativo («-3», «-3,5») se deja.
  var CSV_FORMULA = /^[=+\-@\t\r＝＋－＠]/, CSV_NEG = /^-\d+([.,]\d+)?$/;
  function csvCell(v) {
    var s = String(v);
    if (CSV_FORMULA.test(s) && !CSV_NEG.test(s)) s = "'" + s;
    return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  var CSV_FUENTE = 'Fuente: ' + D.meta.fuente + '. Datos de proyectos a ' + fechaES(D.meta.fecha_corte) +
    '. Elaboración propia; no es una publicación oficial.';
  function dec(v) { return String(v).replace('.', ','); }
  function cesText(r) { return r.ces === 'S' ? 'Sí' : r.ces === 'N' ? 'No' : 'Sin dato'; }
  // Dentro del visor de artifacts de claude.ai la página no puede descargar con un enlace: el archivo
  // se ofrece con la capacidad «downloads» (el visor pide confirmación). Fuera de ese visor (Vercel,
  // file://) no hay window.claude y se descarga con un enlace, como siempre.
  var inArtifact = !!(window.claude && typeof window.claude.use === 'function');
  var dlNS = null, dlP = null, dlOff = false;
  if (inArtifact) {
    dlP = window.claude.use('downloads').then(function (ns) {
      dlNS = ns;
      if (!ns) { dlOff = true; el.csv.hidden = true; }  // este visor no deja guardar archivos: sin botón
      return ns;
    }, function () { dlOff = true; el.csv.hidden = true; return null; });
  }
  function csvFlash(n) { flash('CSV descargado: ' + fmt(n) + (n === 1 ? ' proyecto.' : ' proyectos.')); }
  function saveInArtifact(ns, name, csv, n) {
    ns.save({ filename: name, data: csv }).then(function () { csvFlash(n); }, function (e) {
      var c = e && e.code;
      flash(c === 'declined' ? 'Descarga cancelada.'
        : c === 'rate_limited' ? 'Ya hay una descarga esperando confirmación.'
        : c === 'host_unavailable' ? 'Esta app no puede guardar archivos: abre el visor en un navegador o en un ordenador.'
        : 'No se ha podido descargar el CSV en este visor.');
    });
  }
  el.csv.addEventListener('click', function () {
    var list = sortedList();
    var head = ['codigoPA', 'proyecto', 'promotor', 'provincia', 'municipio', 'año', 'ha', 'prevista', 'retirada', 'disponible', 'cesión', 'enlace_pdf'];
    var lines = [head].concat(list.map(function (r) {
      return [r.pa, r.nombre, r.prom, PROV[r.prov].name, r.loc, r.year || '', dec(r.ha), dec(r.prev), dec(r.ret), dec(r.disp), cesText(r), r.url || ''];
    }));
    // Al final, tras una línea en blanco, la fuente y la fecha de corte (H15): quien reutilice el CSV
    // conserva la atribución y la advertencia de que no es oficial.
    lines.push([], [CSV_FUENTE]);
    var csv = '﻿' + lines.map(function (l) { return l.map(csvCell).join(';'); }).join('\r\n') + '\r\n';
    var name = (S.list === 'shared' ? 'lista-compartida' : 'mi-lista') + '-absorcion-co2-' + D.meta.fecha_corte + '.csv';
    if (inArtifact) {
      // save() en el mismo clic si la capacidad ya respondió; si no, en cuanto responda.
      if (dlNS) saveInArtifact(dlNS, name, csv, list.length);
      else dlP.then(function (ns) { if (ns) saveInArtifact(ns, name, csv, list.length); else flash('No se ha podido descargar el CSV en este visor.'); });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
    csvFlash(list.length);
  });

  // ---------------------------------------------------------------- vista de promotores
  // Clave exacta, la misma que prep.py: mayúsculas, sin tildes, sin puntuación, espacios colapsados.
  function promKey(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase()
      .replace(/[^\p{L}\p{N}\s]|_/gu, '').replace(/\s+/g, ' ').trim();
  }
  // t/ha = prevista ÷ superficie. Atípico: por encima del percentil 95 de la t/ha de los proyectos
  // del corte (todos, sin filtros: el umbral no cambia al filtrar). No se corrige ni se excluye
  // nada; solo se marca para contrastarlo.
  var THA_TXT = 'Dato tal como figura en el registro; conviene contrastarlo';
  var THA_BASE = rows.filter(function (r) { return r.ha > 0; });
  var THA_P95 = (function () {
    var v = THA_BASE.map(function (r) { return r.prev / r.ha; }).sort(function (a, b) { return a - b; });
    return v.length ? quantile(v, 0.95) : Infinity;
  })();
  var THA_ICON = '<svg class="atip-ico" width="14" height="14" viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path d="M9 1.8 17 15.6H1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 7v4M9 13.2v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function tha(a) { return a.ha > 0 ? a.prev / a.ha : null; }
  function thaAtip(a) { var v = tha(a); return v !== null && v > THA_P95; }
  function thaHTML(a) {
    var v = tha(a);
    if (v === null) return '—';
    if (v <= THA_P95) return fmtLeg(v);
    var t = esc(THA_TXT + '. Supera ' + fmt(THA_P95) + ' t/ha, el percentil 95 de los proyectos del registro.');
    return '<span class="atip" title="' + t + '">' + THA_ICON + fmtLeg(v) + '<span class="sr-only"> (valor atípico: ' + esc(THA_TXT.charAt(0).toLowerCase() + THA_TXT.slice(1)) + ')</span></span>';
  }
  var OFERT_TIP = 'Habilitado para ceder según el registro. No implica que esté a la venta ni a qué precio.';
  var PCOLS = [
    { k: 'name', label: 'Promotor', text: true, key: function (a) { return a.name; } },
    { k: 'n', label: 'Proyectos', key: function (a) { return a.n; } },
    { k: 'ha', label: '<span class="u">ha</span>', key: function (a) { return a.ha; } },
    { k: 'prev', label: 'Prevista <span class="u">t</span>', key: function (a) { return a.prev; } },
    { k: 'tha', label: '<span class="u">t/ha</span>', tip: 'Prevista ÷ superficie. Con ' + THA_ICON + ', más de ' + fmt(THA_P95) + ' t/ha (percentil 95 de los proyectos): ' + THA_TXT.toLowerCase() + '.',
      key: function (a) { var v = tha(a); return v === null ? -1 : v; } },
    { k: 'ret', label: 'Retirada <span class="u">t</span>', key: function (a) { return a.ret; } },
    { k: 'disp', label: 'Disponible <span class="u">t</span>', key: function (a) { return a.disp; } },
    { k: 'ofert', label: 'Cedible con saldo <span class="u">t</span>', tip: OFERT_TIP, key: function (a) { return a.ofert; } },
    { k: 'nprov', label: 'Provincias', key: function (a) { return a.nprov; } },
    { k: 'years', label: 'Años', key: function (a) { return a.y0 === Infinity ? -1 : a.y0 * 10000 + a.y1; } }
  ];
  function pDefaultDir(k) { return k === 'name' ? 1 : -1; }
  // Grupos empresariales: SOLO los de grupos.js (generado desde data/grupos.csv, aprobado por una
  // persona). No están en el registro del MITECO ni se deducen del nombre. Sin ese archivo, GRP es
  // null y la página no muestra nada de agrupación.
  var GRP = (function () {
    var src = window.VISOR_GRUPOS;
    if (!src || !src.grupos || !src.grupos.length) return null;
    var byKey = {}, list = [], of = {}, byId = {}, rel = {};
    D.promotor_keys.forEach(function (k, i) { byKey[k] = i; });
    src.grupos.forEach(function (g) {
      var members = g.claves.map(function (k) { return byKey[k]; })
        .filter(function (i) { return i !== undefined && of[i] === undefined; });
      if (!members.length || byId[g.id] !== undefined) return;
      members.forEach(function (i) {
        of[i] = list.length;
        // «propia»: el grupo es el promotor; «desarrollado_para»: lo desarrolla el grupo para otro promotor.
        rel[i] = (g.relacion && g.relacion[D.promotor_keys[i]]) === 'desarrollado_para' ? 'dp' : 'propia';
      });
      byId[g.id] = list.length;
      list.push({ id: g.id, name: g.nombre, fuente: g.fuente, criterio: g.criterio || '', members: members,
        nDp: members.filter(function (i) { return rel[i] === 'dp'; }).length });
    });
    return list.length ? { list: list, of: of, byId: byId, rel: rel } : null;
  })();
  var REL_TXT = { propia: 'propia', dp: 'desarrollado para' };
  // Aviso de autoría: la agrupación no es un dato del MITECO.
  function grpAviso(g) {
    return 'Agrupación elaborada por el autor del visor; no es un dato del MITECO. Criterio: ' + g.criterio + '.';
  }
  if (GRP) setText(el.gnote, GRP.list.length === 1 ? grpAviso(GRP.list[0])
    : 'Agrupaciones elaboradas por el autor del visor; no son un dato del MITECO. Criterios: ' +
      GRP.list.map(function (g) { return g.name + ', ' + g.criterio; }).join('; ') + '.');
  var gOpen = {};  // grupos desplegados en la tabla (no va a la URL)

  // Un registro por promotor con los proyectos filtrados (cache.list): suman lo mismo que los KPIs.
  var pcache = { list: null, out: null, sig: '', sorted: null };
  function newAgg(o) {
    o.n = 0; o.ha = 0; o.prev = 0; o.ret = 0; o.disp = 0; o.ofert = 0; o.provs = {}; o.y0 = Infinity; o.y1 = -Infinity;
    return o;
  }
  function finishAgg(a) {
    a.provList = Object.keys(a.provs).map(function (c) { return PROV[c].name; }).sort(collator.compare);
    a.nprov = a.provList.length;
  }
  function promRows() {
    var sig = S.agrupar && GRP ? 'g' : 's';
    if (pcache.list !== cache.list || pcache.grp !== sig) {
      var by = {}, out = [];
      cache.list.forEach(function (r) {
        var a = by[r.promIdx];
        if (!a) { a = by[r.promIdx] = newAgg({ idx: r.promIdx, name: D.promotores[r.promIdx] }); out.push(a); }
        a.n++; a.ha += r.ha; a.prev += r.prev; a.ret += r.ret; a.disp += r.disp;
        if (r.ofert) a.ofert += r.disp;
        a.provs[r.prov] = 1;
        if (r.year) { a.y0 = Math.min(a.y0, r.year); a.y1 = Math.max(a.y1, r.year); }
      });
      out.forEach(finishAgg);
      // Con «Agrupar», las sociedades de un grupo se suman en una fila; el resto, igual.
      if (sig === 'g') {
        var groups = {}, rest = [];
        out.forEach(function (a) {
          var gi = GRP.of[a.idx];
          if (gi === undefined) { rest.push(a); return; }
          var g = groups[gi];
          if (!g) { g = groups[gi] = newAgg({ gi: gi, name: GRP.list[gi].name, members: [], own: { n: 0, ofert: 0 }, dp: { n: 0, ofert: 0 } }); rest.push(g); }
          a.rel = GRP.rel[a.idx];
          g.members.push(a);
          var part = a.rel === 'dp' ? g.dp : g.own;  // lo desarrollado para terceros no cuenta como propio
          part.n += a.n; part.ofert += a.ofert;
          ['n', 'ha', 'prev', 'ret', 'disp', 'ofert'].forEach(function (k) { g[k] += a[k]; });
          for (var c in a.provs) g.provs[c] = 1;
          g.y0 = Math.min(g.y0, a.y0); g.y1 = Math.max(g.y1, a.y1);
        });
        Object.keys(groups).forEach(function (gi) {
          var g = groups[gi];
          finishAgg(g);
          g.members.sort(function (a, b) { return (a.rel === 'dp') - (b.rel === 'dp') || b.n - a.n || collator.compare(a.name, b.name); });
        });
        out = rest;
      }
      pcache = { list: cache.list, grp: sig, out: out, sig: '', sorted: null };
    }
    return pcache.out;
  }
  function promSorted() {
    var out = promRows(), sig = S.psK + ':' + S.psDir;
    if (pcache.sig !== sig) {
      var c = PCOLS.find(function (x) { return x.k === S.psK; });
      pcache.sorted = out.slice().sort(function (a, b) {
        var d = c.text ? collator.compare(a.name, b.name) : c.key(a) - c.key(b);
        return d * S.psDir || b.n - a.n || collator.compare(a.name, b.name);
      });
      pcache.sig = sig;
    }
    return pcache.sorted;
  }
  function yearSpan(a) { return a.y0 === Infinity ? '—' : a.y0 === a.y1 ? String(a.y0) : a.y0 + '–' + a.y1; }
  function provCell(a) {
    var list = esc(a.provList.join(', '));
    return '<span class="np" title="' + list + '">' + a.nprov + '<span class="sr-only">: ' + list + '</span></span>';
  }
  function promCells(a) {
    return '<td class="n">' + fmt(a.n) + '</td><td class="n">' + fmtLeg(a.ha) + '</td><td class="n">' + fmt(a.prev) + '</td>' +
      '<td class="n tha">' + thaHTML(a) + '</td>' +
      '<td class="n">' + fmt(a.ret) + '</td><td class="n">' + fmt(a.disp) + '</td><td class="n">' + fmt(a.ofert) + '</td>' +
      '<td class="n">' + provCell(a) + '</td><td class="n">' + yearSpan(a) + '</td>';
  }
  function socWord(n) { return fmt(n) + (n === 1 ? ' sociedad' : ' sociedades'); }
  function projWord(n) { return fmt(n) + (n === 1 ? ' proyecto' : ' proyectos'); }
  function grpBadge(a) {
    var t = esc(grpAviso(GRP.list[a.gi]));
    return '<span class="badge" title="' + t + '">grupo</span><span class="sr-only">. ' + t + '</span>';
  }
  // Solo si el grupo incluye sociedades desarrolladas para terceros.
  function grpSplit(a) {
    if (!a.dp.n && !a.members.some(function (m) { return m.rel === 'dp'; })) return '';
    return '<p class="g-split">propias: ' + projWord(a.own.n) + ', ' + fmt(a.own.ofert) + ' t cedibles · desarrolladas para terceros: ' +
      projWord(a.dp.n) + ', ' + fmt(a.dp.ofert) + ' t cedibles</p>';
  }
  function relTag(m) { return '<span class="rel rel-' + m.rel + '">' + REL_TXT[m.rel] + '</span>'; }
  function promRowHTML(a) {
    if (a.members) {
      var open = !!gOpen[a.gi], ids = a.members.map(function (m) { return 'gm-' + m.idx; }).join(' ');
      return '<tr class="grp" data-g="' + a.gi + '"><td class="proj"><div class="g-name"><button type="button" class="nm" data-g="' + a.gi + '" title="Ver los proyectos del grupo">' +
        esc(a.name) + '</button>' + grpBadge(a) + '</div>' +
        '<button type="button" class="g-tog" data-gt="' + a.gi + '" aria-expanded="' + open + '" aria-controls="' + ids + '">' +
        '<span class="arr" aria-hidden="true">' + (open ? '▾' : '▸') + '</span>' + socWord(a.members.length) + '</button>' + grpSplit(a) + '</td>' + promCells(a) + '</tr>' +
        a.members.map(function (m) {
          return '<tr class="gm" id="gm-' + m.idx + '" data-p="' + m.idx + '"' + (open ? '' : ' hidden') + '><td class="proj"><button type="button" class="nm" data-p="' + m.idx + '" title="Ver sus proyectos">' +
            '<span class="sr-only">Sociedad de ' + esc(a.name) + ': </span>' + esc(m.name) + '</button> ' + relTag(m) + '</td>' + promCells(m) + '</tr>';
        }).join('');
    }
    return '<tr data-p="' + a.idx + '"><td class="proj"><button type="button" class="nm" data-p="' + a.idx + '" title="Ver sus proyectos">' + esc(a.name) + '</button></td>' + promCells(a) + '</tr>';
  }
  function promCardHTML(a) {
    var grp = !!a.members, at = grp ? 'data-g="' + a.gi + '"' : 'data-p="' + a.idx + '"';
    return '<li class="card' + (grp ? ' grp' : '') + '" ' + at + '><div class="card-top"><h3 class="card-nm"><button type="button" class="nm" ' + at + '>' + esc(a.name) + '</button></h3>' +
      (grp ? grpBadge(a) : '') + '</div>' + (grp ? grpSplit(a) : '') +
      '<p class="card-meta">' + fmt(a.n) + (a.n === 1 ? ' proyecto' : ' proyectos') + ' · ' + a.nprov + (a.nprov === 1 ? ' provincia' : ' provincias') + ' · ' + yearSpan(a) + '</p>' +
      '<p class="card-prom">' + esc(a.provList.join(', ')) + '</p>' +
      '<div class="card-chips"><span class="chip q">' + fmtLeg(a.ha) + ' ha</span><span class="chip q">' + fmt(a.prev) + ' t previstas</span>' +
      '<span class="chip q tha' + (thaAtip(a) ? ' is-atip' : '') + '">' + thaHTML(a) + ' t/ha</span>' +
      '<span class="chip q">' + fmt(a.ret) + ' t retiradas</span><span class="chip q">' + fmt(a.disp) + ' t disponibles</span>' +
      '<span class="chip q" title="' + esc(OFERT_TIP) + '">' + fmt(a.ofert) + ' t cedibles<span class="sr-only"> (' + esc(OFERT_TIP) + ')</span></span></div>' +
      (thaAtip(a) ? '<p class="card-atip">' + THA_ICON + '<span>' + fmtLeg(tha(a)) + ' t/ha: ' + esc(THA_TXT.charAt(0).toLowerCase() + THA_TXT.slice(1)) + '.</span></p>' : '') +
      (grp ? '<details class="g-det"' + (gOpen[a.gi] ? ' open' : '') + ' data-gd="' + a.gi + '"><summary>' + socWord(a.members.length) + '</summary><ul>' +
        a.members.map(function (m) {
          return '<li><button type="button" class="nm" data-p="' + m.idx + '">' + esc(m.name) + '</button> ' + relTag(m) +
            '<span>' + fmt(m.n) + (m.n === 1 ? ' proyecto' : ' proyectos') + ' · ' + fmtLeg(m.ha) + ' ha · ' + fmt(m.prev) + ' t previstas · ' + thaHTML(m) + ' t/ha · ' +
            fmt(m.ret) + ' t retiradas · ' + fmt(m.disp) + ' t disponibles · ' + fmt(m.ofert) + ' t cedibles · ' + yearSpan(m) + '</span></li>';
        }).join('') + '</ul></details>' : '') + '</li>';
  }
  function renderPromHead() {
    setHTML(el.pthead, PCOLS.map(function (c) {
      var on = S.psK === c.k, cls = (c.text ? '' : 'n') + (c.tip ? ' has-tip' : '');
      // La explicación de la columna: al pasar el ratón o con el foco del teclado, y como descripción accesible.
      return '<th scope="col"' + (cls ? ' class="' + cls.trim() + '"' : '') + ' aria-sort="' + (on ? (S.psDir > 0 ? 'ascending' : 'descending') : 'none') + '">' +
        '<button type="button" data-pk="' + c.k + '"' + (c.tip ? ' aria-describedby="tip-' + c.k + '"' : '') + '>' +
        c.label + '<span class="arr" aria-hidden="true">' + (on ? (S.psDir > 0 ? '▲' : '▼') : '') + '</span></button>' +
        (c.tip ? '<span class="tip" role="tooltip" id="tip-' + c.k + '">' + c.tip + '</span>' : '') + '</th>';
    }).join(''));
  }
  function rowsWord(list) {
    var n = list.length, ng = list.filter(function (a) { return a.members; }).length;
    if (!ng) return fmt(n) + (n === 1 ? ' promotor' : ' promotores');
    var g1 = list.filter(function (a) { return a.members; })[0];
    if (ng === 1) return fmt(n) + (n === 1 ? ' fila' : ' filas') + ': ' + socWord(n - 1) + ' tal como constan en el registro y ' +
      esc(g1.name) + ' (' + socWord(g1.members.length) + '), el único conjunto que se agrupa';
    return fmt(n) + ' filas: ' + socWord(n - ng) + ' tal como constan en el registro y ' + fmt(ng) + ' grupos';
  }
  function renderPromTable(mobile) {
    var list = promSorted(), n = list.length, pages = Math.max(1, Math.ceil(n / PAGE));
    S.page = Math.min(Math.max(S.page, 0), pages - 1);
    var start = S.page * PAGE, slice = list.slice(start, start + PAGE);
    setHTML(el.tcount, rowsWord(list));  // los proyectos ya los cuenta el estado de los filtros
    setHTML(el.conc, concText(list));
    renderGBar();
    if (mobile) setHTML(el.pcards, n ? slice.map(promCardHTML).join('') : '<li class="empty">Ningún proyecto cumple los filtros.</li>');
    else {
      renderPromHead();
      setHTML(el.ptbody, n ? slice.map(promRowHTML).join('') : '<tr><td class="empty" colspan="' + PCOLS.length + '">Ningún proyecto cumple los filtros.</td></tr>');
      var t = { n: 0, ha: 0, prev: 0, ret: 0, disp: 0, ofert: 0 };
      list.forEach(function (a) { for (var k in t) t[k] += a[k]; });
      setHTML(el.ptfoot, n ? '<tr><th scope="row">Total · ' + rowsWord(list) + '</th>' +
        ['n', 'ha', 'prev', 'tha', 'ret', 'disp', 'ofert'].map(function (k) {
          return k === 'tha' ? '<td class="n tha" data-k="tha">' + thaHTML(t) + '</td>' : '<td class="n" data-k="' + k + '">' + fmt(t[k]) + '</td>';
        }).join('') +
        '<td></td><td></td></tr>' : '');
    }
    renderThaNote(list);
    renderPager(n, start, slice.length, pages);
  }
  // Bajo la tabla (y las tarjetas): cuántas filas llevan la marca de t/ha atípica y qué significa.
  function renderThaNote(list) {
    var k = list.filter(thaAtip).length, grp = list.some(function (a) { return a.members; });
    show(el.thaNote, k > 0);
    if (!k) return;
    setHTML(el.thaNote, THA_ICON + '<span>' + fmt(k) + (k === 1 ? (grp ? ' fila supera' : ' promotor supera') : (grp ? ' filas superan' : ' promotores superan')) + ' ' +
      fmt(THA_P95) + ' t/ha, el percentil 95 de los ' + fmt(THA_BASE.length) + ' proyectos del registro. ' + esc(THA_TXT) + '. <a href="#n-tha">Cómo se calcula</a></span>');
  }
  // Concentración con los proyectos filtrados. Son dos conjuntos distintos de diez: los que
  // tienen más proyectos y los que tienen más toneladas cedibles. Un grupo cuenta como uno.
  function concText(list) {
    var M = list.length;
    if (!M) return '';
    var top = function (k) {
      return list.slice().sort(function (a, b) { return b[k] - a[k]; }).slice(0, 10).reduce(function (s, a) { return s + a[k]; }, 0);
    };
    var tot = 0, totOf = 0, single = 0;
    list.forEach(function (a) { tot += a.n; totOf += a.ofert; if (a.n === 1) single++; });
    var grp = list.some(function (a) { return a.members; });
    var who = grp ? ' promotores o grupos' : ' promotores';
    var s = '';
    if (M > 10) {
      s += 'Los 10' + who + ' con más proyectos reúnen el ' + pct(top('n'), tot) + ' de los proyectos. ';
      s += totOf > 0 ? 'Los 10 con más toneladas cedibles reúnen el ' + pct(top('ofert'), totOf) + ' de ellas. '
        : 'Ninguno tiene toneladas cedibles con saldo. ';
    }
    return s + fmt(single) + ' de ' + fmt(M) + (M === 1 ? (grp ? ' promotor o grupo tiene' : ' promotor tiene') : who + ' tienen') + ' un solo proyecto.';
  }
  el.pthead.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-pk]');
    if (!b) return;
    var k = b.dataset.pk;
    if (S.psK === k) S.psDir = -S.psDir; else { S.psK = k; S.psDir = pDefaultDir(k); }
    S.page = 0;
    renderTable();
    var nb = el.pthead.querySelector('button[data-pk="' + k + '"]');
    if (nb) nb.focus();
    syncURL();
  });
  // Pulsar un promotor: filtro exacto por su clave; un grupo: filtro exacto por sus sociedades.
  // En los dos casos, vuelta a la tabla de proyectos con su chip.
  function onPromClick(e) {
    var tog = e.target.closest('.g-tog');
    if (tog) {
      var gi = +tog.dataset.gt;
      gOpen[gi] = !gOpen[gi];
      renderTable();
      var nt = el.ptbody.querySelector('.g-tog[data-gt="' + gi + '"]');
      if (nt) nt.focus();
      return;
    }
    if (e.target.closest('summary')) return;
    var b = e.target.closest('[data-p]');
    if (!b && e.target.closest('.g-det')) return;  // texto del desplegable, no un botón
    var g = b ? null : e.target.closest('[data-g]');
    if (!b && !g) return;
    if (!e.target.closest('button') && window.getSelection && String(window.getSelection())) return;
    if (b) { S.prom = +b.dataset.p; S.grupo = -1; } else { S.grupo = +g.dataset.g; S.prom = -1; }
    S.page = 0;
    refreshSheet();
    setPag('proyectos', { push: true, quiet: true });
    render();
    el.hTable.focus();
  }
  el.ptbody.addEventListener('click', onPromClick);
  el.pcards.addEventListener('click', onPromClick);
  el.pcards.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d.dataset && d.dataset.gd !== undefined) gOpen[+d.dataset.gd] = d.open;
  }, true);

  // Interruptor «Agrupar sociedades vinculadas»: solo con grupos.js y en la vista de promotores.
  function renderGBar() {
    var on = !!(GRP && S.tabla === 'prom');
    show(el.gbar, on);
    show(el.gnote, on && S.agrupar);
    if (on) el.gswitch.setAttribute('aria-checked', String(!!S.agrupar));
  }
  el.gswitch.addEventListener('click', function () {
    S.agrupar = !S.agrupar;
    S.page = 0;
    renderTable();
    syncURL();
  });

  // ---------------------------------------------------------------- páginas
  // Un solo HTML con cuatro páginas; los filtros (y la URL) son comunes. Cada <section> de <main>
  // dice en data-pag en qué páginas sale. Los gráficos ocultos miden 0 de ancho y se redibujan
  // solos al mostrarse (sus ResizeObserver).
  var PAGES = { resumen: 'Resumen', proyectos: 'Proyectos', promotores: 'Promotores', metodo: 'Método' };
  var BASE_TITLE = document.title;
  function applyPage() {
    Array.prototype.forEach.call(document.querySelectorAll('main > [data-pag]'), function (n) {
      show(n, n.dataset.pag.split(' ').indexOf(S.pag) >= 0);
    });
    Array.prototype.forEach.call(el.pages.querySelectorAll('a[data-pag]'), function (a) {
      if (a.dataset.pag === S.pag) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = S.pag === 'resumen' ? BASE_TITLE : PAGES[S.pag] + ' · ' + BASE_TITLE;
    document.body.dataset.pag = S.pag;
    setText(el.hTable, S.tabla === 'prom' ? 'Promotores' : 'Proyectos');
  }
  // op.push: nueva entrada en el historial; op.quiet: sin pintar la tabla (lo hará quien llama).
  function setPag(p, op) {
    op = op || {};
    if (!own(PAGES, p)) return;
    var tabla = p === 'promotores' ? 'prom' : 'proj';
    if (S.tabla !== tabla) { S.tabla = tabla; S.page = 0; }
    var changed = S.pag !== p;
    S.pag = p;
    applyPage();
    if (!op.quiet && (p === 'proyectos' || p === 'promotores')) renderTable();
    if (changed && op.push) pushNext = true;
    if (changed && (op.push || op.pop)) dropLinkWarnings();
    syncURL();
  }
  // Los enlaces de la navegación son enlaces de verdad: abren en otra pestaña con los mismos filtros.
  function renderPageLinks() {
    var q = stateQuery().split('&').filter(function (x) { return x && !/^pag=/.test(x); }).join('&');
    Array.prototype.forEach.call(el.pages.querySelectorAll('a[data-pag]'), function (a) {
      var p = a.dataset.pag, parts = (p === 'resumen' ? [] : ['pag=' + p]).concat(q ? [q] : []);
      var href = '?' + parts.join('&');
      if (a.getAttribute('href') !== href) a.setAttribute('href', href);
    });
  }
  function plainClick(e) { return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey; }
  el.pages.addEventListener('click', function (e) {
    var a = e.target.closest('a[data-pag]');
    if (!a || !plainClick(e)) return;
    e.preventDefault();
    setPag(a.dataset.pag, { push: true });
    // La página nueva empieza arriba, con la navegación a la vista.
    if (el.pages.getBoundingClientRect().top < 0) el.pages.scrollIntoView({ block: 'start' });
  });
  window.addEventListener('popstate', function () {
    var p = new URLSearchParams(location.search).get('pag') || 'resumen';
    setPag(own(PAGES, p) ? p : 'resumen', { pop: true });
  });
  // Enlaces a una nota de método (los avisos, la ficha): abren «Método» en esa nota.
  function goNote(id) {
    var n = document.getElementById(id);
    if (!n) return;
    if (S.pag !== 'metodo') setPag('metodo', { push: true });
    n.tabIndex = -1;
    n.scrollIntoView({ block: 'start' });
    n.focus({ preventScroll: true });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#n-"]');
    if (!a || !plainClick(e)) return;
    e.preventDefault();
    goNote(a.getAttribute('href').slice(1));
  });

  // ---------------------------------------------------------------- inscripciones por año
  // Barras apiladas por cesión con todos los filtros salvo el de años (como el ranking con la
  // provincia). Cada estado lleva color y textura: cede liso, no cede rayado, sin dato con trama.
  var YEARS = [];
  for (var yy = YMIN; yy <= YMAX; yy++) YEARS.push(yy);
  var CORTE = D.meta.fecha_corte;
  var PARTIAL = +CORTE.slice(0, 4) === YMAX && CORTE.slice(5) !== '12-31' ? YMAX : null;
  var CORTE_DM = CORTE.slice(8, 10) + '/' + CORTE.slice(5, 7);
  var YCES = [['S', 'Cede', 'cede'], ['N', 'No cede', 'no cede'], ['', 'Sin dato', 'sin dato de cesión']];
  var YMET = { n: 'proyectos', prev: 't CO₂ de prevista', disp: 't CO₂ disponibles' };
  var yFocus = null, yWidth = 0;
  el.ylegend.innerHTML =
    '<svg width="0" height="0" class="ydefs" aria-hidden="true" focusable="false"><defs>' +
      '<pattern id="yp-N" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" class="yp-n-bg"/><path d="M0 1.5h6M0 4.5h6" class="yp-n-ln"/></pattern>' +
      '<pattern id="yp-0" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" class="yp-0-bg"/><path d="M-1 1l2-2M0 6l6-6M5 7l2-2" class="yp-0-ln"/></pattern>' +
    '</defs></svg>' +
    YCES.map(function (c) {
      return '<span class="yl"><svg width="14" height="14" aria-hidden="true"><rect x="0.5" y="0.5" width="13" height="13" class="ys ys-' + (c[0] || '0') + '"/></svg>' + c[1] + '</span>';
    }).join('') +
    // El año en curso, en un tono más claro: no es comparable con un año completo.
    (PARTIAL ? '<span class="yl yl-part"><svg width="14" height="14" aria-hidden="true"><rect x="0.5" y="0.5" width="13" height="13" class="ys ys-S"/></svg>' +
      PARTIAL + '*: parcial, hasta ' + fechaES(CORTE) + '</span>' : '');

  function yearAgg() {
    var by = {};
    YEARS.forEach(function (y) { by[y] = { n: { S: 0, N: 0, '': 0 }, prev: { S: 0, N: 0, '': 0 }, disp: { S: 0, N: 0, '': 0 } }; });
    rows.forEach(function (r) {
      if (!r.year || !by[r.year] || !pass(r, 'years')) return;
      var b = by[r.year];
      b.n[r.ces]++; b.prev[r.ces] += r.prev; b.disp[r.ces] += r.disp;
    });
    return by;
  }
  function ysum(o) { return o.S + o.N + o['']; }
  function niceStep(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return Math.max(1, (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p);
  }
  function yLabel(y, b) {
    var v = b[S.gm], t = ysum(v), nT = ysum(b.n);
    var head = y + ': ' + (S.gm === 'n' ? fmt(t) + (t === 1 ? ' proyecto' : ' proyectos') + ', ' + fmt(v['']) + ' sin dato de cesión'
      : fmt(t) + ' ' + YMET[S.gm] + ' en ' + fmt(nT) + (nT === 1 ? ' proyecto' : ' proyectos') + ', ' + fmt(v['']) + ' t sin dato de cesión');
    return head + ' (cede ' + fmt(v.S) + ', no cede ' + fmt(v.N) + ')' + (y === PARTIAL ? '; año parcial, hasta ' + fechaES(CORTE) : '');
  }
  function drawYears() {
    var by = cache.years, W = el.ychart.clientWidth;
    if (!by || !W) return;
    yWidth = W;
    var narrow = W < 560, H = narrow ? 190 : 230, ml = narrow ? 38 : 70, mr = 4, mt = 10, mb = 24;
    var tot = YEARS.map(function (y) { return ysum(by[y][S.gm]); });
    var max = Math.max.apply(null, tot);
    if (!(max > 0)) { setHTML(el.ychart, '<p class="empty">Ningún proyecto cumple los filtros.</p>'); return; }
    var step = niceStep(max / 4), top = Math.ceil(max / step) * step;
    var ih = H - mt - mb, iw = W - ml - mr, band = iw / YEARS.length, bw = Math.min(46, band * 0.7);
    var sy = function (v) { return ih * v / top; };
    var lab = narrow ? fmtCompact : fmt, single = S.y0 === S.y1;
    if (yFocus === null || YEARS.indexOf(yFocus) < 0) yFocus = single ? S.y0 : YMAX;
    var svg = '<svg class="ysvg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' +
      esc('Inscripciones por año, apiladas por cesión: ' + YMET[S.gm]) + '">';
    for (var t = 0; t <= top + 1e-9; t += step) {
      var gy = (mt + ih - sy(t)).toFixed(1);
      svg += '<line class="ygrid' + (t === 0 ? ' y0' : '') + '" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + gy + '" y2="' + gy + '"/>' +
        '<text class="ytick" x="' + (ml - 6) + '" y="' + gy + '" text-anchor="end" dominant-baseline="middle">' + lab(t) + '</text>';
    }
    YEARS.forEach(function (y, i) {
      var b = by[y], v = b[S.gm], x0 = ml + band * i, x = x0 + (band - bw) / 2, base = mt + ih;
      var on = y >= S.y0 && y <= S.y1, sel = single && y === S.y0;
      svg += '<g class="yb' + (on ? '' : ' out') + (sel ? ' sel' : '') + (y === PARTIAL ? ' part' : '') + '" data-y="' + y + '" role="button" tabindex="' + (y === yFocus ? 0 : -1) +
        '" aria-pressed="' + sel + '" aria-label="' + esc(yLabel(y, b)) + '">' +
        '<rect class="yhit" x="' + x0.toFixed(1) + '" y="' + mt + '" width="' + band.toFixed(1) + '" height="' + (ih + mb) + '"/>';
      var acc = 0;
      YCES.forEach(function (c) {
        var h = sy(v[c[0]]);
        if (h <= 0) return;
        svg += '<rect class="ys ys-' + (c[0] || '0') + '" x="' + x.toFixed(1) + '" y="' + (base - acc - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '"/>';
        acc += h;
      });
      if (sel) svg += '<rect class="ysel" x="' + (x - 2).toFixed(1) + '" y="' + (base - acc - 2).toFixed(1) + '" width="' + (bw + 4).toFixed(1) + '" height="' + (acc + 2).toFixed(1) + '"/>';
      var yl = narrow && band < 40 ? '’' + String(y).slice(2) : String(y);
      svg += '<text class="yx" x="' + (x0 + band / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + yl + (y === PARTIAL ? '*' : '') + '</text></g>';
    });
    setHTML(el.ychart, svg + '</svg>');
  }
  function renderYNote(by) {
    var big = YEARS.filter(function (y) { return ysum(by[y].n) >= 20; }), peak = null, sd = 0, total = 0;
    YEARS.forEach(function (y) { sd += by[y].n['']; total += ysum(by[y].n); });
    big.forEach(function (y) {
      var b = by[y].n, s = b[''] / ysum(b);
      if (b[''] && (!peak || s > peak.s)) peak = { y: y, s: s, sd: b[''], n: ysum(b) };
    });
    var txt = !total ? '' : !sd ? 'Todos los proyectos con estos filtros tienen dato de cesión.'
      : (peak ? 'En ' + peak.y + ', ' + fmt(peak.sd) + ' de ' + fmt(peak.n) + ' proyectos (' + nfp0(100 * peak.s) + ' %) no tienen dato de cesión: el porcentaje más alto entre los años con al menos 20 proyectos.' : '');
    setHTML(el.ynote, esc(txt));
  }
  function renderYTable(by) {
    var u = S.gm === 'n' ? 'proyectos' : YMET[S.gm];
    setHTML(el.ytable, '<table class="mini"><caption>Inscripciones por año y cesión (' + esc(u) + ')</caption><thead><tr><th scope="col">Año</th>' +
      YCES.map(function (c) { return '<th scope="col" class="n">' + c[1] + '</th>'; }).join('') + '<th scope="col" class="n">Total</th></tr></thead><tbody>' +
      YEARS.map(function (y) {
        var v = by[y][S.gm];
        return '<tr><th scope="row">' + y + (y === PARTIAL ? ' (hasta el ' + CORTE_DM + ')' : '') + '</th>' +
          YCES.map(function (c) { return '<td class="n">' + fmt(v[c[0]]) + '</td>'; }).join('') + '<td class="n">' + fmt(ysum(v)) + '</td></tr>';
      }).join('') + '</tbody></table>');
  }
  function renderYMetric() {
    Array.prototype.forEach.call(el.ymetric.children, function (b) {
      var on = b.dataset.k === S.gm;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function renderYears() {
    cache.years = yearAgg();
    renderYMetric();
    drawYears();
    renderYTitular();
    renderYNote(cache.years);
    renderYTable(cache.years);
  }
  // Titular del gráfico por año (Titulares.titularAnual): el año parcial no se compara.
  function renderYTitular() {
    var by = cache.years, n = 0;
    var serie = YEARS.map(function (y) { n += ysum(by[y].n); return { year: y, v: ysum(by[y][S.gm]) }; });
    setText(el.tYears, Titulares.titularAnual(serie, { metrica: S.gm, n: n, parcial: PARTIAL, corte: fechaES(CORTE) }));
  }
  function setGm(k) { S.gm = k; renderYMetric(); drawYears(); renderYTitular(); renderYTable(cache.years); syncURL(); }
  el.ymetric.addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) setGm(b.dataset.k); });
  el.ymetric.addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
    e.preventDefault();
    var ks = ['n', 'prev', 'disp'], i = ks.indexOf(S.gm);
    setGm(ks[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + 3) % 3]);
    el.ymetric.querySelector('[data-k="' + S.gm + '"]').focus();
  });
  // Pulsar un año: solo ese año (y0 = y1); otra vez, todos. Sincronizado con los selectores y la URL.
  function toggleYear(y) {
    if (S.y0 === y && S.y1 === y) { S.y0 = YMIN; S.y1 = YMAX; } else { S.y0 = y; S.y1 = y; }
    el.y0.value = S.y0; el.y1.value = S.y1;
    yFocus = y;
    S.page = 0;
    render();
    var g = el.ychart.querySelector('[data-y="' + y + '"]');
    if (g) g.focus({ preventScroll: true });
  }
  el.ychart.addEventListener('click', function (e) {
    var g = e.target.closest('[data-y]');
    if (g) toggleYear(+g.dataset.y);
  });
  el.ychart.addEventListener('keydown', function (e) {
    var g = e.target.closest('[data-y]');
    if (!g) return;
    var y = +g.dataset.y, i = YEARS.indexOf(y), next = null;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); toggleYear(y); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = YEARS[Math.min(i + 1, YEARS.length - 1)];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = YEARS[Math.max(i - 1, 0)];
    else if (e.key === 'Home') next = YEARS[0];
    else if (e.key === 'End') next = YEARS[YEARS.length - 1];
    else return;
    e.preventDefault();
    var old = el.ychart.querySelector('[data-y][tabindex="0"]');
    if (old) old.setAttribute('tabindex', '-1');
    yFocus = next;
    var n = el.ychart.querySelector('[data-y="' + next + '"]');
    n.setAttribute('tabindex', '0');
    n.focus();
  });
  if (window.ResizeObserver) new ResizeObserver(function () { if (el.ychart.clientWidth !== yWidth) drawYears(); }).observe(el.ychart);

  // ---------------------------------------------------------------- titulares del mapa y del ranking
  // Frases calculadas con lo que muestra cada gráfico (Titulares, funciones puras). El mapa y el
  // ranking aplican todos los filtros salvo el de provincia (y el mapa municipal, salvo el de municipio).
  function filtradoSin(skip) {
    return activeFilters().some(function (f) { return skip.indexOf(f[0]) < 0; });
  }
  function provItems() {
    return Object.keys(cache.byProv).map(function (c) {
      var a = cache.byProv[c];
      return { nombre: PROV[c].name, v: a[S.metric], n: a.n };
    });
  }
  function renderGeoTitulares() {
    var m = S.metric, provs = provItems(), map;
    if (S.view === 'muni' && cache.byKey) {
      map = Titulares.titularMapa(Object.keys(cache.byKey).map(function (k) {
        var a = cache.byKey[k];
        return { nombre: muniLabel(k), v: a[m], n: a.n };
      }), { metrica: m, ambito: 'del mapa municipal', masc: true, filtrado: filtradoSin(['muni']) });
    } else {
      map = Titulares.titularMapa(provs, { metrica: m, filtrado: filtradoSin(['prov']) });
    }
    setText(el.tMap, map);
    setText(el.tRank, Titulares.titularRanking(provs, { metrica: m, filtrado: filtradoSin(['prov']) }));
  }

  // ---------------------------------------------------------------- barra de estado de la absorción
  // ¿Cuánto de lo previsto existe ya como unidad? Retiradas | disponibles | bolsa | pendiente de
  // emitir (= prevista − las otras tres), con todos los filtros. Un pendiente negativo es una anomalía
  // del registro: se avisa en pantalla y en la consola, y no se recorta.
  var abWarned = '';
  var AB_TXT = {
    ret: 'salidas de la cuenta del proyecto: compensadas, canceladas o traspasadas', disp: 'se pueden usar hoy para compensar',
    bolsa: 'reservadas por los proyectos como garantía', pend: 'previstas que aún no se han emitido como unidades'
  };
  // [REFERENCIA_NORMATIVA]: norma que respalda el titular del estado. Vacía hasta que se proporcione;
  // mientras tanto solo se muestra «Fuente: Registro MITECO».
  var REFERENCIA_NORMATIVA = '';
  function renderEstado(list) {
    var t = { prev: 0, ret: 0, disp: 0, bolsa: 0, n: list.length }, neg = [], pmin = Infinity, pmax = -Infinity;
    list.forEach(function (r) {
      var b = r.bolsa || 0;
      t.prev += r.prev; t.ret += r.ret; t.disp += r.disp; t.bolsa += b;
      if (r.prev - r.ret - r.disp - b < -0.5) neg.push(r.pa);
      if (r.periodo) { pmin = Math.min(pmin, r.periodo); pmax = Math.max(pmax, r.periodo); }
    });
    var c = Titulares.composicion(t);
    cache.estado = { t: t, c: c };
    setText(el.tAbsor, Titulares.titularEstado(t));
    setText(el.abSub, Titulares.subEstado(t));
    show(el.abSub, !!el.abSub.textContent);
    setText(el.abSrc, 'Fuente: Registro MITECO' + (REFERENCIA_NORMATIVA ? ' · ' + REFERENCIA_NORMATIVA : ''));
    var sig = neg.join(',') + '|' + (c.anomalia || '');
    if ((neg.length || c.anomalia) && sig !== abWarned) {
      if (neg.length) console.warn('[visor] Anomalía: en ' + neg.length + ' proyecto(s) retiradas + disponibles + bolsa superan la prevista: ' + neg.join(', '));
      if (c.anomalia) console.warn('[visor] Anomalía en el total filtrado: ' + c.anomalia);
    }
    abWarned = sig;
    setText(el.abWarn, c.anomalia ? 'Anomalía del registro: ' + c.anomalia + ' No se recorta: el tramo pendiente no se dibuja.' : '');
    show(el.abWarn, !!c.anomalia);
    var has = t.n > 0 && t.prev > 0;
    show(el.abChart, has);
    setHTML(el.abLegend, has ? c.segmentos.map(function (s) {
      return '<li><svg width="14" height="14" aria-hidden="true"><rect x="0.5" y="0.5" width="13" height="13" class="ab-s ab-' + s.k + '"/></svg>' +
        '<span class="ab-n">' + s.nombre + '</span><span class="ab-v">' + fmt(s.v) + ' t · ' + pct(s.v, t.prev) + '</span></li>';
    }).join('') : '');
    setText(el.abLine, Titulares.lineaEstado(t));
    setText(el.abNote, has ? '«Pendiente de emitir» = prevista − retiradas − disponibles − bolsa: absorciones previstas que aún no existen como unidades.' : '');
    drawEstado();
  }
  function abLabel(s, prev) { return s.nombre + ': ' + fmt(s.v) + ' t CO₂ (' + pct(s.v, prev) + ' de la prevista), ' + AB_TXT[s.k]; }
  var abWidth = 0;
  function drawEstado() {
    var e = cache.estado, W = el.abChart.clientWidth;
    if (!e || !W || !(e.t.n > 0 && e.t.prev > 0)) { setHTML(el.abChart, ''); return; }
    abWidth = W;
    var H = 18, scale = Math.max(e.c.prev, e.c.emitidas), x = 0, segs = '';
    e.c.segmentos.forEach(function (s) {
      if (!(s.v > 0)) return;
      var w = W * s.v / scale, label = esc(abLabel(s, e.t.prev));
      segs += '<rect class="ab-s ab-' + s.k + '" data-k="' + s.k + '" x="' + x.toFixed(2) + '" y="0" width="' + w.toFixed(2) + '" height="' + H + '"' +
        ' tabindex="0" role="img" aria-label="' + label + '"><title>' + label + '</title></rect>';
      x += w;
    });
    setHTML(el.abChart, '<svg class="ab-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' +
      esc('Composición de ' + fmt(e.t.prev) + ' t CO₂ previstas') + '">' + segs + '</svg>');
  }
  // Tooltip con el ratón, el foco del teclado o un toque (el rect recibe el foco).
  function abShow(rect) {
    var box = el.abChart.getBoundingClientRect(), r = rect.getBoundingClientRect(), host = el.abChart.parentNode.getBoundingClientRect();
    el.abTip.textContent = rect.getAttribute('aria-label');
    el.abTip.hidden = false;
    var tw = el.abTip.offsetWidth, cx = r.left + r.width / 2 - host.left;
    el.abTip.style.left = Math.max(0, Math.min(host.width - tw, cx - tw / 2)) + 'px';
    el.abTip.style.top = (box.top - host.top - el.abTip.offsetHeight - 6) + 'px';
    rect.classList.add('on');
  }
  function abHide() {
    el.abTip.hidden = true;
    Array.prototype.forEach.call(el.abChart.querySelectorAll('.ab-s.on'), function (n) { n.classList.remove('on'); });
  }
  el.abChart.addEventListener('pointerover', function (e) { var r = e.target.closest('.ab-s'); if (r) { abHide(); abShow(r); } });
  el.abChart.addEventListener('pointerleave', function () { if (!el.abChart.contains(document.activeElement)) abHide(); });
  el.abChart.addEventListener('focusin', function (e) { var r = e.target.closest('.ab-s'); if (r) { abHide(); abShow(r); } });
  el.abChart.addEventListener('focusout', abHide);
  el.abChart.addEventListener('keydown', function (e) { if (e.key === 'Escape') abHide(); });
  if (window.ResizeObserver) new ResizeObserver(function () { if (el.abChart.clientWidth !== abWidth) { abHide(); drawEstado(); } }).observe(el.abChart);

  // ---------------------------------------------------------------- concentración (Pareto)
  // Cuántos proyectos, de mayor a menor, llegan a la mitad de la magnitud elegida, con todos los
  // filtros. Arriba, un segmento del mismo ancho por proyecto; abajo, cada uno ocupa su parte de
  // las toneladas, y unas cintas unen los dos. Se dibuja con un <path> por color (no un elemento
  // por proyecto); el ratón, el toque y el teclado localizan el proyecto por su posición.
  var C_UNIT = { prev: 't CO₂ previstas', disp: 't CO₂ disponibles', ret: 't CO₂ retiradas' };
  var C_ZERO = { prev: 'Sin absorción prevista', disp: 'Sin toneladas disponibles', ret: 'Sin retiradas todavía' };
  var C_CON = { prev: 'con prevista', disp: 'con disponibles', ret: 'con retiradas' };
  var C_TOTAL = { prev: 'previstas', disp: 'disponibles', ret: 'retiradas' };
  var CG = { TH: 26, GAP: 58, BH: 26 };  // alto de la franja de arriba, de las cintas y de la de abajo
  CG.BY = CG.TH + CG.GAP; CG.H = CG.BY + CG.BH + 18;
  var conc = { c: null, shown: 0, segW: 0, bx: null, W: 0, cur: -1, ptr: 'mouse' };

  function renderCSeg(node, k) {
    Array.prototype.forEach.call(node.children, function (b) {
      var on = b.dataset.k === k;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function renderConc(list) {
    renderCSeg(el.cmetric, S.cm);
    renderCSeg(el.ctramo, S.ct);
    var m = S.cm;
    var c = Titulares.concentracion(list.map(function (r) { return { v: r[m], r: r }; }));
    conc.c = c;
    conc.cur = -1;
    // Proyectos que se dibujan uno a uno: todos, los que llegan a la mitad o los 10 primeros.
    conc.shown = S.ct === 'todos' ? c.n : S.ct === '50' ? c.k : Math.min(10, c.nPos);
    setText(el.tConc, Titulares.titularConcentracion(c, { metrica: m, filtrado: activeFilters().length > 0 }));
    var has = c.n > 0 && c.total > 0;
    [el.cchart, el.cCapTop, el.cCapBot, el.cdetails].forEach(function (n) { show(n, has); });
    cHide();
    if (!has) {
      setHTML(el.cLegend, c.nZero ? cLegendItem('zero', C_ZERO[m] + ': ' + fmt(c.nZero) + (c.nZero === 1 ? ' proyecto' : ' proyectos')) : '');
      el.cchart.removeAttribute('tabindex');
      setHTML(el.cchart, '');
      return;
    }
    var rest = c.nPos - c.k, sumShown = c.cum[Math.max(conc.shown, 1) - 1];
    var capTop = '<b>Arriba</b>: ' + (S.ct === 'todos' ? 'los ' + fmt(c.n) + ' proyectos, de mayor a menor, con el mismo ancho cada uno.'
      : S.ct === '50' ? (c.k === 1 ? 'el proyecto que llega' : 'los ' + fmt(c.k) + ' proyectos que llegan') + ' a la mitad, de mayor a menor.'
      : (conc.shown === 1 ? 'el primer proyecto.' : 'los ' + fmt(conc.shown) + ' primeros proyectos, de mayor a menor.') +
        ' Suman el ' + pct(sumShown, c.total) + '.');
    conc.capTxt = capTop.replace(/<[^>]+>/g, '');
    // #c-step: lo rellena drawConc, porque los tramos dependen del ancho del gráfico.
    setHTML(el.cCapTop, capTop + '<span id="c-step"></span>');
    setHTML(el.cCapBot, '<b>Abajo</b>: la parte de cada uno en las ' + fmt(c.total) + ' t ' + C_TOTAL[m] +
      (S.ct !== 'todos' && conc.shown < c.nPos ? '; el bloque gris es el resto (' + fmt(c.nPos - conc.shown) + ' proyectos, ' + pct(c.total - sumShown, c.total) + ')' : '') +
      '. La línea discontinua marca el 50 %.');
    setHTML(el.cLegend,
      cLegendItem('hi', (c.k === 1 ? 'El que llega' : 'Los ' + fmt(c.k) + ' que llegan') + ' a la mitad: ' + pct(c.cum[c.k - 1], c.total)) +
      (rest ? cLegendItem('lo', 'El resto ' + C_CON[m] + ': ' + fmt(rest) + (rest === 1 ? ' proyecto, ' : ' proyectos, ') + pct(c.total - c.cum[c.k - 1], c.total)) : '') +
      (c.nZero ? cLegendItem('zero', C_ZERO[m] + ': ' + fmt(c.nZero) + (c.nZero === 1 ? ' proyecto' : ' proyectos') + (S.ct === 'todos' ? '' : ' (no entran en este tramo)')) : '') +
      (S.ct !== 'todos' && conc.shown < c.nPos ? cLegendItem('rest', 'Resto, agrupado') : ''));
    el.cchart.tabIndex = 0;
    el.cchart.setAttribute('aria-valuemin', '1');
    el.cchart.setAttribute('aria-valuemax', String(conc.shown));
    el.cchart.setAttribute('aria-label', 'Proyectos de mayor a menor: ' + C_UNIT[m]);
    el.cchart.removeAttribute('aria-valuenow');
    el.cchart.setAttribute('aria-valuetext', Titulares.titularConcentracion(c, { metrica: m, filtrado: activeFilters().length > 0 }) + ' Usa las flechas para recorrer los proyectos.');
    drawConc();
    if (el.cdetails.open) renderCTable();
  }
  function cLegendItem(k, txt) {
    return '<li><svg width="14" height="14" aria-hidden="true"><rect x="0.5" y="0.5" width="13" height="13" rx="2" class="cs cs-' + k + '"/></svg>' + esc(txt) + '</li>';
  }
  function cClass(j) { var c = conc.c; return j < c.k ? 'hi' : j < c.nPos ? 'lo' : 'zero'; }
  function drawConc() {
    var c = conc.c, W = el.cchart.clientWidth;
    if (!c || !W || !(c.total > 0)) return;
    conc.W = W;
    var n = conc.shown, segW = W / n, pos = Math.min(n, c.nPos);
    conc.segW = segW;
    // Bordes de abajo: proporcionales a las toneladas (siempre sobre el total, también en el Top 10).
    var bx = new Float64Array(pos + 1);
    for (var j = 0; j < pos; j++) bx[j + 1] = W * c.cum[j] / c.total;
    conc.bx = bx;
    var top = { hi: '', lo: '', zero: '' }, bot = { hi: '', lo: '' }, rib = { hi: '', lo: '' }, sep = '', tram = '', TH = CG.TH, BY = CG.BY, BH = CG.BH;
    var rect = function (x0, x1, y, h) { return 'M' + x0.toFixed(2) + ' ' + y + 'H' + x1.toFixed(2) + 'V' + (y + h) + 'H' + x0.toFixed(2) + 'Z'; };
    // Tramos seguidos del mismo color = un solo rectángulo; separadores solo donde se ven (≥ 3 px).
    var run = function (store, x0s, x1s, y, h, cls, count) {
      var start = 0;
      for (var i = 1; i <= count; i++) {
        if (i === count || cls(i) !== cls(start)) { store[cls(start)] += rect(x0s(start), x1s(i - 1), y, h); start = i; }
      }
    };
    run(top, function (i) { return i * segW; }, function (i) { return (i + 1) * segW; }, 0, TH, cClass, n);
    run(bot, function (i) { return bx[i]; }, function (i) { return bx[i + 1]; }, BY, BH, cClass, pos);
    // Arriba, con rebanadas de menos de 3 px la franja se ve como un bloque: en vez de una raya por
    // proyecto, una marca fina (0,5 px) cada «step» proyectos, el menor paso que deje tramos de ≥ 4 px.
    // Todas las rebanadas siguen con el mismo ancho; solo cambia cada cuántas hay marca.
    var step = 1;
    if (segW < 3) { var STEPS = [2, 5, 10, 20, 25, 50, 100, 200, 250, 500]; for (j = 0; j < STEPS.length; j++) { step = STEPS[j]; if (step * segW >= 4) break; } }
    conc.step = step;
    for (j = step; j < n; j += step) {
      if (step === 1) sep += 'M' + (j * segW).toFixed(2) + ' 0v' + TH; else tram += 'M' + (j * segW).toFixed(2) + ' 0v' + TH;
    }
    var stepEl = document.getElementById('c-step');
    if (stepEl) setText(stepEl, step > 1 ? ' Las marcas finas los agrupan de ' + step + ' en ' + step + '.' : '');
    for (j = 1; j < pos; j++) if (bx[j] - bx[j - 1] >= 3 && bx[j + 1] - bx[j] >= 3) sep += 'M' + bx[j].toFixed(2) + ' ' + BY + 'v' + BH;
    // Cintas: una por proyecto si son pocas; si no, una por color (el contorno es el mismo).
    var ribbon = function (a, b) {  // de los proyectos a..b-1
      return 'M' + (a * segW).toFixed(2) + ' ' + TH + 'L' + (b * segW).toFixed(2) + ' ' + TH + 'L' + bx[b].toFixed(2) + ' ' + BY + 'L' + bx[a].toFixed(2) + ' ' + BY + 'Z';
    };
    if (pos <= 160) { for (j = 0; j < pos; j++) rib[cClass(j)] += ribbon(j, j + 1); }
    else { rib.hi = ribbon(0, Math.min(c.k, pos)); if (pos > c.k) rib.lo = ribbon(c.k, pos); }
    var restX = bx[pos], half = W / 2;
    var svg = '<svg class="c-svg" width="' + W + '" height="' + CG.H + '" viewBox="0 0 ' + W + ' ' + CG.H + '" aria-hidden="true" focusable="false">' +
      '<path class="cr cr-hi" d="' + rib.hi + '"/><path class="cr cr-lo" d="' + rib.lo + '"/>' +
      (pos <= 60 ? '<path class="c-rib-edge" d="' + Array.prototype.map.call(bx, function (x, i) { return 'M' + (i * segW).toFixed(2) + ' ' + TH + 'L' + x.toFixed(2) + ' ' + BY; }).join('') + '"/>' : '') +
      '<path class="cs cs-hi" d="' + top.hi + bot.hi + '"/><path class="cs cs-lo" d="' + top.lo + bot.lo + '"/><path class="cs cs-zero" d="' + top.zero + '"/>' +
      (restX < W - 0.01 ? '<path class="cs cs-rest" d="' + rect(restX, W, BY, BH) + '"/>' : '') +
      '<path class="c-sep" d="' + sep + '"/>' + (tram ? '<path class="c-tram" d="' + tram + '"/>' : '') +
      (S.ct === 'todos' ? '<path class="c-half" d="M' + (c.k * segW).toFixed(2) + ' -3v' + (TH + 6) + '"/>' : '') +
      '<path class="c-half" d="M' + half.toFixed(2) + ' ' + (BY - 3) + 'v' + (BH + 9) + '"/>' +
      '<text class="c-half-t" x="' + half.toFixed(2) + '" y="' + (BY + BH + 15) + '" text-anchor="middle">50 %</text>' +
      '<g class="c-cur" id="c-cur"></g></svg>';
    setHTML(el.cchart, svg);
    if (conc.cur >= 0) cCursor(conc.cur);
  }
  // Proyecto bajo el puntero (índice en el orden), 'rest' para el bloque gris o -1.
  function cHit(px, py) {
    var c = conc.c, n = conc.shown, pos = Math.min(n, c.nPos), bx = conc.bx, segW = conc.segW;
    if (px < 0 || px > conc.W) return -1;
    if (py <= CG.TH) return Math.min(n - 1, Math.floor(px / segW));
    var t = py >= CG.BY ? 1 : (py - CG.TH) / CG.GAP;
    var right = function (j) { return (j + 1) * segW * (1 - t) + bx[j + 1] * t; };
    if (py > CG.BY + CG.BH) return -1;
    if (pos === 0 || px > right(pos - 1)) return t === 1 && px > bx[pos] ? 'rest' : -1;
    var lo = 0, hi = pos - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (right(mid) < px) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function cText(j) {
    var c = conc.c, m = S.cm;
    if (j === 'rest') return { head: 'Resto: ' + fmt(c.nPos - conc.shown) + ' proyectos ' + C_CON[m], body: fmt(c.total - c.cum[conc.shown - 1]) + ' t · ' + pct(c.total - c.cum[conc.shown - 1], c.total) + ' del total' };
    var r = c.orden[j].r, v = r[m];
    return {
      head: j + 1 + ' de ' + fmt(c.n) + ' · ' + r.nombre + ' (' + PROV[r.prov].name + ')',
      body: (v > 0 ? fmt(v) + ' ' + C_UNIT[m] + ' · ' + pct(v, c.total) + ' del total · acumulado: ' + pct(c.cum[j], c.total) : C_ZERO[m] + ' (0 t)') +
        (j < c.k ? '. Entre los ' + fmt(c.k) + ' que llegan a la mitad.' : '.')
    };
  }
  function cCursor(j) {
    var g = document.getElementById('c-cur');
    if (!g) return;
    if (j === -1 || j === 'rest') { g.innerHTML = ''; return; }
    var segW = conc.segW, x0 = j * segW, w = Math.max(segW, 2), s = '<rect class="c-cur-r" x="' + (x0 - (w - segW) / 2).toFixed(2) + '" y="0" width="' + w.toFixed(2) + '" height="' + CG.TH + '"/>';
    if (j < conc.c.nPos) {
      var b0 = conc.bx[j], b1 = conc.bx[j + 1], bw = Math.max(b1 - b0, 2), bc = (b0 + b1) / 2;
      s += '<path class="c-cur-rib" d="M' + x0.toFixed(2) + ' ' + CG.TH + 'L' + (x0 + segW).toFixed(2) + ' ' + CG.TH + 'L' + b1.toFixed(2) + ' ' + CG.BY + 'L' + b0.toFixed(2) + ' ' + CG.BY + 'Z"/>' +
        '<rect class="c-cur-r" x="' + (bc - bw / 2).toFixed(2) + '" y="' + CG.BY + '" width="' + bw.toFixed(2) + '" height="' + CG.BH + '"/>';
    }
    g.innerHTML = s;
  }
  function cShow(j, touch) {
    if (j === -1) { cHide(); return; }
    var t = cText(j);
    conc.cur = j;
    cCursor(j);
    el.cTip.innerHTML = '<b>' + esc(t.head) + '</b><br>' + esc(t.body) +
      (j === 'rest' ? '<br><span class="c-tip-k">' + (touch ? '<button type="button" class="c-tip-b" data-act="todos">Ver todos</button>' : 'Pulsa para ver todos los proyectos.') + '</span>'
        : '<br><span class="c-tip-k">' + (touch ? '<button type="button" class="c-tip-b" data-act="open">Abrir la ficha</button>' : 'Pulsa para abrir la ficha.') + '</span>');
    el.cTip.classList.toggle('touch', !!touch);
    el.cTip.hidden = false;
    var host = el.cTip.parentNode.getBoundingClientRect(), tw = el.cTip.offsetWidth;
    var cx = j === 'rest' ? (conc.bx[Math.min(conc.shown, conc.c.nPos)] + conc.W) / 2 : (j + 0.5) * conc.segW;
    el.cTip.style.left = Math.max(0, Math.min(host.width - tw, cx - tw / 2)) + 'px';
    el.cTip.style.top = (-el.cTip.offsetHeight - 6) + 'px';
    if (j !== 'rest') {
      el.cchart.setAttribute('aria-valuenow', String(j + 1));
      el.cchart.setAttribute('aria-valuetext', t.head + ': ' + t.body);
    }
  }
  function cHide() {
    el.cTip.hidden = true;
    conc.cur = conc.cur === 'rest' ? -1 : conc.cur;
    cCursor(-1);
  }
  function cOpen(j) {
    if (j === 'rest') { setCt('todos'); return; }
    if (j >= 0) openSheet(conc.c.orden[j].r, el.cchart);
  }
  function cPoint(e) {
    var box = el.cchart.firstChild && el.cchart.firstChild.getBoundingClientRect();
    return box ? cHit(e.clientX - box.left, e.clientY - box.top) : -1;
  }
  el.cchart.addEventListener('pointerdown', function (e) { conc.ptr = e.pointerType || 'mouse'; });
  el.cchart.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse' || !conc.c) return;
    var j = cPoint(e);
    if (j !== conc.cur || el.cTip.hidden) cShow(j, false);
    el.cchart.style.cursor = j === -1 ? '' : 'pointer';
  });
  el.cchart.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && document.activeElement !== el.cchart) { cHide(); conc.cur = -1; } });
  el.cchart.addEventListener('click', function (e) {
    var j = cPoint(e);
    if (j === -1) return;
    // Con el dedo, los segmentos miden menos de un píxel: el primer toque enseña el proyecto y
    // un botón para abrirlo; tocar el mismo otra vez también lo abre.
    if (conc.ptr !== 'mouse') {
      if (j === conc.cur && !el.cTip.hidden) cOpen(j); else cShow(j, true);
      return;
    }
    cOpen(j);
  });
  el.cTip.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'todos') setCt('todos'); else cOpen(conc.cur);
  });
  el.cchart.addEventListener('focus', function () {
    // Solo con el teclado: un clic ya enseña (o abre) el proyecto que está bajo el puntero.
    if (!conc.c || !conc.shown || !el.cchart.matches(':focus-visible')) return;
    cShow(conc.cur >= 0 && conc.cur !== 'rest' ? conc.cur : 0, false);
  });
  el.cchart.addEventListener('blur', function (e) {
    if (e.relatedTarget && el.cTip.contains(e.relatedTarget)) return;
    cHide(); conc.cur = -1;
  });
  el.cchart.addEventListener('keydown', function (e) {
    if (!conc.c || !conc.shown) return;
    var j = conc.cur >= 0 && conc.cur !== 'rest' ? conc.cur : 0, last = conc.shown - 1;
    var step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (step) j = Math.max(0, Math.min(last, j + step));
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = last;
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cOpen(j); return; }
    else if (e.key === 'Escape') { cHide(); return; }
    else return;
    e.preventDefault();
    cShow(j, false);
  });
  function setCm(k) { S.cm = k; renderConc(cache.list); syncURL(); }
  function setCt(k) { S.ct = k; renderConc(cache.list); syncURL(); }
  [[el.cmetric, ['prev', 'disp', 'ret'], setCm, 'cm'], [el.ctramo, ['10', '50', 'todos'], setCt, 'ct']].forEach(function (x) {
    var node = x[0], ks = x[1], set = x[2], key = x[3];
    node.addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) set(b.dataset.k); });
    node.addEventListener('keydown', function (e) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
      e.preventDefault();
      var i = ks.indexOf(S[key]);
      set(ks[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + ks.length) % ks.length]);
      node.querySelector('[data-k="' + S[key] + '"]').focus();
    });
  });
  // Tabla del tramo (alternativa al gráfico): se maqueta solo al abrirla.
  function renderCTable() {
    var c = conc.c, m = S.cm;
    if (!c || !(c.total > 0)) { setHTML(el.ctable, ''); return; }
    var trs = [];
    for (var j = 0; j < conc.shown; j++) {
      var r = c.orden[j].r;
      trs.push('<tr><td class="n">' + (j + 1) + '</td><td><button type="button" class="linkish" data-j="' + j + '">' + esc(r.nombre) + '</button></td><td>' + esc(PROV[r.prov].name) +
        '</td><td class="n">' + fmt(r[m]) + '</td><td class="n">' + pct(r[m], c.total) + '</td><td class="n">' + pct(c.cum[j], c.total) + '</td></tr>');
    }
    setHTML(el.ctable, '<table class="mini"><caption>' + esc(conc.capTxt.replace(/^Arriba: /, '')) + '</caption><thead><tr><th scope="col" class="n">N.º</th><th scope="col">Proyecto</th><th scope="col">Provincia</th>' +
      '<th scope="col" class="n">' + esc(C_UNIT[m].replace('t CO₂ ', 't ')) + '</th><th scope="col" class="n">% del total</th><th scope="col" class="n">Acumulado</th></tr></thead><tbody>' + trs.join('') + '</tbody></table>');
  }
  el.cdetails.addEventListener('toggle', function () { if (el.cdetails.open) renderCTable(); });
  el.ctable.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-j]');
    if (b) openSheet(conc.c.orden[+b.dataset.j].r, b);
  });
  if (window.ResizeObserver) new ResizeObserver(function () { if (el.cchart.clientWidth !== conc.W) { cHide(); drawConc(); } }).observe(el.cchart);

  // ---------------------------------------------------------------- avisos de calidad del dato
  // Cajas ámbar con los números del conjunto filtrado (Titulares.aviso*), descartables. Lo
  // descartado se recuerda en este navegador (localStorage); en «Notas de método» se recupera.
  var AV_KEY = 'visor-avisos-ocultos', AV_IDS = ['ubic', 'ces', 'exante'], avOff = {};
  try { JSON.parse(window.localStorage.getItem(AV_KEY) || '[]').forEach(function (k) { if (AV_IDS.indexOf(k) >= 0) avOff[k] = true; }); } catch (e) { /* modo privado o bloqueado */ }
  function avSave() {
    try { window.localStorage.setItem(AV_KEY, JSON.stringify(Object.keys(avOff))); } catch (e) { /* sigue valiendo en esta visita */ }
  }
  var AV_ICON = '<svg class="av-ico" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path d="M9 1.8 17 15.6H1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 7v4M9 13.2v.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  function avHTML(k, a, link) {
    return AV_ICON + '<p class="av-p"><b>' + esc(a.titulo) + '.</b> ' + esc(a.texto) + ' <a href="' + link[0] + '">' + link[1] + '</a></p>' +
      '<button type="button" class="av-x" data-av="' + k + '" aria-label="Ocultar el aviso «' + esc(a.titulo) + '»" title="Ocultar este aviso">' +
      '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 2 8 8M10 2 2 10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button>';
  }
  var avData = {};
  function renderAvisos(list) {
    var filtrado = activeFilters().length > 0, sinU = 0, multi = 0, sd = 0, conS = 0, tS = 0, por = {}, pmin = Infinity, pmax = -Infinity;
    list.forEach(function (r) {
      if (!r.ine) sinU++; else if (r.ines.length > 1) multi++;
      if (r.ces === '') { sd++; if (r.disp > 0) { conS++; tS += r.disp; } if (r.year) por[r.year] = (por[r.year] || 0) + 1; }
      if (r.periodo) { pmin = Math.min(pmin, r.periodo); pmax = Math.max(pmax, r.periodo); }
    });
    avData = {
      ubic: Titulares.avisoUbicacion({ n: list.length, sinUbicar: sinU, multi: multi, filtrado: filtrado }),
      ces: Titulares.avisoCesion({ n: list.length, sinDato: sd, conSaldo: conS, tSaldo: tS, porAnio: por, filtrado: filtrado }),
      exante: Titulares.avisoExAnte({ pmin: pmin === Infinity ? null : pmin, pmax: pmax, filtrado: filtrado })
    };
    var sig = JSON.stringify(avData);
    if (sig !== renderAvisos.sig) {
      renderAvisos.sig = sig;
      setHTML(el.mapNote, avHTML('ubic', avData.ubic, ['#n-sin-ubicar', 'Ver los sin ubicar']));
      setHTML(el.avCes, avData.ces ? avHTML('ces', avData.ces, ['#n-sin-dato', 'Más sobre el dato de cesión']) : '');
      setHTML(el.avExante, avHTML('exante', avData.exante, ['#n-prevista', 'Definición de «prevista»']));
    }
    avVisible();
  }
  function avVisible() {
    show(el.mapNote, S.view === 'muni' && !avOff.ubic);
    show(el.avCes, !!avData.ces && !avOff.ces);
    show(el.avExante, !avOff.exante);
    var n = Object.keys(avOff).length;
    if (el.avRestore) {
      show(el.avRestore, n > 0);
      setText(el.avRestore, n === 1 ? 'Volver a mostrar el aviso oculto' : 'Volver a mostrar los ' + n + ' avisos ocultos');
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.av-x');
    if (b) {
      var box = b.closest('.aviso'), panel = box.closest('section');
      avOff[b.dataset.av] = true; avSave(); avVisible();
      // El foco no se pierde con la caja: pasa al título de su panel.
      var h = panel && panel.querySelector('h2');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
      return;
    }
    if (e.target.id === 'av-restore') { avOff = {}; avSave(); avVisible(); }
  });

  // ---------------------------------------------------------------- notas
  // Método · Agrupaciones. [DECLARACIÓN_DE_AUTORÍA] es un marcador literal: lo completa el autor.
  function agrupNote() {
    var hasDp = GRP.list.some(function (g) { return g.nDp > 0; });
    return '«Agrupar sociedades vinculadas», en la página Promotores, junta en una fila las sociedades de un mismo grupo empresarial. ' +
      '<b>Es una agrupación elaborada por el autor del visor, no un dato del MITECO</b>: el registro no dice qué sociedades pertenecen a un mismo grupo. ' +
      'La única fuente es el archivo <code>data/grupos.csv</code>, revisado a mano; nunca se deduce un grupo por parecido de nombre. ' +
      'Cada sociedad lleva su relación con el grupo: <b>propia</b> (el grupo es el promotor) o <b>desarrollado para</b> (el grupo desarrolla el proyecto, pero el promotor registral es otra entidad y sus toneladas no son del grupo). ' +
      (hasDp ? 'La fila del grupo suma las dos, y debajo se desglosan las propias y las desarrolladas para terceros; estas no cuentan en las cedibles propias. ' : '') +
      'Agrupar no cambia ningún proyecto ni las cifras globales, y el recuento de promotores sigue siendo el de sociedades. ' +
      GRP.list.map(function (g) {
        var nOwn = g.members.length - g.nDp;
        return esc(g.name) + ': ' + socWord(nOwn) + ' propia' + (nOwn === 1 ? '' : 's') +
          (g.nDp ? ' y ' + socWord(g.nDp) + ' desarrollada' + (g.nDp === 1 ? '' : 's') + ' para terceros' : '') +
          '; criterio: ' + esc(g.criterio) + '; fuente: ' + esc(g.fuente) + '.';
      }).join(' ') + ' ' +
      (GRP.list.length === 1 ? 'Solo se ha agrupado ' + esc(GRP.list[0].name) + ' porque es el único grupo cuyas sociedades conoce el autor. [DECLARACIÓN_DE_AUTORÍA]'
        : '[DECLARACIÓN_DE_AUTORÍA]');
  }
  // Método · Tipo de promotor: cuántos hay de cada uno y de dónde sale.
  function tipoNote() {
    return 'El filtro «Tipo de promotor» clasifica cada promotor por <b>reglas explícitas sobre su nombre</b>, revisables en <code>data/tipos_promotor.csv</code> ' +
      '(p. ej. «Comunidade de Montes» o las siglas CMVMC, «Ayuntamiento» o «Concello», una forma jurídica como «S.L.» o «S.A.», «Fundación» o «Asociación»). ' +
      'Lo que no encaja en ninguna regla va a «Otros»: no se adivina. Por eso hay empresas conocidas en «Otros» cuando su nombre no lleva la forma jurídica, ' +
      'y una sociedad pública cuenta como «Empresa». «Intermediario» no se deduce del nombre: solo se asigna a mano, y hoy no hay ninguno. ' +
      'No es un dato del MITECO. Recuento: ' + TIPOS.map(function (t) { return esc(t[1]) + ' ' + fmt(TIPO_N[t[0]]); }).join(', ') + ' promotores.';
  }
  function renderNotes() {
    var cede0 = 0, noCedeDisp = 0, noCedeT = 0, sinDato = 0, nOf = 0, tOf = 0, sinFicha = 0;
    var nConf = 0, tConf = 0, byYear = {}, lots = [];
    rows.forEach(function (r) {
      if (r.ofert) { nOf++; tOf += r.disp; lots.push(r.disp); }
      else if (r.ces === 'S') cede0++;
      if (r.ces === 'N' && r.disp > 0) { noCedeDisp++; noCedeT += r.disp; }
      if (r.ces === '') sinDato++;
      if (r.conf) { nConf++; tConf += r.disp; }
      if (!r.url) sinFicha++;
      if (r.year) {
        var yb = byYear[r.year] || (byYear[r.year] = { n: 0, sd: 0 });
        yb.n++; if (r.ces === '') yb.sd++;
      }
    });
    var sinDatoNote = sinDatoByYear(byYear, sinDato);
    var lotNote = lotSizes(lots, tOf);
    var h = D.meta.cabecera;
    var pers = rows.map(function (r) { return r.periodo; }).filter(Boolean);
    var pmin = Math.min.apply(null, pers), pmax = Math.max.apply(null, pers);
    // Cada idea, una sola vez: los avisos y los paneles enlazan aquí en vez de repetirla.
    var items = [
      ['Fuente y corte', 'Excel público del ' + esc(D.meta.fuente) + ', corte ' + fechaES(D.meta.fecha_corte) + ', hoja «Proyectos de absorción». ' +
        'Los totales se comprueban automáticamente contra la cabecera del Excel (' +
        fmt(h.proyectos) + ' proyectos, ' + fmt(h.superficie) + ' ha, ' + fmt(h.prevista) + ' t previstas, ' + fmt(h.retirada) + ' t retiradas, ' +
        fmt(h.disponible) + ' t disponibles) antes de generar la página. Los ' + fmt(D.meta.bajas) + ' proyectos de la hoja «Bajas» no entran en ninguna cifra ni en el mapa.'],
      ['Ubicación', 'El campo «Localización» es texto libre (municipio, paraje o monte), <b>no son coordenadas</b>. El mapa por provincia agrega por provincia y no sitúa ningún proyecto dentro de ella. ' +
        'Canarias se dibuja desplazada en el recuadro discontinuo, con sus círculos; Ceuta y Melilla aparecen a escala real. ' + geoNote(), 'n-ubicacion'],
      ['Sin ubicar a municipio', unplacedNote(), 'n-sin-ubicar'],
      ['Prevista', 'Toneladas de CO₂ que el proyecto espera absorber durante <b>todo su periodo de permanencia</b> (' + pmin + '–' + pmax + ' años). ' +
        'Es una estimación hecha al inscribirlo, no toneladas medidas, ni un stock actual ni lo absorbido hasta hoy. Retiradas, disponibles y bolsa salen de esa estimación.', 'n-prevista'],
      ['Retirada', 'Toneladas que ya han salido de la cuenta del proyecto: las usadas para compensar huellas de carbono (la del propio promotor o la de otras organizaciones), las canceladas y las <b>traspasadas</b> a la cuenta de otro titular. ' +
        'Por eso «retirada» no equivale a «compensada»: una parte puede seguir en manos de quien la recibió por traspaso, sin usar todavía. ' +
        'Se comprobó con el listado de movimientos del registro' + (CORTES.movimientos ? ' (datos de movimientos a ' + fechaES(CORTES.movimientos) + ')' : '') + ': las retiradas de cada proyecto cuadran con sus compensaciones, cancelaciones y traspasos vigentes.', 'n-retirada'],
      ['Disponible', 'Toneladas que siguen en la cuenta del proyecto y se pueden usar hoy para compensar; baja a medida que se retiran. Al inscribirse, disponibles + bolsa de garantía suman el 20 % de la prevista («absorciones registradas útiles»), así que los porcentajes sobre la prevista son bajos por construcción. ' +
        '<b>Es un saldo sobre una absorción prevista a ' + pmin + '–' + pmax + ' años, no toneladas ya absorbidas y verificadas.</b>'],
      ['Bolsa de garantía', 'Cada proyecto aporta el 10 % de sus absorciones disponibles al inicio; en total ' + fmt(h.bolsa) + ' t CO₂. No forman parte de las disponibles.'],
      ['Cedibles con saldo', '<b>Cesión a terceros = «SÍ» y disponibles &gt; 0</b>: ' + fmt(tOf) + ' t CO₂ en ' + fmt(nOf) + ' proyectos. ' +
        'El registro solo marca un campo «cede»: no publica precio ni confirma que esas toneladas estén a la venta, así que «cedible» no equivale a una oferta activa. ' +
        'Aparte quedan ' + fmt(cede0) + ' proyectos que ceden pero tienen 0 disponibles y ' + fmt(noCedeDisp) + ' que no ceden aunque tienen disponibles (' + fmt(noCedeT) + ' t). ' + lotNote, 'n-cedibles'],
      // Las disponibles de los «sin dato» son las de «por confirmar» (sin dato y disponibles > 0): se dan una vez.
      ['Sin dato de cesión', 'En ' + fmt(sinDato) + ' proyectos el registro no indica si ceden toneladas a terceros. «Sin dato» no significa que no se puedan vender: ' +
        'no cuentan como cedibles ni como no cedibles. ' + fmt(nConf) + ' de ellos tienen saldo disponible (' + fmt(tConf) + ' t), que no se suma a las cedibles: ' +
        'se muestra aparte como «por confirmar con el promotor», porque solo el promotor puede decir si lo cede. ' +
        sinDatoNote, 'n-sin-dato'],
      ['Ficha de proyecto', sheetNote() + ' ' + fmt(sinFicha) + ' proyectos no tienen enlace a ficha en el registro.', 'n-ficha'],
      ['Promotores y grupos', 'Cada promotor se identifica por su nombre en mayúsculas, sin tildes, sin puntuación y con los espacios colapsados, sin quitar sufijos legales ni juntar nombres parecidos: ' +
        'los ' + fmt(D.promotores.length) + ' nombres del registro dan ' + fmt(D.promotor_keys.length) + ' promotores. ' +
        'Debajo de la tabla de promotores, dos cifras de reparto: los 10 con más proyectos y, aparte, los 10 con más toneladas cedibles con saldo (son dos conjuntos distintos).' +
        (GRP ? ' Por defecto se muestran por sociedad, tal como constan en el registro; la agrupación opcional se explica en «Agrupaciones».'
          : ' No se agrupan sociedades vinculadas entre sí.'), 'n-promotores'],
      GRP ? ['Agrupaciones', agrupNote(), 'n-agrupaciones'] : null,
      ['Tipo de promotor', tipoNote(), 'n-tipos'],
      ['t/ha', 'En la página Promotores, <b>toneladas previstas por hectárea</b>: la prevista del promotor (o del grupo) dividida entre su superficie, con los proyectos filtrados. ' +
        'Es una estimación para todo el periodo de permanencia, no una absorción anual ni medida. ' +
        'Se marca con un icono ámbar cuando supera ' + fmt(THA_P95) + ' t/ha, el percentil 95 de la t/ha de los ' + fmt(THA_BASE.length) + ' proyectos del registro: ' +
        'un umbral fijo, que no cambia con los filtros. La marca no corrige ni excluye nada: ' + esc(THA_TXT.charAt(0).toLowerCase() + THA_TXT.slice(1)) + ', porque un valor tan alto puede deberse a cómo se inscribió la superficie o la prevista.', 'n-tha'],
      ['Colores del mapa', 'Cinco tramos por cuantiles de las provincias con valor &gt; 0 para la magnitud elegida, recalculados con los filtros; los cortes se redondean y, si coinciden, se fusionan. Gris = 0. El mapa y el ranking aplican todos los filtros excepto el de provincia, para que la provincia elegida pueda compararse con el resto.'],
      ['Concentración', 'El gráfico ordena los proyectos filtrados de mayor a menor en la magnitud elegida y cuenta cuántos hacen falta, empezando por el mayor, para llegar al 50 % de su total. ' +
        'Los proyectos con 0 en esa magnitud se cuentan aparte («sin … todavía») y no entran en el recuento. ' +
        'Con menos de ' + Titulares.MUESTRA_MIN + ' proyectos no se da la cifra.'],
      ['Avisos de calidad del dato', 'Las cajas ámbar resumen tres límites del dato con las cifras de los proyectos filtrados: que las toneladas son ex ante (en el Resumen), la posición aproximada (en el mapa municipal) y la cesión sin dato (en la tabla de proyectos). ' +
        'Se pueden ocultar; la elección se guarda solo en este navegador. <button type="button" class="btn-ghost av-restore" id="av-restore" hidden></button>'],
      ['Privacidad', 'Se omite la columna «Datos de contacto» (teléfonos y correos de personas). «Mi lista» y los avisos ocultos se guardan solo en este navegador; el enlace para compartirla lleva los códigos en la propia dirección. Sin cookies ni rastreo.']
    ];
    el.notes.innerHTML = '<dl>' + items.filter(Boolean).map(function (x) {
      return '<div class="item"' + (x[2] ? ' id="' + x[2] + '"' : '') + '><dt>' + x[0] + '</dt><dd>' + x[1] + '</dd></div>';
    }).join('') + '</dl>';
  }

  // Método de la vista municipal, con los recuentos de cada tipo de casado (prep.py).
  function geoNote() {
    var c = D.meta.geo.calidades;
    var how = [
      [c.exacto, 'por el nombre oficial o una de sus formas (también sin artículo, con «de» por «del», «do» o «da», o sin espacios)'],
      [c.exacto_partes + c['exacto_partes+multi'], 'por una parte de un nombre compuesto o porque cada trozo de una lista es un municipio'],
      [c.contiene, 'porque el texto contiene un nombre oficial completo o es el comienzo de uno solo'],
      [c.alias_manual, 'por un alias revisado a mano'],
      [c.difuso, 'por un parecido de nombre aprobado a mano']
    ].filter(function (x) { return x[0] > 0; }).map(function (x) { return fmt(x[0]) + ' ' + x[1]; });
    return 'La vista por municipio es una aproximación: cada proyecto se sitúa en el centro de su municipio, <b>nunca en la parcela</b> (los KML de los proyectos no son públicos). ' +
      'El municipio sale de casar «Localización» con los nombres oficiales de los municipios <b>de la misma provincia</b> (límites del IGN, vía es-atlas 0.6.0): ' +
      joinY(how) + '. Un parecido de nombre nunca se aplica sin revisión: «Ainsa» es Aínsa-Sobrarbe, no Aisa. ' +
      'Si el texto nombra varios municipios (' + fmt(multiRows.length) + ' proyectos), el círculo va en su punto medio, con borde discontinuo, y las cifras no se reparten entre ellos. ' +
      'El área de cada círculo es proporcional al valor (con un mínimo de ' + RMIN + ' px para que se vea); los círculos aplican todos los filtros excepto el de municipio.';
  }
  function unplacedNote() {
    if (!unplaced.length) return 'Todos los proyectos se han ubicado a municipio.';
    return fmt(unplaced.length) + ' proyectos (' + pct(unplaced.length, rows.length) + ') quedan <b>sin ubicar a municipio</b>: su «Localización» no casa con ningún municipio de su provincia. ' +
      'Cuentan en todas las cifras y en la tabla, pero no tienen círculo en la vista por municipio.<ul class="unplaced">' +
      unplaced.slice().sort(function (a, b) { return collator.compare(a.nombre, b.nombre); }).map(function (r) {
        return '<li><b>' + esc(r.nombre) + '</b> · «' + esc(r.loc) + '» (' + esc(PROV[r.prov].name) + ')</li>';
      }).join('') + '</ul>';
  }

  // «Sin dato» por año de inscripción, calculado: dónde se concentra el hueco.
  function sinDatoByYear(byYear, total) {
    var ys = Object.keys(byYear).map(Number).sort(function (a, b) { return a - b; });
    var best = null;
    for (var i = 0; i + 1 < ys.length; i++) {
      if (ys[i + 1] !== ys[i] + 1) continue;
      var n2 = byYear[ys[i]].sd + byYear[ys[i + 1]].sd;
      if (!best || n2 > best.n) best = { y: ys[i], n: n2 };
    }
    var peak = ys.filter(function (y) { return byYear[y].n >= 20; })
      .sort(function (a, b) { return byYear[b].sd / byYear[b].n - byYear[a].sd / byYear[a].n; })[0];
    var corte = +D.meta.fecha_corte.slice(0, 4), last = byYear[corte - 1] ? corte - 1 : ys[ys.length - 1];
    var frac = function (y) { var b = byYear[y]; return fmt(b.sd) + ' de ' + fmt(b.n) + ' proyectos (' + nfp0(100 * b.sd / b.n) + ' %)'; };
    var table = '<table class="mini"><caption>«Sin dato» por año de inscripción</caption><thead><tr><th scope="col">Año</th><th scope="col" class="n">Sin dato</th><th scope="col" class="n">Proyectos</th><th scope="col" class="n">%</th></tr></thead><tbody>' +
      ys.map(function (y) { var b = byYear[y]; return '<tr><td>' + y + '</td><td class="n">' + fmt(b.sd) + '</td><td class="n">' + fmt(b.n) + '</td><td class="n">' + nfp0(100 * b.sd / b.n) + ' %</td></tr>'; }).join('') +
      '</tbody></table>';
    return (best ? fmt(best.n) + ' de los ' + fmt(total) + ' son de ' + best.y + '-' + (best.y + 1) + '. ' : '') +
      (peak ? 'En ' + peak + ' falta en ' + frac(peak) : '') + (last && last !== peak ? ', frente a ' + frac(last) + ' en ' + last : '') + '. ' +
      'Parece un campo que el registro no recogía de forma sistemática en sus primeras versiones, no proyectos que no cedan.' + table;
  }
  function nfp0(v) { return new Intl.NumberFormat('es-ES', { maximumFractionDigits: v > 0 && v < 1 ? 1 : 0 }).format(v); }

  // Distribución de los cedibles con saldo, calculada: mediana, lotes pequeños y concentración.
  function lotSizes(lots, total) {
    if (!lots.length) return 'No hay cedibles con saldo.';
    var s = lots.slice().sort(function (a, b) { return a - b; }), n = s.length;
    var med = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    var small = s.filter(function (v) { return v < 100; }).length;
    var top = s.slice(-10).reduce(function (a, v) { return a + v; }, 0);
    return 'Entre los ' + fmt(n) + ' cedibles con saldo, la mediana es de <b>' + fmt(med) + ' t</b>; ' + fmt(small) +
      ' proyectos tienen menos de 100 t y los 10 mayores suman el ' + nfp.format(100 * top / total) + ' % de las ' + fmt(total) + ' t. ' +
      'Los atajos «≥ 1.000 t» y «≥ 5.000 t» de los filtros dejan solo los lotes de ese tamaño o mayores.';
  }

  // La entradilla dice qué es el visor; las cifras están una sola vez, en el Resumen (KPIs y barra de estado).
  // Fecha de actualización de cada bloque, según de qué listado salen sus datos. No se juntan en
  // un único «corte»: los proyectos y los movimientos se publican en fechas distintas.
  var CORTES = { proyectos: D.meta.fecha_corte, movimientos: D.meta.fecha_movimientos || '' };
  var CORTE_TXT = { proyectos: 'Datos de proyectos a ', movimientos: 'Datos de movimientos a ' };
  function renderCortes() {
    document.querySelectorAll('[data-corte]').forEach(function (n) {
      var k = n.getAttribute('data-corte'), f = CORTES[k];
      n.innerHTML = f ? CORTE_TXT[k] + '<time datetime="' + f + '">' + fechaES(f) + '</time>' : '';
      n.hidden = !f;
    });
  }
  function renderLede() {
    setHTML(el.lede, 'Dónde están los proyectos forestales del registro del MITECO, cuánto prevén absorber y cuánto queda para compensar.');
  }

  measureMap();
  renderViewButtons();
  renderLede();
  renderCortes();
  renderNotes();
  el.avRestore = $('av-restore');
  var fromURL = readURL();
  S.pag = fromURL.pag || 'resumen';
  S.tabla = S.pag === 'promotores' ? 'prom' : 'proj';
  applyPage();
  render();
  if (fromURL.view === 'muni') setMapView('muni');
  if (S.pag === 'metodo' && /^#n-/.test(location.hash)) goNote(location.hash.slice(1));
  renderFavUI();
  renderNotice();
  if (fromURL.open) openSheet(fromURL.open, null);
  window.addEventListener('hashchange', onHash);
  }
})();
