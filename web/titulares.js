// Titulares de los gráficos y composición de la absorción: funciones puras (sin DOM ni estado),
// para poder probarlas en Node (tests/test_titulares.mjs). Devuelven texto plano; quien las usa
// lo escapa. Español con cifras es-ES y sin adjetivos valorativos: el titular dice qué pasa en los
// datos visibles, no si es bueno o malo.
var Titulares = (function () {
  'use strict';

  var MUESTRA_MIN = 10;  // por debajo, no se sacan conclusiones
  var nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
  var nf1 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: 'always' });
  var groupingOk = nf0.format(1234) === '1.234';
  function group(s) {
    return groupingOk ? s : s.replace(/^(-?\d+)/, function (m) { return m.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); });
  }
  function fmt(v) { return group(nf0.format(Math.round(v))); }
  function pct1(a, b) { return group(nf1.format(100 * a / b)) + ' %'; }
  // Porcentaje con un decimal como mucho y sin «,0» (20 % · 19,6 %): para los titulares.
  var nfC = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' });
  function pctC(p) { return group(nfC.format(p)) + '\u00a0%'; }
  // Variación entre años: entera desde el 1 %; con un decimal por debajo («0,4 %»).
  function pctVar(p) {
    var a = Math.abs(p);
    return (a >= 1 || a === 0 ? fmt(a) : group(nf1.format(a))) + ' %';
  }
  function joinY(list) {
    return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' y ' + list[list.length - 1];
  }
  function proyectos(n) { return fmt(n) + (n === 1 ? ' proyecto' : ' proyectos'); }
  function muestra(n) {
    if (!(n > 0)) return 'Ningún proyecto cumple los filtros.';
    if (n < MUESTRA_MIN) return 'Muestra pequeña: ' + proyectos(n) + '.';
    return null;
  }

  // ------------------------------------------------------------ inscripciones por año
  // serie: [{ year, v }] (v en la magnitud elegida), opciones:
  //   metrica: 'n' | 'prev' | 'disp'; n: proyectos de la serie; parcial: año incompleto o null;
  //   corte: fecha de corte (dd/mm/aaaa) para el año parcial.
  // El año parcial no entra en el máximo ni en ninguna comparación.
  var UNIDAD = { n: '', prev: ' t CO₂', disp: ' t CO₂' };
  function cifra(m, v) { return m === 'n' ? proyectos(v) : fmt(v) + UNIDAD[m]; }
  function frasesMax(m, years, v) {
    var ys = joinY(years.map(String));
    if (m === 'n') {
      return years.length === 1 ? 'Las inscripciones alcanzaron su máximo en ' + ys + ', con ' + cifra(m, v) + '.'
        : 'Las inscripciones alcanzaron su máximo, ' + cifra(m, v) + ' por año, en ' + ys + '.';
    }
    if (m === 'prev') {
      return years.length === 1 ? 'La absorción prevista inscrita alcanzó su máximo en ' + ys + ', con ' + cifra(m, v) + '.'
        : 'La absorción prevista inscrita alcanzó su máximo, ' + cifra(m, v) + ' por año, en ' + ys + '.';
    }
    return years.length === 1 ? 'Los proyectos inscritos en ' + ys + ' son los que más toneladas disponibles suman: ' + cifra(m, v) + '.'
      : 'Los proyectos inscritos en ' + ys + ' suman el máximo de toneladas disponibles: ' + cifra(m, v) + ' cada año.';
  }
  function titularAnual(serie, op) {
    op = op || {};
    var m = op.metrica || 'n';
    var vacia = muestra(op.n);
    if (vacia) return vacia;
    var full = (serie || []).filter(function (d) { return d.year !== op.parcial; })
      .slice().sort(function (a, b) { return a.year - b.year; });
    var conDatos = full.filter(function (d) { return d.v > 0; });
    if (!conDatos.length) {
      return op.parcial ? 'Solo hay datos de ' + op.parcial + ', año parcial (hasta el ' + op.corte + ').'
        : (m === 'n' ? 'Ningún proyecto cumple los filtros.' : 'Ningún proyecto filtrado suma' + UNIDAD[m] + '.');
    }
    if (conDatos.length === 1) {
      var u = conDatos[0];
      return (m === 'n' ? 'Todas las inscripciones de años completos son de ' + u.year + ': ' + cifra(m, u.v) + '.'
        : 'Entre los años completos, solo hay datos de ' + u.year + ': ' + cifra(m, u.v) + '.');
    }
    var max = Math.max.apply(null, conDatos.map(function (d) { return d.v; }));
    var tops = conDatos.filter(function (d) { return d.v === max; }).map(function (d) { return d.year; });
    var s = frasesMax(m, tops, max);
    var last = full[full.length - 1];  // último año completo (aunque sea 0)
    if (tops.indexOf(last.year) < 0) {
      var p = 100 * (last.v - max) / max;
      s += ' En ' + last.year + (last.v === 0 ? ', ninguno.' : ', un ' + pctVar(p) + ' menos.');
    } else if (tops.length === 1) {
      var prev = full[full.length - 2];
      if (prev && prev.v > 0) s += ' Es un ' + pctVar(100 * (last.v - prev.v) / prev.v) + ' más que en ' + prev.year + '.';
    }
    return s;
  }

  // ------------------------------------------------------------ mapa y ranking
  // items: [{ nombre, v, n }] (provincias o círculos); opciones:
  //   metrica: 'n' | 'ha' | 'prev' | 'ret' | 'disp' | 'ofert'; filtrado: hay filtros que afectan al mapa;
  //   ambito: ámbito cuando no es el total (p. ej. «del mapa municipal»); masc: los nombres son masculinos.
  var DE = {
    n: 'de los proyectos', ha: 'de la superficie', prev: 'de la absorción prevista',
    ret: 'de las toneladas retiradas', disp: 'de las toneladas disponibles', ofert: 'de las toneladas cedibles con saldo'
  };
  var NINGUNO = {
    n: 'Ningún proyecto cumple los filtros.', ha: 'Ningún proyecto filtrado tiene superficie.',
    prev: 'Ningún proyecto filtrado tiene absorción prevista.', ret: 'Ningún proyecto filtrado tiene toneladas retiradas.',
    disp: 'Ningún proyecto filtrado tiene toneladas disponibles.', ofert: 'Ningún proyecto filtrado tiene toneladas cedibles con saldo.'
  };
  function cola(op) {
    return op.ambito ? ' ' + op.ambito + (op.filtrado ? ' con el filtro actual' : '') : op.filtrado ? ' del filtro actual' : ' del total';
  }
  function prep(items, op) {
    var n = 0, tot = 0;
    items.forEach(function (x) { n += x.n || 0; tot += x.v; });
    var vacia = muestra(n);
    if (vacia) return { texto: vacia };
    if (!(tot > 0)) return { texto: NINGUNO[op.metrica] };
    var sorted = items.filter(function (x) { return x.v > 0; }).slice().sort(function (a, b) { return b.v - a.v; });
    return { sorted: sorted, tot: tot };
  }
  function titularMapa(items, op) {
    op = op || {};
    var p = prep(items || [], op);
    if (p.texto) return p.texto;
    var s = p.sorted, top = s.filter(function (x) { return x.v === s[0].v; });
    var de = DE[op.metrica];
    if (s.length === 1) return s[0].nombre + ' reúne el 100 % ' + de + cola(op) + '.';
    if (top.length > 1) return joinY(top.map(function (x) { return x.nombre; })) + ' concentran el ' + pct1(top[0].v, p.tot) + ' ' + de + cola(op) + (op.masc ? ' cada uno.' : ' cada una.');
    return s[0].nombre + ' concentra el ' + pct1(s[0].v, p.tot) + ' ' + de + cola(op) + '.';
  }
  // Las k primeras (k = 3): sus nombres solo si no hay empate en el corte.
  function titularRanking(items, op) {
    op = op || {};
    var k = op.k || 3, p = prep(items || [], op);
    if (p.texto) return p.texto;
    var s = p.sorted, de = DE[op.metrica], quien = op.quien || 'provincias';
    if (s.length <= k) return 'Solo ' + (s.length === 1 ? '1 ' + quien.replace(/s$/, '') + ' tiene' : fmt(s.length) + ' ' + quien + ' tienen') + ' datos: ' + joinY(s.map(function (x) { return x.nombre; })) + '.';
    var sum = s.slice(0, k).reduce(function (a, x) { return a + x.v; }, 0);
    var empate = s[k - 1].v === s[k].v;
    return 'Las ' + k + ' primeras ' + quien + (empate ? '' : ' (' + joinY(s.slice(0, k).map(function (x) { return x.nombre; })) + ')') +
      ' reúnen el ' + pct1(sum, p.tot) + ' ' + de + cola(op) + '.';
  }

  // ------------------------------------------------------------ composición de la absorción
  // t: { prev, ret, disp, bolsa, n }. Pendiente de emitir = prevista − retiradas − disponibles − bolsa.
  // Si sale negativo, es una anomalía del registro: se devuelve tal cual (no se recorta) con aviso.
  function composicion(t) {
    var pend = t.prev - t.ret - t.disp - t.bolsa;
    var emitidas = t.ret + t.disp + t.bolsa;
    return {
      segmentos: [
        { k: 'ret', nombre: 'Retiradas', v: t.ret },
        { k: 'disp', nombre: 'Disponibles', v: t.disp },
        { k: 'bolsa', nombre: 'Bolsa de garantía', v: t.bolsa },
        { k: 'pend', nombre: 'Pendiente de emitir', v: pend }
      ],
      prev: t.prev, emitidas: emitidas, pendiente: pend,
      anomalia: pend < -0.5 ? 'Retiradas, disponibles y bolsa suman ' + fmt(emitidas) + ' t, ' + fmt(-pend) + ' t más que la prevista (' + fmt(t.prev) + ' t).' : null
    };
  }
  function titularEstado(t) {
    var vacia = muestra(t.n);
    if (vacia) return vacia;
    if (!(t.prev > 0)) return 'Ningún proyecto filtrado tiene absorción prevista.';
    var c = composicion(t);
    if (c.anomalia) return 'Las unidades emitidas superan la absorción prevista: revisa la anomalía.';
    var e = partes(t);
    if (e.pend === 0) return 'El MITECO ya ha habilitado el ' + pctC(100) + ' de lo previsto.';
    return 'El MITECO habilita por adelantado el ' + pctC(e.emit) + ' de lo previsto; el ' + pctC(e.pend) +
      ' restante espera una metodología ex post que aún no se ha publicado.';
  }
  // Emitido y pendiente en % de la prevista, a un decimal; el pendiente es el complemento del
  // emitido ya redondeado, para que los dos sumen 100 en el titular.
  function partes(t) {
    var c = composicion(t);
    var emit = Math.round(1000 * c.emitidas / t.prev) / 10;
    return { emit: emit, pend: Math.round(10 * (100 - emit)) / 10, c: c };
  }
  // Debajo del titular: cómo se reparte lo ya emitido entre disponible o retirada y la bolsa.
  function subEstado(t) {
    if (muestra(t.n) || !(t.prev > 0)) return '';
    var e = partes(t);
    if (e.c.anomalia || !(e.c.emitidas > 0)) return '';
    var bol = Math.round(100 * t.bolsa / e.c.emitidas);
    return 'De ese ' + pctC(e.emit) + ', ≈\u00a0' + pctC(100 - bol) + ' disponible o retirada y ≈\u00a0' + pctC(bol) + ' a la bolsa de garantía.';
  }
  function lineaEstado(t) {
    if (!(t.prev > 0)) return '';
    var c = composicion(t);
    return fmt(t.prev) + ' t previstas, de las cuales el ' + pct1(c.emitidas, t.prev) +
      ' ya existe como unidad (retiradas, disponibles o en la bolsa de garantía).';
  }

  // ------------------------------------------------------------ concentración (Pareto)
  // items: [{ v, … }] (los proyectos filtrados). Se ordenan de mayor a menor; a igual valor se
  // conserva el orden de entrada. Los valores ≤ 0 cuentan como «sin X» y van al final.
  // k = cuántos proyectos hacen falta, de mayor a menor, para llegar a frac (0,5) del total.
  function concentracion(items, frac) {
    frac = frac || 0.5;
    var orden = (items || []).map(function (x, i) { return { x: x, i: i, v: x.v > 0 ? x.v : 0 }; })
      .sort(function (a, b) { return b.v - a.v || a.i - b.i; });
    var n = orden.length, cum = new Array(n), acc = 0, nPos = 0;
    for (var j = 0; j < n; j++) { acc += orden[j].v; cum[j] = acc; if (orden[j].v > 0) nPos++; }
    var total = acc, k = 0;
    if (total > 0) {
      var meta = frac * total - total * 1e-12;  // tolerancia de coma flotante
      while (cum[k] < meta) k++;
      k++;
    }
    return {
      orden: orden.map(function (o) { return o.x; }), cum: cum, total: total, n: n,
      nPos: nPos, nZero: n - nPos, k: k, parte: k ? cum[k - 1] / total : 0, frac: frac
    };
  }
  var QUE = { prev: 'la absorción prevista', disp: 'las toneladas disponibles', ret: 'las toneladas retiradas' };
  // «N proyectos (x % del total) concentran la mitad de la absorción prevista.»
  function titularConcentracion(c, op) {
    op = op || {};
    var m = op.metrica || 'prev';
    var vacia = muestra(c.n);
    if (vacia) return vacia;
    if (!(c.total > 0)) return NINGUNO[m];
    var de = (op.filtrado ? ' de los filtrados' : ' del total');
    return (c.k === 1 ? '1 proyecto (' + pct1(1, c.n) + de + ') concentra' : fmt(c.k) + ' proyectos (' + pct1(c.k, c.n) + de + ') concentran') +
      ' la mitad de ' + QUE[m] + '.';
  }

  // ------------------------------------------------------------ avisos de calidad del dato
  // Devuelven { titulo, texto } en texto plano, o null si no hay nada que avisar. Con filtros
  // (filtrado), dicen expresamente que hablan del conjunto filtrado.
  function cuantos(n, uno, varios) { return fmt(n) + ' ' + (n === 1 ? uno : varios); }
  function ambito(t) { return t.filtrado ? 'De los ' + proyectos(t.n) + ' filtrados, ' : 'De los ' + proyectos(t.n) + ', '; }

  // t: { n, sinUbicar, multi, filtrado }
  function avisoUbicacion(t) {
    var s = 'Cada proyecto se sitúa en el centro de su municipio (o en el punto medio de sus municipios, si nombra varios). El MITECO no publica las parcelas.';
    if (t.n > 0) {
      s += ' ' + ambito(t) + (t.sinUbicar ? cuantos(t.sinUbicar, 'queda', 'quedan') + ' sin ubicar a municipio (no salen en el mapa municipal)' : 'ninguno queda sin ubicar a municipio') +
        ' y ' + (t.multi ? cuantos(t.multi, 'se reparte', 'se reparten') + ' entre varios municipios.' : 'ninguno se reparte entre varios municipios.');
    }
    return { titulo: 'Posición aproximada', texto: s };
  }

  // Par de años consecutivos con más casos (a igualdad, el primero). porAnio: { año: n }.
  function parConsecutivo(porAnio) {
    var ys = Object.keys(porAnio || {}).map(Number).filter(function (y) { return porAnio[y] > 0; }).sort(function (a, b) { return a - b; });
    if (!ys.length) return null;
    var total = ys.reduce(function (a, y) { return a + porAnio[y]; }, 0);
    if (ys.length === 1) return { desde: ys[0], hasta: ys[0], n: total, total: total };
    var best = null;
    ys.forEach(function (y) {
      var n2 = porAnio[y] + (porAnio[y + 1] || 0);
      if (!best || n2 > best.n) best = { desde: y, hasta: y + 1, n: n2, total: total };
    });
    if (!(porAnio[best.hasta] > 0)) best.hasta = best.desde;
    return best;
  }
  // t: { n, sinDato, conSaldo, tSaldo, porAnio (sin dato por año de inscripción), filtrado }
  function avisoCesion(t) {
    if (!(t.sinDato > 0)) return null;
    var sd = t.sinDato, s = (t.filtrado ? ambito(t) + cuantos(sd, 'no indica', 'no indican') : cuantos(sd, 'proyecto no indica', 'proyectos no indican')) +
      ' si cede' + (sd === 1 ? '' : 'n') + ' toneladas a terceros; ';
    if (!t.conSaldo) s += sd === 1 ? 'no tiene saldo disponible.' : 'ninguno tiene saldo disponible.';
    else if (sd === 1) s += 'tiene saldo (' + fmt(t.tSaldo) + ' t), por confirmar con el promotor.';
    else s += (t.conSaldo === sd ? 'todos tienen' : cuantos(t.conSaldo, 'de ellos tiene', 'de ellos tienen')) + ' saldo (' + fmt(t.tSaldo) + ' t), por confirmar con el promotor.';
    var p = sd >= MUESTRA_MIN ? parConsecutivo(t.porAnio) : null;
    if (p && p.n / p.total >= 0.5) {
      var cuando = p.desde === p.hasta ? 'en ' + p.desde : 'en ' + p.desde + '–' + p.hasta;
      s += p.n === p.total ? ' Todos se inscribieron ' + cuando + '.'
        : ' ' + fmt(p.n) + ' de los ' + fmt(p.total) + ' (' + fmt(100 * p.n / p.total) + ' %) se inscribieron ' + cuando + '.';
    }
    return { titulo: 'Cesión sin dato', texto: s };
  }
  // t: { pmin, pmax, filtrado }
  function avisoExAnte(t) {
    var r = !(t.pmin > 0) ? '' : ' (' + (t.pmin === t.pmax ? t.pmin : t.pmin + '–' + t.pmax) + ' años' + (t.filtrado ? ' en los proyectos filtrados' : '') + ')';
    return {
      titulo: 'Las toneladas son ex ante',
      texto: 'La absorción prevista es una estimación hecha al inscribir cada proyecto para todo su periodo de permanencia' + r +
        ', no toneladas medidas. Las disponibles y las retiradas salen de esa estimación: no son toneladas ya absorbidas y verificadas.'
    };
  }

  var api = {
    MUESTRA_MIN: MUESTRA_MIN, fmt: fmt, pct1: pct1,
    titularAnual: titularAnual, titularMapa: titularMapa, titularRanking: titularRanking,
    composicion: composicion, titularEstado: titularEstado, subEstado: subEstado, lineaEstado: lineaEstado,
    concentracion: concentracion, titularConcentracion: titularConcentracion,
    parConsecutivo: parConsecutivo, avisoUbicacion: avisoUbicacion, avisoCesion: avisoCesion, avisoExAnte: avisoExAnte,
    // Un solo punto de entrada, como pide la especificación: titular(serie, { tipo, … }).
    titular: function (serie, op) {
      var tipo = (op && op.tipo) || 'anual';
      return tipo === 'mapa' ? titularMapa(serie, op) : tipo === 'ranking' ? titularRanking(serie, op)
        : tipo === 'estado' ? titularEstado(serie) : tipo === 'concentracion' ? titularConcentracion(concentracion(serie), op)
        : titularAnual(serie, op);
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();
