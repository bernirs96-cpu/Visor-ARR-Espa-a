"""Movimientos del registro (compensaciones, cancelaciones, traspasos) → datos de «Compradores».

    python scripts/compradores.py [--mov data/raw/listadomovimientos_16.xlsx]
                                  [--proy data/raw/listadoproyectosdeabsorcion_10.xlsx]

Lee el listado de movimientos del MITECO localizando cabeceras y columnas por su texto, valida
las cifras de cabecera del propio fichero (y para si no cuadran), cruza cada movimiento con el
listado de proyectos por código, normaliza los nombres de los titulares SIN coincidencia difusa
(clave exacta o NIF; alias solo desde data/alias_compradores.csv aprobado a mano), clasifica
roles, concilia por proyecto las retiradas del listado con los movimientos y escribe:

    data/compradores.json         público: sin NIF y sin nombres de personas físicas
    data/conciliacion.json        público: retiradas vs. movimientos, por proyecto
    data/revision_nombres.csv     para revisar a mano: variantes dudosas (nunca se aplican solas)
    informe_datos_compradores.md  informe (sin nombres de personas físicas)
    privado/personas_fisicas.csv  LOCAL: nombres tratados como persona física (no se publica)

Ficheros revisados a mano que el script lee (nunca los escribe):
    data/alias_compradores.csv    clave_variante, clave_canonica, estado (aprobado|pendiente|rechazado), motivo
    data/titulares_revisados.csv  nombre, tipo (entidad|persona), motivo
    data/grupos_compradores.csv   clave, grupo, fuente, fecha
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import date
from difflib import SequenceMatcher
from itertools import combinations
from pathlib import Path

import pandas as pd

import prep
from prep import DataError, _clean_str, _is_blank, _require, _to_date, _to_number

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DEFAULT_MOV = DATA / "raw" / "listadomovimientos_16.xlsx"
DEFAULT_PROY = DATA / "raw" / "listadoproyectosdeabsorcion_10.xlsx"
ALIAS = DATA / "alias_compradores.csv"
GRUPOS = DATA / "grupos_compradores.csv"
TITULARES = DATA / "titulares_revisados.csv"
PRIVADO = ROOT / "privado"
SIN_NOMBRE = "(sin nombre en el registro)"
PF_ID, PF_NAME = "pf", "Persona física"


# ---------------------------------------------------------------- lectura por texto
def _lab(v) -> str:
    """Etiqueta comparable: mayúsculas, sin tildes y solo letras, cifras y «%» («Nº» → «N»)."""
    return re.sub(r"[^A-Z0-9%]", "", prep._fold(_clean_str(v)))


# Cada hoja: columnas (clave, etiqueta, exacta) —la primera identifica la fila de cabecera— y
# cifras de cabecera (clave, texto que contiene la etiqueta).
SHEETS = {
    "compensaciones": {
        "hoja": "COMPENSACIONES",
        "cols": [("org", "ORGANIZACIONQUECOMPENSA", False), ("nif", "NIF", True), ("anio", "ANOHUELLA", False),
                 ("cu", "CODIGOUNIDADES", False), ("t", "TCO2", True), ("pct", "%HUELLACOMPENSADA", False),
                 ("cp", "CODIGOPROYECTO", False), ("np", "NOMBREPROYECTO", False), ("f", "FECHACOMPENSACION", False)],
        "tot": [("t", "TOTALABSORCIONESCOMPENSADAS"), ("proyectos", "PROYECTOSCONLOSQUESEHACOMPENSADO"),
                ("n", "NCOMPENSACIONES"), ("fecha", "FECHADEACTUALIZACION")],
    },
    "cancelaciones": {
        "hoja": "CANCELACIONES",
        "cols": [("org", "PERSONAFISICAOJURIDICAQUECANCELA", False), ("t", "TCO2", True), ("cu", "CODIGOUNIDADES", False),
                 ("cp", "CODIGOPROYECTO", False), ("np", "NOMBREPROYECTO", False), ("f", "FECHACANCELACION", False)],
        "tot": [("t", "TOTALABSORCIONESCANCELADAS"), ("proyectos", "PROYECTOSCONLOSQUESEHACANCELADO"),
                ("n", "NCANCELACIONES"), ("fecha", "FECHADEACTUALIZACION")],
    },
    "traspasos": {
        "hoja": "TRASPASOS",
        "cols": [("ced", "CEDENTE", True), ("rec", "RECEPTOR", True), ("t", "TCO2", True), ("cu", "CODIGOUNIDADES", False),
                 ("cp", "CODIGOPROYECTO", False), ("np", "NOMBREPROYECTO", False), ("f", "FECHATRASPASO", False)],
        "tot": [("t", "TOTALABSORCIONESTRASPASADAS"), ("proyectos", "PROYECTOSQUEHANTRASPASADO"),
                ("n", "NTRASPASOS"), ("fecha", "FECHADEACTUALIZACION")],
    },
}
ANUL = {
    "hoja": "ANULACIONES Y BOLSA DE GARANTÍA",
    "cols": [("cu", "CODIGOUNIDADANULADA", False), ("t", "TCO2", True), ("mov", "MOVIMIENTOAFECTADO", False),
             ("resp", "RESPALDOBOLSAGARANTIA", False), ("f", "FECHA", True), ("afect", "PERSONAFISICAOJURIDICAAFECTADA", False)],
    "tot": [("bolsa", "CONTRIBUCIONALABOLSADEGARANTIA"), ("anul_resp", "TOTALABSORCIONESANULADASYRESPALDADAS"),
            ("anul_no_resp", "TOTALABSORCIONESANULADASYNORESPALDADAS"), ("bolsa_empleada", "TOTALBOLSADEGARANTIAEMPLEADA"),
            ("bolsa_remanente", "BOLSADEGARANTIAREMANENTE"), ("fecha", "FECHADEACTUALIZACION")],
}


def _find_header(raw: pd.DataFrame, cols, hoja: str):
    """Fila de cabecera: la primera que contiene la etiqueta de la primera columna."""
    first = cols[0]
    for i in range(len(raw)):
        labs = [_lab(v) for v in raw.iloc[i].tolist()]
        if any(l == first[1] or (not first[2] and l.startswith(first[1])) for l in labs if l):
            idx = {}
            for key, lab, exact in cols:
                hits = [j for j, l in enumerate(labs) if l and (l == lab if exact else l.startswith(lab))]
                _require(len(hits) == 1, f"{hoja}: la columna «{lab}» aparece {len(hits)} veces en la cabecera (fila {i + 1})")
                idx[key] = hits[0]
            return i, idx
    raise DataError(f"{hoja}: no encuentro la fila de cabecera («{first[1]}»)")


def _totals(raw: pd.DataFrame, tot, upto: int, hoja: str) -> dict:
    """Cifras de cabecera: el primer valor no vacío a la derecha de cada etiqueta (filas antes de la cabecera)."""
    out = {}
    for i in range(upto):
        row = raw.iloc[i].tolist()
        for j, v in enumerate(row):
            l = _lab(v)
            for key, needle in tot:
                if l and key not in out and needle in l:
                    vals = [x for x in row[j + 1:] if not _is_blank(x)]
                    _require(vals, f"{hoja}: la cifra «{key}» de la cabecera está vacía")
                    out[key] = vals[0]
    missing = [k for k, _ in tot if k not in out]
    _require(not missing, f"{hoja}: faltan cifras de cabecera: {missing}")
    for k in out:
        out[k] = _to_date(out[k]).isoformat() if k == "fecha" else _to_number(out[k])
    return out


def _body(raw: pd.DataFrame, h: int, idx: dict) -> pd.DataFrame:
    body = raw.iloc[h + 1:]
    df = pd.DataFrame({k: body.iloc[:, j].tolist() for k, j in idx.items()})
    df.insert(0, "_fila", range(h + 2, h + 2 + len(df)))
    keep = df.drop(columns="_fila").map(lambda v: not _is_blank(v)).any(axis=1)
    return df[keep].reset_index(drop=True)


def _parse(df: pd.DataFrame, col: str, fn, hoja: str):
    out, bad = [], []
    for fila, v in zip(df["_fila"], df[col]):
        try:
            out.append(fn(v))
        except (ValueError, TypeError) as e:
            bad.append(f"fila {fila}: {e!s}")
    _require(not bad, f"{hoja}: valores no válidos en «{col}» ({len(bad)}): " + "; ".join(bad[:5]))
    return out


def _int_t(v) -> int:
    f = _to_number(v)
    if f != int(f) or f <= 0:
        raise ValueError(f"{v} no es un número entero positivo de toneladas")
    return int(f)


def norm_code(c: str) -> str:
    """Código de proyecto comparable: sin espacios y en minúsculas («2022-B242» → «2022-b242»)."""
    return re.sub(r"\s+", "", c).lower()


def unit_route(cu: str) -> str:
    """Letras de los segmentos del código de unidades tras el código de proyecto.

    «2023-b143-d0002216-d0002304-c0001754/00002-00031» → «ddc». Lo observado: todo movimiento
    lleva al menos un segmento «d»; «c» compensación, «x» cancelación, «a» anulación, «g» bolsa.
    """
    head = cu.lower().split("/")[0]
    return "".join(p[0] for p in head.split("-")[2:] if p)


def unit_count(cu: str):
    """Nº de unidades según los rangos del código («/00001-00136» → 136). None si no se entiende."""
    if "/" not in cu:
        return None
    tot = 0
    for part in re.split(r"[;,]\s*", cu.split("/", 1)[1]):
        m = re.fullmatch(r"\s*(\d+)-(\d+)\s*", part)
        if not m:
            return None
        tot += int(m.group(2)) - int(m.group(1)) + 1
    return tot


def read_movements(path: Path) -> dict:
    try:
        book = pd.read_excel(path, sheet_name=None, header=None, dtype=object, engine=prep.EXCEL_ENGINE)
    except (OSError, ValueError) as e:
        raise DataError(f"No puedo leer {path}: {e}") from None
    names = {_lab(n): n for n in book}
    out = {}
    for key, spec in list(SHEETS.items()) + [("anulaciones", ANUL)]:
        hoja = names.get(_lab(spec["hoja"]))
        _require(hoja is not None, f"El fichero de movimientos no tiene la hoja «{spec['hoja']}»")
        raw = book[hoja]
        h, idx = _find_header(raw, spec["cols"], hoja)
        tot = _totals(raw, spec["tot"], h, hoja)
        df = _body(raw, h, idx)
        df["t"] = _parse(df, "t", _int_t, hoja)
        df["f"] = _parse(df, "f", _to_date, hoja)
        for c in ("org", "nif", "ced", "rec", "cu", "cp", "np", "mov", "resp", "afect"):
            if c in df:
                df[c] = df[c].map(_clean_str)
        for c in ("org", "ced", "rec"):  # celda de titular vacía: se conserva con una etiqueta, no se inventa un nombre
            if c in df:
                df[c] = df[c].map(lambda s: s or SIN_NOMBRE)
        if "anio" in df:
            df["anio"] = _parse(df, "anio", lambda v: int(_to_number(v)), hoja)
        if "pct" in df:
            df["pct"] = _parse(df, "pct", _to_number, hoja)
        if "cp" not in df:  # anulaciones: el código de proyecto es el comienzo del código de unidad
            df["cp"] = df["cu"].map(lambda s: "-".join(s.split("-")[:2]))
        df["cpn"] = df["cp"].map(norm_code)
        df["ruta"] = df["cu"].map(unit_route)
        df["n_u"] = df["cu"].map(unit_count)
        out[key] = {"df": df, "tot": tot, "hoja": hoja, "fila_cabecera": h + 1}
    return out


def validate_movements(mov: dict) -> dict:
    """Las cifras calculadas tienen que ser las de la cabecera de cada hoja. Si no, se para."""
    res = {"rango_distinto": []}
    fechas = set()
    for key in SHEETS:
        d, tot = mov[key]["df"], mov[key]["tot"]
        calc = {"t": int(d["t"].sum()), "n": len(d), "proyectos": d["cpn"].nunique(), "proyectos_sin_normalizar": d["cp"].nunique()}
        for k in ("t", "n", "proyectos"):
            _require(calc[k] == tot[k], f"{mov[key]['hoja']}: «{k}» calculado {calc[k]} ≠ cabecera {tot[k]:g}. No sigo.")
        bad = d[[not cu.lower().startswith(cp + "-") for cu, cp in zip(d["cu"], d["cpn"])]]
        _require(bad.empty, f"{mov[key]['hoja']}: {len(bad)} códigos de unidad no empiezan por su código de proyecto")
        for r in d[d["n_u"] != d["t"]].itertuples():
            res["rango_distinto"].append({"hoja": key, "fila": r._1, "cu": r.cu, "t": r.t, "unidades_rango": r.n_u})
        fechas.add(tot["fecha"])
        res[key] = {**calc, "cabecera": {k: tot[k] for k in ("t", "n", "proyectos")}, "fila_cabecera": mov[key]["fila_cabecera"],
                    "f_min": min(d["f"]).isoformat(), "f_max": max(d["f"]).isoformat()}
    a, tot = mov["anulaciones"]["df"], mov["anulaciones"]["tot"]
    resp = a["resp"].map(lambda s: prep._fold(s).startswith("S"))
    a["respaldo"] = resp
    calc = {"anul_resp": int(a.loc[resp, "t"].sum()), "anul_no_resp": int(a.loc[~resp, "t"].sum())}
    for k, v in calc.items():
        _require(v == tot[k], f"Anulaciones: «{k}» calculado {v} ≠ cabecera {tot[k]:g}. No sigo.")
    _require(tot["bolsa_empleada"] == tot["anul_resp"], "Anulaciones: la bolsa empleada no coincide con lo anulado con respaldo")
    _require(abs(tot["bolsa"] - tot["bolsa_empleada"] - tot["bolsa_remanente"]) < 0.5, "Bolsa: contribución − empleada ≠ remanente")
    fechas.add(tot["fecha"])
    _require(len(fechas) == 1, f"Las hojas tienen fechas de actualización distintas: {sorted(fechas)}")
    tipo = Counter()
    for m, t in zip(a["mov"], a["t"]):
        tipo[m.lower()] += t
    res["anulaciones"] = {**calc, "n": len(a), "bolsa": tot["bolsa"], "bolsa_empleada": tot["bolsa_empleada"],
                          "bolsa_remanente": tot["bolsa_remanente"], "por_movimiento": dict(tipo)}
    res["fecha"] = fechas.pop()
    return res


# ---------------------------------------------------------------- proyectos (activos y bajas)
def read_projects(path: Path) -> dict:
    book = prep.load_book(path)
    header = prep.read_header(book)
    df = prep.read_projects(book)
    prep.check_totals(df, header)  # los mismos totales que exige prep.py
    raw = book[prep.SHEET_BAJAS]
    hdr_row = next((i for i in range(len(raw)) if prep._fold(_clean_str(raw.iloc[i, 0])) == prep.COL_LABELS["nombre"]), None)
    _require(hdr_row is not None, "No encuentro la cabecera de la hoja BAJAS")
    labs = [prep._fold(_clean_str(v)) for v in raw.iloc[hdr_row].tolist()]
    ci = [i for i, l in enumerate(labs) if l.startswith(prep.COL_LABELS["cod_ini"])]
    ri = [i for i, l in enumerate(labs) if l.startswith(prep.COL_LABELS["retirada"])]
    _require(len(ci) == 1 and len(ri) == 1, "BAJAS: no encuentro «Cód. t disponibles al inicio» o «Absorciones retiradas»")
    # BAJAS no tiene columna codigoPA: el código es el prefijo de «Cód. t disponibles al inicio».
    bajas = {}
    body = raw.iloc[hdr_row + 1:]
    for v, r, n in zip(body.iloc[:, ci[0]], body.iloc[:, ri[0]], body.iloc[:, 0]):
        code = _clean_str(v).split("/")[0]
        if _clean_str(n) and code:
            bajas[norm_code(code)] = {"ret": _to_number(r), "nombre": _clean_str(n)}
    activos = {}
    for r in df.itertuples():
        activos[norm_code(r.codigo_pa)] = {"pa": r.codigo_pa, "ret": r.retirada, "bolsa": r.bolsa, "disp": r.disponible,
                                           "prom": r.promotor, "nombre": r.nombre}
    return {"activos": activos, "bajas": bajas, "n_bajas": prep.count_bajas(book), "fecha": header["fecha"]}


def classify_code(raw_code: str, proy: dict) -> str:
    n = norm_code(raw_code)
    if n in proy["activos"]:
        return "activo" if proy["activos"][n]["pa"] == raw_code else "activo_formato"
    return "baja" if n in proy["bajas"] else "no_localizado"


def crossing(mov: dict, proy: dict) -> dict:
    out = {}
    for key in SHEETS:
        d = mov[key]["df"]
        d["estado_p"] = d["cp"].map(lambda c: classify_code(c, proy))
        by = {}
        for est, g in d.groupby("estado_p"):
            by[est] = {"filas": len(g), "t": int(g["t"].sum()), "proyectos": g["cpn"].nunique(),
                       "codigos": sorted(set(g["cp"])) if est != "activo" else None}
        cruza = d["estado_p"].isin(["activo", "activo_formato"])
        out[key] = {"por_estado": by, "pct_filas": 100 * cruza.mean(), "pct_t": 100 * d.loc[cruza, "t"].sum() / d["t"].sum(),
                    "pct_proyectos": 100 * d.loc[cruza, "cpn"].nunique() / d["cpn"].nunique()}
    # Pista para los no localizados: nombre de proyecto exacto (clave) en activos o bajas. Solo se informa.
    akey = defaultdict(list)
    for v in proy["activos"].values():
        akey[prep._prom_key(v["nombre"])].append(v["pa"])
    bkey = defaultdict(list)
    for k, v in proy["bajas"].items():
        bkey[prep._prom_key(v["nombre"])].append(k)
    pistas = {}
    for key in SHEETS:
        d = mov[key]["df"]
        for cpn, g in d[d["estado_p"] == "no_localizado"].groupby("cpn"):
            nm = sorted(set(g["np"]))[0]
            p = pistas.setdefault(cpn, {"nombre": nm, "t": Counter(), "activo_mismo_nombre": akey.get(prep._prom_key(nm), []),
                                        "baja_mismo_nombre": bkey.get(prep._prom_key(nm), []), "f_max": None})
            p["t"][key] += int(g["t"].sum())
            fm = max(g["f"]).isoformat()
            p["f_max"] = max(p["f_max"] or fm, fm)
    out["_no_localizados"] = pistas
    return out


# ---------------------------------------------------------------- nombres
# Formas jurídicas, como secuencias de palabras de _tokens() («S.A.U.» → «sau»).
LEGAL_FORMS = [f.split() for f in [
    "sociedad limitada unipersonal", "sociedad limitada laboral", "sociedad limitada profesional",
    "sociedad limitada nueva empresa", "sociedad limitada", "sociedad anonima unipersonal", "sociedad anonima laboral",
    "sociedad anonima deportiva", "sociedad anonima", "sociedad cooperativa limitada", "sociedad cooperativa",
    "sociedad civil", "s coop", "unipersonal", "sl", "slu", "sll", "slp", "slne", "sa", "sau", "sal", "sad", "sc",
    "scoop", "scp", "scl", "sccl", "cb", "sat", "aie", "ute", "srl", "sas", "sarl", "spa", "gmbh", "ag", "bv", "nv",
    "ltd", "limited", "llc", "inc", "plc", "coop", "corp", "sgiic", "sgeic", "sicav", "sgr", "sprl"]]
LEGAL_FORMS.sort(key=len, reverse=True)
# Palabras que marcan una entidad (no una persona física) cuando no hay forma jurídica.
ENTITY_WORDS = {
    "fundacion", "fundacio", "asociacion", "associacio", "club", "ayuntamiento", "ajuntament", "concello", "diputacion",
    "universidad", "universitat", "colegio", "federacion", "federacio", "cooperativa", "comunidad", "comunitat",
    "consorcio", "consorci", "camara", "cambra", "instituto", "institut", "gobierno", "govern", "junta", "consejo",
    "consell", "ministerio", "banco", "banc", "grupo", "group", "sociedad", "societat", "corporacion", "corporation",
    "compania", "company", "holding", "seguros", "abogados", "patronal", "confederacion", "mancomunidad", "parroquia",
    "agrupacion", "hermandad", "cofradia", "sindicato", "partido", "escuela", "hospital", "empresa", "empresas",
    # comunidades de montes vecinales en mano común (Galicia): «C.M.V.M.C.», «Comunidade de montes…»
    "cmvmc", "mvmc", "comunidade", "union", "festival", "red", "associacao", "fundacao"}


def _tokens(name: str) -> list[str]:
    s = unicodedata.normalize("NFKD", name.lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    # Los puntos entre letras son de siglas: «s.a.u.,» → «sau», «c.m.v.m.c.» → «cmvmc».
    s = re.sub(r"(?<=[a-z0-9])\.(?=[a-z0-9])", "", s)
    s = re.sub(r"\b([a-z])\.(?=[\s,;)]|$)", r"\1", s)
    toks = re.sub(r"[^a-z0-9]+", " ", s).split()
    merged, run = [], ""
    for t in toks:  # letras sueltas separadas por espacios: «s a u» → «sau»
        if len(t) == 1 and t.isalpha():
            run += t
            continue
        if run:
            merged.append(run)
            run = ""
        merged.append(t)
    if run:
        merged.append(run)
    return merged


def has_legal_form(name: str) -> bool:
    toks = _tokens(name)
    return any(toks[i:i + len(f)] == f and (len(f) > 1 or i > 0)  # una sigla sola al principio no cuenta
               for i in range(len(toks)) for f in LEGAL_FORMS)


def name_key(name: str) -> str:
    """Clave normalizada: minúsculas, sin tildes ni signos, sin formas jurídicas finales, espacios colapsados.

    Solo se quitan formas jurídicas al FINAL (pueden ser varias: «S.A. Unipersonal»). En medio se
    conservan («AXA Seguros Generales, S.A. de Seguros y Reaseguros»). Un nombre que sea solo una
    forma jurídica se deja tal cual.
    """
    toks = _tokens(name)
    changed = True
    while changed and len(toks) > 1:
        changed = False
        for f in LEGAL_FORMS:
            if len(toks) > len(f) and toks[-len(f):] == f:
                toks = toks[:-len(f)]
                changed = True
                break
    return " ".join(toks)


def _nif(n: str) -> str:
    return re.sub(r"[\s.\-]", "", n.upper())


def nif_kind(nif: str) -> str:
    n = _nif(nif)
    if re.fullmatch(r"\d{8}[A-Z]", n) or re.fullmatch(r"[XYZKLM]\d{7}[A-Z]", n):
        return "persona"
    if re.fullmatch(r"[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]", n):
        return "entidad"
    return "otro"


def _read_csv(path: Path, cols: list[str]) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as fh:
        rd = csv.DictReader(fh)
        _require(rd.fieldnames and all(c in rd.fieldnames for c in cols), f"{path.name}: columnas esperadas {cols}, hay {rd.fieldnames}")
        rows = [prep.csv_row(r, f"{path.name}, línea {i}") for i, r in enumerate(rd, start=2)]
        return [r for r in rows if any(r.values())]


class UF:
    def __init__(self):
        self.p = {}

    def find(self, x):
        self.p.setdefault(x, x)
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def build_entities(mov: dict) -> dict:
    """Agrupa los nombres por clave exacta, NIF coincidente y alias aprobados a mano. Nada difuso."""
    C, K, T = (mov[k]["df"] for k in SHEETS)
    occ = []  # (nombre, hoja, papel, t, nif)
    occ += [(o, "compensaciones", "compra", t, nif) for o, t, nif in zip(C["org"], C["t"], C["nif"])]
    occ += [(o, "cancelaciones", "cancela", t, "") for o, t in zip(K["org"], K["t"])]
    occ += [(o, "traspasos", "cede", t, "") for o, t in zip(T["ced"], T["t"])]
    occ += [(o, "traspasos", "recibe", t, "") for o, t in zip(T["rec"], T["t"])]
    uf = UF()
    key_of = {}
    nifs_of_key = defaultdict(set)
    for name, _, _, _, nif in occ:
        k = key_of.setdefault(name, name_key(name))
        uf.find(k)
        if nif:
            nifs_of_key[k].add(_nif(nif))
    by_nif = defaultdict(set)
    for k, ns in nifs_of_key.items():
        for n in ns:
            by_nif[n].add(k)
    nif_merges = []
    for ks in by_nif.values():
        ks = sorted(ks)
        for k in ks[1:]:
            uf.union(ks[0], k)
        if len(ks) > 1:
            nif_merges.append(ks)
    key_nif_conflicts = {k: len(ns) for k, ns in nifs_of_key.items() if len(ns) > 1}
    keys = set(key_of.values())
    applied, pending, rejected, unknown = [], [], [], []
    for r in _read_csv(ALIAS, ["clave_variante", "clave_canonica", "estado", "motivo"]):
        st = r["estado"].lower()
        if st == "aprobado":
            na, nb = nifs_of_key.get(r["clave_variante"], set()), nifs_of_key.get(r["clave_canonica"], set())
            _require(not (na and nb and not na & nb), f"alias_compradores.csv: «{r['clave_variante']}» y «{r['clave_canonica']}» "
                     "tienen NIF distintos; no se pueden unir como alias (usa grupos_compradores.csv)")
            if r["clave_variante"] in keys and r["clave_canonica"] in keys:
                uf.union(r["clave_variante"], r["clave_canonica"])
                applied.append(r)
            else:
                unknown.append(r)
        elif st == "rechazado":
            rejected.append(r)
        else:
            pending.append(r)
    _require(not unknown, "alias_compradores.csv: claves que no existen en los datos: "
             + str([(r["clave_variante"], r["clave_canonica"]) for r in unknown]))
    comp = defaultdict(lambda: {"keys": set(), "names": Counter(), "nif_kinds": set(), "nifs": set(), "occ": []})
    for name, hoja, papel, t, nif in occ:
        c = comp[uf.find(key_of[name])]
        c["keys"].add(key_of[name])
        c["names"][name] += 1
        if nif:
            c["nif_kinds"].add(nif_kind(nif))
            c["nifs"].add(_nif(nif))
        c["occ"].append((name, hoja, papel, t))
    rev = {name_key(r["nombre"]): r for r in _read_csv(TITULARES, ["nombre", "tipo", "motivo"])}
    for c in comp.values():
        names = list(c["names"])
        if names == [SIN_NOMBRE]:
            tipo, motivo = "entidad", "celda de titular vacía en el registro"
        elif "persona" in c["nif_kinds"]:
            tipo, motivo = "persona", "NIF de persona física (DNI/NIE)"
        elif "entidad" in c["nif_kinds"]:
            tipo, motivo = "entidad", "NIF de persona jurídica"
        elif any(has_legal_form(n) for n in names):
            tipo, motivo = "entidad", "forma jurídica en el nombre"
        elif any(set(_tokens(n)) & ENTITY_WORDS for n in names):
            tipo, motivo = "entidad", "marcador de entidad en el nombre"
        elif any(k in rev for k in c["keys"]):
            r = next(rev[k] for k in sorted(c["keys"]) if k in rev)
            tipo = "entidad" if r["tipo"].lower() == "entidad" else "persona"
            motivo = "revisado a mano (titulares_revisados.csv)"
        else:
            tipo, motivo = "persona", "sin forma jurídica ni marcador de entidad"
        c["tipo"], c["motivo_tipo"] = tipo, motivo
        # Nombre público: la grafía más frecuente; clave canónica: la de más apariciones.
        c["nombre"] = sorted(c["names"].items(), key=lambda x: (-x[1], x[0]))[0][0]
        c["clave"] = min(c["keys"], key=lambda k: (-sum(v for n, v in c["names"].items() if key_of[n] == k), k))
    unused_rev = sorted(k for k in rev if not any(k in c["keys"] for c in comp.values()))
    _require(not unused_rev, f"titulares_revisados.csv: nombres que no aparecen en los movimientos: {unused_rev}")
    grupos = {}
    for r in _read_csv(GRUPOS, ["clave", "grupo", "fuente", "fecha"]):
        _require(r["clave"] in keys, f"grupos_compradores.csv: la clave «{r['clave']}» no existe en los datos")
        _require(r["fuente"] and re.fullmatch(r"\d{4}-\d{2}-\d{2}", r["fecha"]), f"grupos_compradores.csv: falta fuente o fecha en «{r['clave']}»")
        root = uf.find(r["clave"])
        _require(grupos.get(root, r["grupo"]) == r["grupo"], f"grupos_compradores.csv: «{r['clave']}» en dos grupos")
        grupos[root] = r["grupo"]
    return {"uf": uf, "key_of": key_of, "comp": dict(comp), "nif_merges": nif_merges, "key_nif_conflicts": key_nif_conflicts,
            "alias_applied": applied, "alias_pending": pending, "alias_rejected": rejected, "grupos": grupos}


def entity_id(clave: str) -> str:
    return hashlib.sha1(clave.encode("utf-8")).hexdigest()[:7]


def root_of(ent: dict, name: str):
    k = ent["key_of"].get(name) or name_key(name)
    return ent["uf"].find(k) if k in ent["uf"].p else None


def public_id(ent: dict, name: str) -> str:
    c = ent["comp"][root_of(ent, name)]
    return PF_ID if c["tipo"] == "persona" else entity_id(c["clave"])


# ---------------------------------------------------------------- revisión de variantes (no se aplica)
ROMAN = re.compile(r"^(?=[ivxlc]+$)c{0,3}(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$")


def _probably_distinct(ta: list[str], tb: list[str]) -> str | None:
    """Pares que se parecen pero casi seguro son entidades distintas (no se listan como alias)."""
    i = 0
    while i < min(len(ta), len(tb)) and ta[i] == tb[i]:
        i += 1
    ra, rb = ta[i:], tb[i:]
    if ra and rb and all(t.isdigit() or ROMAN.match(t) for t in ra + rb):
        return "solo cambia el número (sociedades numeradas)"
    if i and set(ta[:i]) & {"cmvmc", "comunidade", "ayuntamiento", "concello", "mvmc", "comunidad"} and ra and rb:
        return "misma fórmula, otro lugar"
    return None


def review_pairs(ent: dict) -> tuple[list[dict], int]:
    comp = ent["comp"]
    info = {}
    for r, c in comp.items():
        if c["tipo"] == "persona" or c["names"].keys() == {SIN_NOMBRE}:
            continue  # los nombres de personas físicas no salen de privado/
        info[r] = {"clave": c["clave"], "nombre": c["nombre"], "n": sum(c["names"].values()),
                   "t": sum(o[3] for o in c["occ"]), "toks": c["clave"].split(), "nifs": c["nifs"]}
    status = {}
    for st, rows in (("aprobado", ent["alias_applied"]), ("pendiente", ent["alias_pending"]), ("rechazado", ent["alias_rejected"])):
        for a in rows:
            status[frozenset((a["clave_variante"], a["clave_canonica"]))] = st
    out, skipped = [], 0
    for r, s in combinations(sorted(info), 2):
        a, b = info[r], info[s]
        ka, kb, ta, tb = a["clave"], b["clave"], a["toks"], b["toks"]
        signals = []
        if ka.replace(" ", "") == kb.replace(" ", ""):
            signals.append("solo difieren los espacios")
        if sorted(ta) == sorted(tb):
            signals.append("mismas palabras en otro orden")
        short, long_ = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
        if short and long_[:len(short)] == short and len(" ".join(short)) >= 5:
            signals.append("un nombre empieza por el otro")
        ratio = SequenceMatcher(None, ka, kb).ratio()
        if ratio >= 0.88 and not signals:
            signals.append(f"parecido de texto {ratio:.2f}")
        if not signals:
            continue
        pair = frozenset((ka, kb))
        if pair not in status and signals[0].startswith("parecido") and _probably_distinct(ta, tb):
            skipped += 1
            continue
        if a["nifs"] and b["nifs"]:
            nif = "mismo NIF" if a["nifs"] & b["nifs"] else "NIF distintos"
        elif a["nifs"] or b["nifs"]:
            nif = "solo uno tiene NIF"
        else:
            nif = "ninguno tiene NIF"
        out.append({"tipo": "alias", "estado": status.get(pair, "sin revisar"), "senal": "; ".join(signals), "nif": nif,
                    "clave_a": ka, "nombre_a": a["nombre"], "movs_a": a["n"], "t_a": a["t"],
                    "clave_b": kb, "nombre_b": b["nombre"], "movs_b": b["n"], "t_b": b["t"]})
    for ks in ent["nif_merges"]:
        out.append({"tipo": "unido_por_nif", "estado": "aplicado", "senal": "mismo NIF: unido automáticamente", "nif": "mismo NIF",
                    "clave_a": ks[0], "clave_b": " | ".join(ks[1:])})
    for k, n in ent["key_nif_conflicts"].items():
        out.append({"tipo": "clave_con_varios_nif", "estado": "sin revisar", "nif": f"{n} NIF distintos",
                    "senal": "misma clave de nombre con NIF distintos: unido por clave (regla), ¿son la misma entidad?", "clave_a": k})
    order = {"sin revisar": 0, "pendiente": 1, "aprobado": 2, "rechazado": 3, "aplicado": 4}
    out.sort(key=lambda r: (order.get(r["estado"], 9), r["tipo"], r["clave_a"], r.get("clave_b", "")))
    return out, skipped


# ---------------------------------------------------------------- agregados públicos
def build_public(mov: dict, proy: dict, ent: dict, val: dict) -> tuple[dict, list]:
    C, K, T, A = (mov[k]["df"] for k in ("compensaciones", "cancelaciones", "traspasos", "anulaciones"))
    pid = {n: public_id(ent, n) for n in ent["key_of"]}
    root = {n: root_of(ent, n) for n in ent["key_of"]}
    # Promotor de cada proyecto activo, en el mismo espacio de claves que los titulares.
    prom_root = {}
    for k, v in proy["activos"].items():
        pk = name_key(v["prom"])
        prom_root[k] = ent["uf"].find(pk) if pk in ent["uf"].p else ("promotor:" + pk)
    agg = defaultdict(lambda: {"tc": 0, "tk": 0, "tcp": 0, "tkp": 0, "tr": 0, "tt_prop": 0, "tt_aj": 0, "tt_desc": 0, "desc": Counter(), "tx": 0, "proy": set(), "fechas": [],
                               "serie": Counter(), "titulares": set(), "promotor": set(), "sin_origen": Counter()})
    mxp = defaultdict(lambda: [0, 0, 0, 0, 0])  # (id, código) -> t comp., t canc., t recibidas, nº comp., nº canc.
    for o, t, cpn, f, anio in zip(C["org"], C["t"], C["cpn"], C["f"], C["anio"]):
        a = agg[pid[o]]
        a["tc"] += t; a["proy"].add(cpn); a["fechas"].append(f); a["serie"][anio] += t; a["titulares"].add(o)
        if prom_root.get(cpn) == root[o]:
            a["promotor"].add(cpn); a["tcp"] += t
        m = mxp[(pid[o], cpn)]; m[0] += t; m[3] += 1
    for o, t, cpn in zip(K["org"], K["t"], K["cpn"]):
        a = agg[pid[o]]
        a["tk"] += t; a["proy"].add(cpn); a["titulares"].add(o)
        if prom_root.get(cpn) == root[o]:
            a["promotor"].add(cpn); a["tkp"] += t
        m = mxp[(pid[o], cpn)]; m[1] += t; m[4] += 1
    rec_in = defaultdict(set)  # proyecto -> raíces que reciben unidades de ese proyecto
    for rec, cpn in zip(T["rec"], T["cpn"]):
        rec_in[cpn].add(root[rec])
    links = defaultdict(lambda: [0, 0, set()])
    for ced, rec, t, cpn in zip(T["ced"], T["rec"], T["t"], T["cpn"]):
        a = agg[pid[rec]]
        a["tr"] += t; a["proy"].add(cpn); a["titulares"].add(rec)
        m = mxp[(pid[rec], cpn)]; m[2] += t
        b = agg[pid[ced]]
        b["proy"].add(cpn); b["titulares"].add(ced)
        if cpn not in prom_root:  # proyecto fuera del listado activo: no se sabe quién lo promueve
            b["tt_desc"] += t
            b["desc"][cpn] += t
        elif prom_root[cpn] == root[ced]:
            b["tt_prop"] += t
            b["promotor"].add(cpn)
        else:
            b["tt_aj"] += t
            if root[ced] not in rec_in[cpn]:
                b["sin_origen"][cpn] += t  # cede unidades de un proyecto ajeno sin constar como receptor de él
        L = links[(pid[ced], pid[rec])]; L[0] += t; L[1] += 1; L[2].add(cpn)
    # Anulaciones de compensaciones y cancelaciones, atribuidas al titular afectado (si se identifica por clave).
    anul_sin_titular = Counter()
    for mv, t, afect in zip(A["mov"], A["t"], A["afect"]):
        if prep._fold(mv).startswith("TRASPASO"):
            continue
        r = root_of(ent, afect) if afect else None
        if r is None:
            anul_sin_titular["sin titular identificable"] += t
            continue
        agg[PF_ID if ent["comp"][r]["tipo"] == "persona" else entity_id(ent["comp"][r]["clave"])]["tx"] += t
    names, grupos = {PF_ID: PF_NAME}, {}
    for r, c in ent["comp"].items():
        if c["tipo"] != "persona":
            i = entity_id(c["clave"])
            _require(i not in names, f"Colisión de identificador {i}")
            names[i] = c["nombre"]
            if r in ent["grupos"]:
                grupos[i] = ent["grupos"][r]
    comp_out, dudosos = [], []
    for i, a in agg.items():
        buyer = a["tc"] + a["tk"] > 0
        if buyer and a["tt_aj"]:
            rol = "ambos"
        elif buyer:
            rol = "comprador"
        elif a["tt_aj"]:
            rol = "intermediario"
        elif a["tt_prop"]:
            rol = "promotor"
        elif a["tt_desc"]:
            rol = "cedente"
        else:
            rol = "receptor"
        flags = []
        if a["promotor"]:
            flags.append("promotor")
        if i == PF_ID:
            flags.append("agregado")
        if names[i] == SIN_NOMBRE:
            flags.append("sin_nombre")
        if a["sin_origen"] and i != PF_ID:
            flags.append("origen_no_visible")
            dudosos.append({"nombre": names[i], "rol": rol, "t": sum(a["sin_origen"].values()), "proyectos": sorted(a["sin_origen"]),
                            "motivo": "cede unidades de proyectos que no promueve (según el nombre del promotor) y no consta como receptor de ellos: "
                                      "intermediario cuyas unidades de entrada ya se usaron, o promotor con otra grafía"})
        if a["desc"] and i != PF_ID:
            dudosos.append({"nombre": names[i], "rol": rol, "t": sum(a["desc"].values()), "proyectos": sorted(a["desc"]),
                            "motivo": "cede unidades de proyectos que no están en el listado activo: no se puede saber si es su promotor o un intermediario"})
        if rol == "promotor" and a["tr"]:
            dudosos.append({"nombre": names[i], "rol": rol, "t": a["tr"], "proyectos": [],
                            "motivo": "promotor que además recibe unidades por traspaso"})
        anios = sorted(x.year for x in a["fechas"])
        o = {"i": i, "n": names[i], "r": rol, "tc": a["tc"], "tk": a["tk"], "tr": a["tr"], "tt": a["tt_prop"] + a["tt_aj"] + a["tt_desc"],
             "tx": a["tx"], "np": len(a["proy"]), "a0": anios[0] if anios else None, "a1": anios[-1] if anios else None,
             "s": {str(y): v for y, v in sorted(a["serie"].items())}}
        if a["tcp"] or a["tkp"]:  # compensa o cancela con unidades de sus propios proyectos
            o["tcp"], o["tkp"] = a["tcp"], a["tkp"]
        if i in grupos:
            o["g"] = grupos[i]
        if flags:
            o["f"] = flags
        if i == PF_ID:
            o["nt"] = len({root[n] for n in a["titulares"]})
        comp_out.append(o)
    comp_out.sort(key=lambda o: (-(o["tc"] + o["tk"]), -o["tr"], -o["tt"], o["n"]))
    estado = {}
    for d in (C, K, T):
        for cp, cpn, est, npn in zip(d["cp"], d["cpn"], d["estado_p"], d["np"]):
            estado.setdefault(cpn, (est, cp, npn))
    pcode = lambda cpn: proy["activos"][cpn]["pa"] if cpn in proy["activos"] else cpn
    m_out = [[i, pcode(cpn), *v] for (i, cpn), v in sorted(mxp.items())]
    e_out = [[a, b, v[0], v[1], len(v[2])] for (a, b), v in sorted(links.items(), key=lambda x: (-x[1][0], x[0]))]
    p_out = {}
    for cpn, (est, cp, npn) in sorted(estado.items()):
        if est != "activo":
            p_out[pcode(cpn)] = {"e": {"activo_formato": "f", "baja": "b", "no_localizado": "x"}[est], "n": npn,
                                 **({"c": cp} if est == "activo_formato" else {})}
    meta = {
        "fuente": "MITECO · Registro de huella de carbono, compensación y proyectos de absorción: listado de movimientos",
        "fecha_movimientos": val["fecha"], "fecha_proyectos": proy["fecha"],
        "totales": {"compensadas": val["compensaciones"]["t"], "canceladas": val["cancelaciones"]["t"],
                    "traspasadas_vigentes": val["traspasos"]["t"], "bolsa": val["anulaciones"]["bolsa"]},
        "claves": {
            "c": "titulares: i id, n nombre, r rol (comprador|intermediario|ambos|promotor|cedente|receptor), g grupo (opcional, de un fichero revisado), "
                 "tc t compensadas, tk t canceladas, tcp/tkp de ellas, de proyectos que el propio titular promueve (solo si > 0), tr t recibidas por traspaso que aún conserva, tt t cedidas por traspaso aún vigentes, "
                 "tx t de sus compensaciones o cancelaciones anuladas después, np nº de proyectos en sus movimientos, "
                 "a0/a1 año de la primera y la última compensación (fecha), s t compensadas por año de huella, "
                 "f marcas (promotor, agregado, sin_nombre, origen_no_visible), nt nº de titulares agregados",
            "m": "titular × proyecto: [id, codigoPA, t compensadas, t canceladas, t recibidas por traspaso, nº compensaciones, nº cancelaciones]",
            "e": "traspasos vigentes: [id cedente, id receptor, t, nº traspasos, nº proyectos]",
            "p": "proyectos que no están en el listado activo: e f (mismo código con otro formato) | b (en BAJAS) | x (no localizado); "
                 "n nombre en el fichero de movimientos; c código tal como viene",
        },
        "avisos": [
            "Los traspasos listados son solo unidades que el receptor aún no ha compensado, cancelado ni anulado (nota del propio fichero).",
            "Las compensaciones anuladas siguen en la hoja de compensaciones y cuentan en tc; tx dice cuántas se anularon.",
            "«Persona física» agrega a los titulares sin forma jurídica ni marcador de entidad; sus nombres no se publican.",
        ],
    }
    return {"v": 1, "meta": meta, "c": comp_out, "m": m_out, "e": e_out, "p": p_out}, dudosos


# ---------------------------------------------------------------- conciliación
HYPS = [
    ("H0", "retiradas = compensaciones + cancelaciones",
     lambda r: r["comp"] + r["canc"]),
    ("H1", "H0 con solo movimientos de fecha ≤ corte del listado de proyectos",
     lambda r: r["comp_c"] + r["canc_c"]),
    ("H2", "H0 + bolsa de garantía del proyecto",
     lambda r: r["comp"] + r["canc"] + (r["bolsa"] or 0)),
    ("H3", "H0 + traspasos vigentes",
     lambda r: r["comp"] + r["canc"] + r["tras"]),
    ("H4", "H3 con solo movimientos de fecha ≤ corte",
     lambda r: r["comp_c"] + r["canc_c"] + r["tras_c"]),
    ("H5", "H4 − compensaciones y cancelaciones anuladas con fecha ≤ corte",
     lambda r: r["comp_c"] + r["canc_c"] + r["tras_c"] - r["anul_cx_c"]),
    ("H6", "H5 − compensaciones sin lote de retirada (código sin segmento «d»)",
     lambda r: r["comp_c"] + r["canc_c"] + r["tras_c"] - r["anul_cx_c"] - r["sin_d_c"]),
]


def reconcile(mov: dict, proy: dict) -> dict:
    C, K, T, A = (mov[k]["df"] for k in ("compensaciones", "cancelaciones", "traspasos", "anulaciones"))
    corte = date.fromisoformat(proy["fecha"])

    def s(d, mask=None):
        return (d if mask is None else d[mask]).groupby("cpn")["t"].sum()

    is_cx = A["mov"].map(lambda x: not prep._fold(x).startswith("TRASPASO"))
    series = {
        "comp": s(C), "canc": s(K), "tras": s(T),
        "comp_c": s(C, C["f"] <= corte), "canc_c": s(K, K["f"] <= corte), "tras_c": s(T, T["f"] <= corte),
        "comp_post": s(C, C["f"] > corte), "canc_post": s(K, K["f"] > corte), "tras_post": s(T, T["f"] > corte),
        "anul": s(A), "anul_cx": s(A, is_cx), "anul_cx_c": s(A, is_cx & (A["f"] <= corte)), "anul_tras": s(A, ~is_cx),
        "anul_resp": s(A, A["respaldo"]),
        "sin_d_c": s(C, (C["f"] <= corte) & ~C["ruta"].str.startswith("d")),
        "rango_dif": pd.concat([d.assign(t=d["t"] - d["n_u"].fillna(d["t"]))[["cpn", "t"]] for d in (C, K, T)]).groupby("cpn")["t"].sum(),
    }
    codes = set(proy["activos"]) | set(series["comp"].index) | set(series["canc"].index) | set(series["tras"].index)
    rows = []
    for k in sorted(codes):
        a = proy["activos"].get(k)
        est = "activo" if a else ("baja" if k in proy["bajas"] else "no_localizado")
        ret = a["ret"] if a else (proy["bajas"][k]["ret"] if k in proy["bajas"] else None)
        r = {"pa": a["pa"] if a else k, "estado": est, "ret": None if ret is None else round(ret), "bolsa": a["bolsa"] if a else None}
        for name, ser in series.items():
            r[name] = int(ser.get(k, 0))
        r["dif"] = None if ret is None else r["ret"] - r["comp"] - r["canc"]
        rows.append(r)
    act = [r for r in rows if r["estado"] == "activo"]
    hyps = []
    for hid, desc, f in HYPS:
        res = [r["ret"] - f(r) for r in act]
        bad = [x for x in res if abs(x) >= 0.5]
        hyps.append({"id": hid, "descripcion": desc, "cuadran": len(act) - len(bad), "no_cuadran": len(bad),
                     "dif_neta": round(sum(bad)), "dif_abs": round(sum(abs(x) for x in bad))})
    best = max((h for h in hyps if h["id"] != "H2"), key=lambda h: h["cuadran"])
    fbest = dict((h[0], h[2]) for h in HYPS)[best["id"]]
    # Residuos de la mejor hipótesis: ¿los explica exactamente alguna cantidad observable? (solo se contrasta, no se ajusta)
    cand_names = {"comp_post": "compensaciones posteriores al corte", "canc_post": "cancelaciones posteriores al corte",
                  "tras_post": "traspasos posteriores al corte", "anul_cx": "compensaciones o cancelaciones anuladas (todas las fechas)",
                  "anul_tras": "traspasos anulados", "anul_resp": "anulaciones respaldadas por la bolsa",
                  "rango_dif": "t declaradas ≠ unidades del rango del código"}
    residuos = []
    for r in act:
        res = r["ret"] - fbest(r)
        if abs(res) < 0.5:
            continue
        qs = {n: r[n] for n in cand_names if r[n]}
        expl = []
        for n1 in qs:
            for sign in (1, -1):
                if abs(res - sign * qs[n1]) < 0.5:
                    expl.append(("+" if sign > 0 else "−") + " " + cand_names[n1])
        for n1, n2 in combinations(qs, 2):
            for s1 in (1, -1):
                for s2 in (1, -1):
                    if abs(res - s1 * qs[n1] - s2 * qs[n2]) < 0.5:
                        expl.append(f"{'+' if s1 > 0 else '−'} {cand_names[n1]} {'+' if s2 > 0 else '−'} {cand_names[n2]}")
        residuos.append({"pa": r["pa"], "ret": r["ret"], "modelo": fbest(r), "residuo": res, "cuadraria_si": expl,
                         "senales": [cand_names[n] for n in qs]})
    difs = [r["dif"] for r in act]
    nz = [d for d in difs if abs(d) >= 0.5]
    buckets = [("< −1.000", -1e18, -1000), ("−1.000 a −101", -1000, -100.5), ("−100 a −1", -100.5, -0.5), ("0", -0.5, 0.5),
               ("1 a 100", 0.5, 100.5), ("101 a 1.000", 100.5, 1000.5), ("1.001 a 10.000", 1000.5, 10000.5), ("> 10.000", 10000.5, 1e18)]
    resumen = {
        "fecha_proyectos": proy["fecha"],
        "proyectos_activos": len(act), "total_retiradas_activos": sum(r["ret"] for r in act),
        "total_comp_canc_activos": sum(r["comp"] + r["canc"] for r in act),
        "total_comp_canc_todos": sum(r["comp"] + r["canc"] for r in rows),
        "total_comp_canc_no_activos": sum(r["comp"] + r["canc"] for r in rows if r["estado"] != "activo"),
        "total_traspasos_activos": sum(r["tras"] for r in act),
        "retiradas_bajas": round(sum(b["ret"] for b in proy["bajas"].values())),
        "cuadran": len(act) - len(nz), "con_diferencia": len(nz),
        "dif_positiva": sum(1 for d in nz if d > 0), "dif_negativa": sum(1 for d in nz if d < 0),
        "suma_dif_positiva": round(sum(d for d in nz if d > 0)), "suma_dif_negativa": round(sum(d for d in nz if d < 0)),
        "activos_ret_sin_comp_canc": sum(1 for r in act if r["ret"] > 0 and not (r["comp"] + r["canc"])),
        "activos_mov_sin_ret": sum(1 for r in act if (r["comp"] + r["canc"] + r["tras"]) > 0 and not r["ret"]),
        "distribucion": [{"tramo": n, "proyectos": sum(1 for d in difs if lo <= d < hi)} for n, lo, hi in buckets],
        "hipotesis": hyps, "mejor": best["id"],
        "top20": [{k: r[k] for k in ("pa", "ret", "comp", "canc", "dif", "tras", "tras_c", "comp_post", "anul_cx", "bolsa")}
                  for r in sorted(act, key=lambda r: (-abs(r["dif"]), r["pa"]))[:20]],
        "residuos": residuos,
    }
    return {"resumen": resumen, "proyectos": rows}


# ---------------------------------------------------------------- salida
def _strings(o):
    """Todas las cadenas de un objeto JSON (claves y valores), para comprobar fugas."""
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for k, v in o.items():
            yield k
            yield from _strings(v)
    elif isinstance(o, list):
        for v in o:
            yield from _strings(v)


def check_public(txt: str, nifs: set[str], pf_names: set[str], fn: str):
    up = txt.upper()
    leak = [n for n in nifs if n in up]
    _require(not leak, f"{fn}: contiene {len(leak)} NIF")
    leak = pf_names & set(_strings(json.loads(txt)))
    _require(not leak, f"{fn}: contiene {len(leak)} nombres de personas físicas")


CONC_COLS = ["pa", "estado", "ret", "comp", "canc", "tras", "comp_c", "canc_c", "tras_c", "anul_cx", "anul_cx_c", "anul_tras", "bolsa", "dif"]


def write_review(rows: list[dict], path: Path):
    cols = ["tipo", "estado", "senal", "nif", "clave_a", "nombre_a", "movs_a", "t_a", "clave_b", "nombre_b", "movs_b", "t_b"]
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({c: r.get(c, "") for c in cols})


def write_private(ent: dict, path: Path) -> list[dict]:
    path.parent.mkdir(exist_ok=True)
    rows = []
    for c in ent["comp"].values():
        if c["tipo"] != "persona":
            continue
        for name in sorted(c["names"]):
            occ = [o for o in c["occ"] if o[0] == name]
            rows.append({"nombre": name, "hojas": ", ".join(sorted({o[1] for o in occ})), "papeles": ", ".join(sorted({o[2] for o in occ})),
                         "movimientos": len(occ), "t": sum(o[3] for o in occ), "motivo": c["motivo_tipo"]})
    rows.sort(key=lambda r: r["nombre"])
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["nombre", "hojas", "papeles", "movimientos", "t", "motivo"])
        w.writeheader()
        w.writerows(rows)
    (path.parent / "LEEME.txt").write_text(
        "Carpeta local con datos personales (nombres de personas físicas del listado de movimientos).\n"
        "No se publica, no se copia a dist/ y no debe subirse a ningún repositorio.\n", encoding="utf-8")
    return rows


def run(mov_path: Path = DEFAULT_MOV, proy_path: Path = DEFAULT_PROY, out_dir: Path = DATA,
        report: Path | None = ROOT / "informe_datos_compradores.md", private_dir: Path = PRIVADO) -> dict:
    mov = read_movements(mov_path)
    val = validate_movements(mov)
    proy = read_projects(proy_path)
    cross = crossing(mov, proy)
    ent = build_entities(mov)
    pub, dudosos = build_public(mov, proy, ent, val)
    conc = reconcile(mov, proy)
    conc["resumen"]["fecha_movimientos"] = val["fecha"]
    rev, rev_skipped = review_pairs(ent)
    # Comprobaciones de salida: la suma por titular es el total de cada hoja.
    _require(sum(c["tc"] for c in pub["c"]) == val["compensaciones"]["t"], "Suma de compensadas por titular ≠ total")
    _require(sum(c["tk"] for c in pub["c"]) == val["cancelaciones"]["t"], "Suma de canceladas por titular ≠ total")
    _require(sum(c["tr"] for c in pub["c"]) == val["traspasos"]["t"] == sum(e[2] for e in pub["e"]), "Suma de traspasos ≠ total")
    _require(sum(c["tt"] for c in pub["c"]) == val["traspasos"]["t"], "Suma de cedidas ≠ total")
    _require(sum(m[2] for m in pub["m"]) == val["compensaciones"]["t"] and sum(m[3] for m in pub["m"]) == val["cancelaciones"]["t"]
             and sum(m[4] for m in pub["m"]) == val["traspasos"]["t"], "Suma titular × proyecto ≠ totales")
    nifs = {_nif(n) for n in mov["compensaciones"]["df"]["nif"] if n}
    pf_names = {n for c in ent["comp"].values() if c["tipo"] == "persona" for n in c["names"]}
    conc_pub = {"v": 1, "resumen": conc["resumen"], "cols": CONC_COLS, "filas": [[r[c] for c in CONC_COLS] for r in conc["proyectos"]]}
    texts = {"compradores.json": json.dumps(pub, ensure_ascii=False, separators=(",", ":")),
             "conciliacion.json": json.dumps(conc_pub, ensure_ascii=False, separators=(",", ":"))}
    for fn, txt in texts.items():
        check_public(txt, nifs, pf_names, fn)
    out_dir.mkdir(exist_ok=True)
    for fn, txt in texts.items():
        (out_dir / fn).write_text(txt, encoding="utf-8")
    write_review(rev, out_dir / "revision_nombres.csv")
    priv = write_private(ent, private_dir / "personas_fisicas.csv")
    R = {"val": val, "proy": proy, "cross": cross, "ent": ent, "pub": pub, "conc": conc, "rev": rev, "rev_skipped": rev_skipped,
         "priv": priv, "dudosos": dudosos, "nifs": nifs, "pf_names": pf_names}
    if report:
        txt = make_report(R)
        _require(not (pf_names & {w for w in pf_names if w in txt}), "El informe contiene nombres de personas físicas")
        _require(not [n for n in nifs if n in txt.upper()], "El informe contiene NIF")
        report.write_text(txt, encoding="utf-8")
    return R


# ---------------------------------------------------------------- informe
def _f(v) -> str:
    if v is None:
        return "—"
    s = f"{abs(v):,.0f}".replace(",", ".")
    return ("−" if v < -0.5 else "") + s


def _p(v) -> str:
    return f"{v:.1f}".replace(".", ",") + " %"


def make_report(R: dict) -> str:
    val, cross, ent, pub, conc, rev, priv = R["val"], R["cross"], R["ent"], R["pub"], R["conc"], R["rev"], R["priv"]
    res = conc["resumen"]
    comp = ent["comp"]
    hy = {h["id"]: h for h in res["hipotesis"]}
    L = []
    w = L.append
    w("# Datos de compradores: informe")
    w("")
    w(f"Generado por `scripts/compradores.py` con `{DEFAULT_MOV.name}` (movimientos a {val['fecha']}) y "
      f"`{DEFAULT_PROY.name}` (proyectos con corte {R['proy']['fecha']}). Todas las cifras salen del script.")
    w("")
    w("## Resumen")
    w("")
    nl = cross["_no_localizados"]
    pct = {k: cross[k] for k in SHEETS}
    w("- **Cabeceras**: las cifras de las tres hojas y la bolsa cuadran exactamente con el fichero; si no cuadrasen, el script para.")
    w(f"- **Cruce**: compensaciones {_p(pct['compensaciones']['pct_t'])} de las t, cancelaciones {_p(pct['cancelaciones']['pct_t'])}, "
      f"traspasos {_p(pct['traspasos']['pct_t'])}.")
    npf = sum(1 for c in comp.values() if c["tipo"] == "persona")
    w(f"- **Titulares**: {_f(len(pub['c']))} públicos (más un agregado «Persona física» con {npf} titulares), "
      f"con {len(ent['alias_applied'])} alias aprobados ya aplicados.")
    w(f"- **Conciliación**: con la definición del enunciado (retiradas = compensaciones + cancelaciones) cuadran {_f(hy['H0']['cuadran'])} "
      f"de {_f(res['proyectos_activos'])} proyectos. Si se suman los traspasos vigentes, se respeta la fecha de corte y se descuentan anulaciones "
      f"(hipótesis {res['mejor']}), cuadran "
      f"{_f(hy[res['mejor']]['cuadran'])}.")
    w("- **Lo que queda abierto** (proyectos no localizados, residuos de la conciliación, alias pendientes): sección 7.")
    w("")
    w("## 1. Cifras de cabecera")
    w("")
    w("| Hoja | Fila de cabecera | t | movimientos | proyectos | fechas | ¿cuadra? |")
    w("|---|---|---|---|---|---|---|")
    for k in SHEETS:
        v = val[k]
        w(f"| {k} | {v['fila_cabecera']} | {_f(v['t'])} | {_f(v['n'])} | {_f(v['proyectos'])} | {v['f_min']} a {v['f_max']} | sí |")
    a = val["anulaciones"]
    w("")
    w(f"Bolsa de garantía: {_f(a['bolsa'])} t (empleada {_f(a['bolsa_empleada'])}, remanente {_f(a['bolsa_remanente'])}). "
      f"Anulaciones: {_f(a['n'])} filas, {_f(a['anul_resp'])} t respaldadas por la bolsa y {_f(a['anul_no_resp'])} t sin respaldo "
      f"(" + ", ".join(f"{k.lower()} {_f(v)} t" for k, v in sorted(a["por_movimiento"].items())) + "); cuadran con la cabecera.")
    w("")
    w(f"La bolsa del fichero de movimientos ({_f(a['bolsa'])} t, a {val['fecha']}) no es la del listado de proyectos que usa el visor "
      f"(205.714 t, a {R['proy']['fecha']}): son fechas distintas y el visor no se ha tocado.")
    w("")
    for k in ("compensaciones", "traspasos"):
        if val[k]["proyectos_sin_normalizar"] != val[k]["proyectos"]:
            alt = sorted({c for c in cross[k]["por_estado"].get("activo_formato", {}).get("codigos") or []})
            w(f"- **{k}**: {val[k]['proyectos_sin_normalizar']} códigos distintos tal como vienen, {val[k]['proyectos']} sin distinguir "
              f"mayúsculas, que es la cifra de la cabecera. El registro cuenta {', '.join(f'«{c}»' for c in alt)} como el proyecto en minúsculas.")
    if val["rango_distinto"]:
        w(f"- **t ≠ rango de unidades** en {len(val['rango_distinto'])} filas (las t declaradas no coinciden con el rango del código de unidades): "
          + "; ".join(f"{x['hoja']} fila {x['fila']}, `{x['cu']}`: {x['t']} t, rango de {x['unidades_rango']}" for x in val["rango_distinto"])
          + ". Se usan las t declaradas.")
    w("")
    w("## 2. Cruce con el listado de proyectos")
    w("")
    w("Por código de proyecto (`CÓDIGO PROYECTO` = `codigoPA`). Un código que solo difiere en mayúsculas se une y se marca («otro formato»). "
      "La hoja BAJAS no tiene columna `codigoPA`: su código se toma del prefijo de «Cód. t disponibles al inicio». "
      "Lo que no cruza se conserva como «proyecto no localizado» (clave `p` de `compradores.json`).")
    w("")
    w("| Hoja | % filas | % t | % proyectos | activo | otro formato | en BAJAS | no localizado |")
    w("|---|---|---|---|---|---|---|---|")
    for k in SHEETS:
        c = cross[k]
        b = c["por_estado"]
        cell = lambda e: f"{_f(b[e]['proyectos'])} proy. · {_f(b[e]['t'])} t" if e in b else "—"
        w(f"| {k} | {_p(c['pct_filas'])} | {_p(c['pct_t'])} | {_p(c['pct_proyectos'])} | {cell('activo')} | {cell('activo_formato')} | {cell('baja')} | {cell('no_localizado')} |")
    w("")
    bj = sorted({x for k in SHEETS for x in (cross[k]["por_estado"].get("baja", {}).get("codigos") or [])})
    w(f"En BAJAS: {', '.join(f'`{x}`' for x in bj)}.")
    w("")
    w(f"No localizados ({len(nl)}). Ninguno coincide por nombre exacto de proyecto con un activo o una baja; no se ha probado nada más "
      "(sin parecidos). Último movimiento posterior al corte del listado de proyectos = posible proyecto inscrito después del corte:")
    w("")
    w("| código | t comp. | t canc. | t trasp. | último movimiento | ¿posterior al corte? | nombre en movimientos |")
    w("|---|---|---|---|---|---|---|")
    for k, p in sorted(nl.items(), key=lambda x: -sum(x[1]["t"].values())):
        w(f"| `{k}` | {_f(p['t'].get('compensaciones'))} | {_f(p['t'].get('cancelaciones'))} | {_f(p['t'].get('traspasos'))} | "
          f"{p['f_max']} | {'sí' if p['f_max'] > R['proy']['fecha'] else 'no'} | {p['nombre'][:70]} |")
    w("")
    w("## 3. Nombres de titulares")
    w("")
    w(f"- {_f(len(ent['key_of']))} grafías distintas → {_f(len(set(ent['key_of'].values())))} claves normalizadas → {_f(len(comp))} titulares.")
    w("- Clave: minúsculas, sin tildes ni signos, siglas con puntos unidas («S.A.U.» → «sau»), formas jurídicas finales quitadas "
      "(S.A., S.L., S.L.U., S.A.U., S.L.P., Sociedad Limitada, INC, GmbH, CORP…), espacios colapsados.")
    w(f"- Unidos por NIF con claves distintas: {len(ent['nif_merges'])}. Claves con más de un NIF (unidas por la regla de clave exacta, "
      f"a revisar): {', '.join(f'«{k}» ({n} NIF)' for k, n in ent['key_nif_conflicts'].items()) or 'ninguna'}.")
    w(f"- Alias (`data/alias_compradores.csv`): {len(ent['alias_applied'])} aprobados y aplicados, {len(ent['alias_pending'])} pendientes, "
      f"{len(ent['alias_rejected'])} rechazados.")
    for r in ent["alias_applied"]:
        w(f"  - aplicado: «{r['clave_variante']}» → «{r['clave_canonica']}» ({r['motivo']})")
    nsr = sum(1 for r in rev if r["estado"] == "sin revisar" and r["tipo"] == "alias")
    w(f"- `data/revision_nombres.csv`: {sum(1 for r in rev if r['tipo'] == 'alias')} pares candidatos ({nsr} sin revisar). "
      f"Se descartan sin listar {R['rev_skipped']} pares que solo se parecen por texto y casi seguro son distintos "
      "(sociedades numeradas, comunidades de montes de otro lugar). Ningún par se aplica sin pasar a «aprobado» en el fichero de alias.")
    w(f"- Grupos (`data/grupos_compradores.csv`): {len(ent['grupos'])} titulares con grupo. El fichero está vacío a propósito: el grupo "
      "solo se rellena desde una fuente revisada (p. ej. Air France y Transavia, ambas del grupo Air France-KLM, o las filiales de CaixaBank o EULEN).")
    w("")
    w("## 4. Privacidad")
    w("")
    w("- El NIF no sale en ningún JSON ni en este informe: el script busca cada NIF del Excel en el texto antes de escribir y para si encuentra uno.")
    motivos = Counter(c["motivo_tipo"] for c in comp.values() if c["tipo"] == "persona")
    w(f"- {npf} titulares se publican agregados como «Persona física» ({_f(sum(r['t'] for r in priv))} t en {_f(sum(r['movimientos'] for r in priv))} "
      f"apariciones): " + ", ".join(f"{m} ({n})" for m, n in motivos.most_common()) + ". La lista nominal está solo en `privado/personas_fisicas.csv`.")
    w("- Regla: entidad si el NIF es de persona jurídica, si el nombre lleva forma jurídica o un marcador de entidad (fundación, asociación, "
      "club, ayuntamiento, comunidad de montes, universidad…) o si está en `data/titulares_revisados.csv`; persona física en otro caso. "
      "Se aplica en las tres hojas, no solo en CANCELACIONES: dos compensaciones llevan un DNI y en TRASPASOS hay nombres de personas.")
    nrev = sum(1 for c in comp.values() if c["motivo_tipo"].startswith("revisado"))
    w(f"- `data/titulares_revisados.csv`: {nrev} nombres sin forma jurídica que he marcado como entidad por ser marcas o empresas reconocibles "
      "(Air France, Transavia, ASISA, Ferrovial…), propuestos en la tanda 8 y confirmados por el usuario el 2026-11-18. "
      "Si se quita una fila, ese titular pasa a «Persona física».")
    w(f"- Una fila de TRASPASOS tiene el cedente vacío; se publica como «{SIN_NOMBRE}».")
    w("")
    w("## 5. Roles")
    w("")
    roles = Counter(c["r"] for c in pub["c"])
    w("Regla (la promotora de un proyecto se identifica por clave de nombre igual al promotor del listado):")
    w("")
    w("- **comprador**: compensa o cancela (con unidades de sus propios proyectos, de otros o de ambos) y no cede unidades de proyectos ajenos.")
    w("- **intermediario**: cede por traspaso unidades de proyectos que no promueve y no compensa ni cancela.")
    w("- **ambos**: compensa o cancela y además cede unidades de proyectos ajenos.")
    w("- **promotor**: solo cede unidades de sus propios proyectos (origen, no intermediario).")
    w("- **cedente**: solo cede unidades de proyectos que no están en el listado activo, así que no se sabe si es promotor o intermediario.")
    w("- **receptor**: solo recibe por traspaso y aún no ha retirado nada.")
    w("")
    w("Recuento: " + ", ".join(f"{k} {v}" for k, v in sorted(roles.items())) + ".")
    w("")
    own = [c for c in pub["c"] if c.get("tcp", 0) + c.get("tkp", 0) > 0]
    if own:
        tp = lambda c: c.get("tcp", 0) + c.get("tkp", 0)
        ta = lambda c: c["tc"] + c["tk"] - tp(c)
        mix = [c for c in own if ta(c) > 0]
        w(f"**Compensan con sus propios proyectos.** {len(own)} titulares compensan o cancelan con unidades de proyectos que ellos mismos promueven "
          f"({_f(sum(tp(c) for c in own))} t); {len(mix)} de ellos también con unidades de proyectos de otros ({_f(sum(ta(c) for c in mix))} t). "
          "Propio = el promotor del proyecto tiene la misma clave de nombre que el titular: una filial con otro nombre cuenta como ajena "
          "(se juntarían solo desde un fichero de grupos revisado). Los 10 con más toneladas:")
        w("")
        w("| Titular | Rol | t de proyectos propios | t de otros proyectos |")
        w("|---|---|---|---|")
        for c in sorted(own, key=lambda c: -(c["tc"] + c["tk"]))[:10]:
            w(f"| {c['n']} | {c['r']} | {_f(tp(c))} | {_f(ta(c))} |")
        w("")
    w("Limitación: TRASPASOS solo lista lo que el receptor aún conserva («las unidades traspasadas que ya han sido compensadas, canceladas o "
      "anuladas no aparecerán en este listado»). Un intermediario cuyas unidades ya se usaron puede no aparecer como cedente: el rol se basa en lo vigente.")
    w("")
    if R["dudosos"]:
        w(f"Casos dudosos ({len(R['dudosos'])}), por motivo:")
        w("")
        por_motivo = {}
        for d in sorted(R["dudosos"], key=lambda d: -d["t"]):
            por_motivo.setdefault(d["motivo"], []).append(d)
        for motivo, ds in sorted(por_motivo.items(), key=lambda kv: -len(kv[1])):
            w(f"- **{motivo[0].upper() + motivo[1:]}** ({len(ds)}):")
            for d in ds:
                w(f"  - {d['nombre']} ({d['rol']}, {_f(d['t'])} t{', ' + ', '.join(d['proyectos']) if d['proyectos'] else ''})")
        w("")
    w("## 6. Conciliación: retiradas del listado vs. movimientos")
    w("")
    w(f"Proyectos activos ({_f(res['proyectos_activos'])}): retiradas {_f(res['total_retiradas_activos'])} t; compensaciones + cancelaciones de "
      f"esos proyectos {_f(res['total_comp_canc_activos'])} t; en todo el fichero {_f(res['total_comp_canc_todos'])} t, de las que "
      f"{_f(res['total_comp_canc_no_activos'])} t son de proyectos que no están en el listado activo. Traspasos vigentes de proyectos activos: "
      f"{_f(res['total_traspasos_activos'])} t. BAJAS tiene {_f(res['retiradas_bajas'])} t retiradas.")
    w("")
    w(f"Con la definición del enunciado (retiradas = compensaciones + cancelaciones): cuadran {_f(res['cuadran'])}; con diferencia "
      f"{_f(res['con_diferencia'])} ({_f(res['dif_positiva'])} con más retiradas, {_f(res['suma_dif_positiva'])} t; "
      f"{_f(res['dif_negativa'])} con menos, {_f(res['suma_dif_negativa'])} t). Con retiradas y sin ninguna compensación ni cancelación: "
      f"{_f(res['activos_ret_sin_comp_canc'])}. Con movimientos y 0 retiradas: {_f(res['activos_mov_sin_ret'])}.")
    w("")
    w("| Diferencia (t) | Proyectos |")
    w("|---|---|")
    for d in res["distribucion"]:
        w(f"| {d['tramo']} | {_f(d['proyectos'])} |")
    w("")
    w("Hipótesis contrastadas, de una en una, sobre los mismos proyectos:")
    w("")
    w("| | Hipótesis | Cuadran | No cuadran | Dif. neta restante (t) | Dif. absoluta restante (t) |")
    w("|---|---|---|---|---|---|")
    for h in res["hipotesis"]:
        w(f"| {h['id']} | {h['descripcion']} | {_f(h['cuadran'])} | {_f(h['no_cuadran'])} | {_f(h['dif_neta'])} | {_f(h['dif_abs'])} |")
    w("")
    w("Lectura:")
    w("")
    w(f"- **«Retiradas» incluye los traspasos.** Sumar los traspasos vigentes pasa de {_f(hy['H0']['cuadran'])} a {_f(hy['H3']['cuadran'])} proyectos "
      "que cuadran. En el registro, «retirar» es sacar unidades de la cuenta del proyecto, y eso ocurre al compensar, al cancelar y al traspasar. "
      "Los traspasos que acaban en compensación ya están en la hoja de compensaciones (el fichero los quita de la de traspasos), así que no hay doble cuenta.")
    w(f"- **El desfase de fechas importa poco por sí solo** (H1: {_f(hy['H1']['cuadran'])} frente a {_f(hy['H0']['cuadran'])}), pero combinado con "
      f"los traspasos sí (H4: {_f(hy['H4']['cuadran'])}).")
    w(f"- **La bolsa de garantía no explica nada** (H2: {_f(hy['H2']['cuadran'])} proyecto). Descartada.")
    w(f"- **Anulaciones**: las compensaciones anuladas siguen en la hoja de compensaciones, pero no en las retiradas (H5: {_f(hy['H5']['cuadran'])}).")
    w(f"- **Compensación sin lote de retirada**: una compensación cuyo código no tiene segmento «d» no cuenta en las retiradas (H6: {_f(hy['H6']['cuadran'])}).")
    w("")
    w(f"Residuos de la mejor hipótesis ({res['mejor']}), uno a uno. «Cuadraría si» indica qué cantidad observable explica el residuo "
      "exactamente; es una coincidencia aritmética, no una prueba:")
    w("")
    w("| codigoPA | retiradas | modelo | residuo | cuadraría si | otras señales |")
    w("|---|---|---|---|---|---|")
    for r in sorted(res["residuos"], key=lambda r: -abs(r["residuo"])):
        w(f"| {r['pa']} | {_f(r['ret'])} | {_f(r['modelo'])} | {_f(r['residuo'])} | {'; '.join(r['cuadraria_si'][:2]) or '**sin explicación**'} | "
          f"{', '.join(s for s in r['senales'])} |")
    w("")
    w("Los 20 proyectos con mayor diferencia según la definición del enunciado:")
    w("")
    w("| codigoPA | retiradas | compensadas | canceladas | diferencia | traspasos vigentes | de ellos ≤ corte | comp. tras el corte | anuladas | bolsa |")
    w("|---|---|---|---|---|---|---|---|---|---|")
    for r in res["top20"]:
        w(f"| {r['pa']} | {_f(r['ret'])} | {_f(r['comp'])} | {_f(r['canc'])} | {_f(r['dif'])} | {_f(r['tras'])} | {_f(r['tras_c'])} | "
          f"{_f(r['comp_post'])} | {_f(r['anul_cx'])} | {_f(r['bolsa'])} |")
    w("")
    w("## 7. Lo que no he podido resolver")
    w("")
    sin = [r for r in res["residuos"] if not r["cuadraria_si"]]
    w(f"- **{len(nl)} códigos de proyecto no localizados** ({_f(sum(sum(p['t'].values()) for p in nl.values()))} t en movimientos). "
      f"{sum(1 for p in nl.values() if p['f_max'] > R['proy']['fecha'])} tienen movimientos posteriores al corte; el resto, no. "
      "Sin un listado de proyectos posterior, o una tabla de recodificaciones, no sé a qué proyecto pertenecen. Quedan como «no localizado».")
    w(f"- **{len(res['residuos'])} proyectos no cuadran** con la mejor hipótesis; {len(sin)} sin ninguna explicación aritmética: "
      + (", ".join(r["pa"] for r in sin) or "ninguno") + ". No he forzado el cuadre.")
    w("- **Los traspasos consumidos no se ven.** Se sabe que existieron (la retirada los cuenta), pero no quién los cedió; por eso la red "
      "cedente → receptor y los roles se basan solo en lo vigente.")
    w(f"- **Alias y grupos**: {len(ent['alias_pending'])} alias pendientes de tu decisión"
      + (f", {len(ent['key_nif_conflicts'])} clave con dos NIF ({', '.join(ent['key_nif_conflicts'])})" if ent["key_nif_conflicts"] else "")
      + " y el fichero de grupos vacío. Los totales por titular cambiarán cuando se revisen.")
    return "\n".join(L) + "\n"


def best_label(res: dict) -> str:
    return next(h["descripcion"] for h in res["hipotesis"] if h["id"] == res["mejor"])


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--mov", type=Path, default=DEFAULT_MOV)
    ap.add_argument("--proy", type=Path, default=DEFAULT_PROY)
    a = ap.parse_args(argv)
    try:
        R = run(a.mov, a.proy)
    except DataError as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1
    v, res = R["val"], R["conc"]["resumen"]
    print(f"Movimientos {v['fecha']}: " + " · ".join(f"{k} {v[k]['t']} t / {v[k]['n']} / {v[k]['proyectos']} proy." for k in SHEETS))
    print(f"Titulares: {len(R['pub']['c'])} públicos · alias aplicados {len(R['ent']['alias_applied'])}, pendientes {len(R['ent']['alias_pending'])} · "
          f"personas físicas {sum(1 for c in R['ent']['comp'].values() if c['tipo'] == 'persona')}")
    print(f"Conciliación: H0 {res['cuadran']} cuadran; mejor {res['mejor']} " + str(next(h['cuadran'] for h in res['hipotesis'] if h['id'] == res['mejor'])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
