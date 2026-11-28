"""Genera el visor de proyectos de absorción a partir del Excel del MITECO.

Uso:
    python scripts/prep.py [ruta.xlsx] [--geojson ruta.geojson] [--out dist]

Lee la hoja "PROYECTOS DE ABSORCIÓN", comprueba que los totales cuadran con la
cabecera del propio Excel, simplifica las provincias a paths SVG y escribe:
    dist/data.json   datos compactos (sin "Datos de contacto")
    dist/index.html  página estática con CSS, JS y datos embebidos
"""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import json
import math
import numbers
import re
import sys
import unicodedata
from collections import Counter
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import shutil
import subprocess

import pandas as pd

import geocode

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_XLSX = ROOT / "data" / "raw" / "listadoproyectosdeabsorcion_10.xlsx"
DEFAULT_GEOJSON = ROOT / "data" / "raw" / "spain-provinces.geojson"
DEFAULT_OUT = ROOT / "dist"
DEFAULT_GRUPOS = ROOT / "data" / "grupos.csv"
DEFAULT_TIPOS = ROOT / "data" / "tipos_promotor.csv"
INFORME_TIPOS = ROOT / "informe_tipos_promotor.md"
WEB = ROOT / "web"

SHEET_PROJECTS = "PROYECTOS DE ABSORCIÓN"
SHEET_BAJAS = "BAJAS"

try:
    import python_calamine  # noqa: F401
    EXCEL_ENGINE = "calamine"
except ImportError:
    EXCEL_ENGINE = "openpyxl"

# Nombre de provincia en el Excel -> nombre en el GeoJSON (solo los que difieren).
PROV_ALIAS = {
    "Rioja, La": "La Rioja",
    "Coruña, A": "A Coruña",
    "Balears, Illes": "Illes Balears",
    "Palmas, Las": "Las Palmas",
    "Valencia/València": "València/Valencia",
    "Valencia/Valéncia": "València/Valencia",
    "Alicante/Alacant": "Alacant/Alicante",
    "Castellón/Castelló": "Castelló/Castellón",
    "Bizkaia": "Bizkaia/Vizcaya",
    "Gipuzkoa": "Gipuzkoa/Guipúzcoa",
    "Santa Cruz de Tenerife": "Santa Cruz De Tenerife",
}

# Nombre que se muestra en la web cuando el del GeoJSON no es el habitual.
PROV_DISPLAY = {"Santa Cruz De Tenerife": "Santa Cruz de Tenerife"}

# CCAA del Excel -> nombre corto.
CCAA_SHORT = {
    "Andalucía": "Andalucía",
    "Aragón": "Aragón",
    "Asturias, Principado de": "Asturias",
    "Balears, Illes": "Illes Balears",
    "Canarias": "Canarias",
    "Cantabria": "Cantabria",
    "Castilla y León": "Castilla y León",
    "Castilla - La Mancha": "Castilla-La Mancha",
    "Castilla-La Mancha": "Castilla-La Mancha",
    "Cataluña": "Cataluña",
    "Comunitat Valenciana": "C. Valenciana",
    "Extremadura": "Extremadura",
    "Galicia": "Galicia",
    "Madrid, Comunidad de": "Madrid",
    "Murcia, Región de": "Murcia",
    "Navarra, Comunidad Foral de": "Navarra",
    "País Vasco": "País Vasco",
    "Rioja, La": "La Rioja",
    "Ceuta": "Ceuta",
    "Melilla": "Melilla",
}

# Código INE de provincia -> CCAA (nombre corto). El cod_ccaa del GeoJSON no
# sigue la numeración del INE, así que no se usa.
PROV_CCAA = {
    "04": "Andalucía", "11": "Andalucía", "14": "Andalucía", "18": "Andalucía",
    "21": "Andalucía", "23": "Andalucía", "29": "Andalucía", "41": "Andalucía",
    "22": "Aragón", "44": "Aragón", "50": "Aragón", "33": "Asturias",
    "07": "Illes Balears", "35": "Canarias", "38": "Canarias", "39": "Cantabria",
    "05": "Castilla y León", "09": "Castilla y León", "24": "Castilla y León",
    "34": "Castilla y León", "37": "Castilla y León", "40": "Castilla y León",
    "42": "Castilla y León", "47": "Castilla y León", "49": "Castilla y León",
    "02": "Castilla-La Mancha", "13": "Castilla-La Mancha", "16": "Castilla-La Mancha",
    "19": "Castilla-La Mancha", "45": "Castilla-La Mancha",
    "08": "Cataluña", "17": "Cataluña", "25": "Cataluña", "43": "Cataluña",
    "03": "C. Valenciana", "12": "C. Valenciana", "46": "C. Valenciana",
    "06": "Extremadura", "10": "Extremadura",
    "15": "Galicia", "27": "Galicia", "32": "Galicia", "36": "Galicia",
    "28": "Madrid", "30": "Murcia", "31": "Navarra",
    "01": "País Vasco", "20": "País Vasco", "48": "País Vasco",
    "26": "La Rioja", "51": "Ceuta", "52": "Melilla",
}

# Columna interna -> prefijo de su cabecera en el Excel (en mayúsculas y sin tildes).
# Se localizan por nombre y no por posición: si el MITECO inserta o reordena
# columnas, cada dato sigue saliendo de la suya (y el contacto nunca acaba publicado
# como descripción).
COL_LABELS = {
    "nombre": "NOMBRE DEL PROYECTO",
    "localizacion": "LOCALIZACION",
    "provincia": "PROVINCIA",
    "ccaa": "CCAA",
    "superficie": "SUPERFICIE",
    "prevista": "ABSORCION PREVISTA",
    "retirada": "ABSORCIONES RETIRADAS",
    "disponible": "ABSORCIONES DISPONIBLES",
    "cesion": "CESION A TERCEROS",
    "periodo": "PERIODO",
    "promotor": "PROMOTOR",
    "contacto": "DATOS DE CONTACTO",
    "fecha": "FECHA DE INSCRIPCION",
    "descripcion": "DESCRIPCION",
    "bolsa": "ABSORCIONES BOLSA",
    "codigo_pa": "CODIGOPA",
    "url": "MAS INFORMACION",
    "observaciones": "OBSERVACIONES",
    # «Cód. t disponibles al inicio»: no son toneladas sino el código de la serie con que se
    # inscribieron, «<codigoPA>/<primera>-<última>» (p. ej. 2022-b254/00001-41625).
    "cod_ini": "COD. T DISPONIBLES AL INICIO",
}
TEXT_COLS = ("localizacion", "provincia", "ccaa", "cesion", "promotor", "contacto",
             "descripcion", "codigo_pa", "url", "observaciones", "cod_ini")
NUM_COLS = ("superficie", "prevista", "retirada", "disponible", "bolsa", "periodo")
TOTAL_KEYS = ("proyectos", "promotores", "superficie", "prevista", "retirada", "disponible", "bolsa")

URL_PREFIX = (
    "https://www.miteco.gob.es/content/dam/miteco/es/cambio-climatico/"
    "temas/registro-huella/informes/"
)

CANARIAS = {"35", "38"}
# Canarias se dibuja en la esquina inferior derecha (Mediterráneo, al este de Almería y al
# sur de Baleares): bajo la península alargaba el mapa y lo hacía más ancho por el oeste.
CANARIAS_SHIFT = (17.3, 7.5)  # grados (lon, lat) antes de proyectar
CANARY_LABEL_SPACE = 40  # unidades SVG bajo el recuadro para su etiqueta (12 px en pantalla)
COS_LAT = math.cos(math.radians(40))
SCALE = 100  # unidades SVG por grado de latitud
TOLERANCE = 0.01  # grados, Ramer-Douglas-Peucker
MIN_RING_AREA = 0.001  # grados²; los anillos menores se descartan


# --------------------------------------------------------------------------
# Lectura y validación del Excel
# --------------------------------------------------------------------------

class DataError(Exception):
    """El Excel o el GeoJSON no tienen la forma esperada.

    Las validaciones lanzan esta excepción en lugar de usar assert, porque
    `python -O` elimina los assert y la página se publicaría sin validar.
    """


def _require(cond, msg: str) -> None:
    if not cond:
        raise DataError(msg)


def csv_row(r: dict, where: str) -> dict:
    """Fila de csv.DictReader con claves y valores sin espacios a los lados.

    Una fila con más campos que columnas (típico: una coma sin comillas en un texto libre)
    deja los sobrantes bajo la clave None; sin esta comprobación, el .strip() fallaba con un
    AttributeError en vez de decir qué línea está mal.
    """
    _require(None not in r, f"{where}: tiene más campos que columnas (¿una coma sin comillas en un texto? "
             "Pon ese texto entre comillas dobles)")
    return {k.strip(): (v or "").strip() for k, v in r.items()}


def _is_blank(v) -> bool:
    return v is None or v is pd.NaT or (isinstance(v, float) and math.isnan(v)) or (
        isinstance(v, str) and not v.strip())


def _clean_str(v) -> str:
    if _is_blank(v):
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def _fold(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.upper())
    return "".join(ch for ch in s if not unicodedata.combining(ch))


_NO_PUNCT = re.compile(r"[^\w\s]|_")


def _prom_key(name: str) -> str:
    """Clave EXACTA de promotor: mayúsculas, sin tildes, sin puntuación, espacios colapsados.

    Es la misma para contar en la validación, agrupar en data.json y el parámetro `prom` de
    la URL. No quita sufijos legales ni junta nombres parecidos: «Cartera Pinus, S.L.» y
    «Cartera Quercus SL» son promotores distintos, como en el registro. La puntuación se
    borra (no se cambia por un espacio): «S.L.» -> «SL».
    """
    return re.sub(r"\s+", " ", _NO_PUNCT.sub("", _fold(name))).strip()


_NUM_MILES_ES = re.compile(r"-?\d{1,3}(\.\d{3})+(,\d+)?")
_NUM_COMA = re.compile(r"-?\d+,\d+")
_NUM_PUNTO = re.compile(r"-?\d+(\.\d+)?")


def _to_number(v) -> float:
    """Celda numérica. Vacía = 0. Acepta texto en formato español y falla si es ambiguo.

    pd.to_numeric("1.234") devuelve 1,234 (mil veces menos) y "12,5" lo convierte
    en NaN -> 0 en silencio; por eso el texto se interpreta aquí a mano.
    """
    if _is_blank(v):
        return 0.0
    if isinstance(v, numbers.Real) and not isinstance(v, bool):
        f = float(v)
        if math.isnan(f) or math.isinf(f):
            raise ValueError(v)
        return f
    s = re.sub(r"\s+", "", str(v))
    if _NUM_MILES_ES.fullmatch(s):
        if "," not in s and s.count(".") == 1:
            raise ValueError(f"{s} es ambiguo (¿miles o decimales?)")
        return float(s.replace(".", "").replace(",", "."))
    if _NUM_COMA.fullmatch(s):
        return float(s.replace(",", "."))
    if _NUM_PUNTO.fullmatch(s):
        return float(s)
    raise ValueError(s)


_EXCEL_EPOCH = datetime(1899, 12, 30)


def _to_date(v) -> date | None:
    """Fecha: celda de fecha, serial de Excel o texto dd/mm/aaaa (nunca mes primero)."""
    if _is_blank(v):
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, numbers.Real) and not isinstance(v, bool):
        return (_EXCEL_EPOCH + timedelta(days=float(v))).date()
    s = _clean_str(v)
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    raise ValueError(s)


def load_book(xlsx: Path) -> dict:
    """Lee de una vez las dos hojas que se usan.

    Leer el Excel es lo más caro del proceso: antes se abría tres veces, una por
    función. Con python-calamine (Rust) la lectura es ~3 veces más rápida que con
    openpyxl, que queda como alternativa si calamine no está instalado.
    """
    try:
        return pd.read_excel(xlsx, sheet_name=[SHEET_PROJECTS, SHEET_BAJAS], header=None,
                             dtype=object, engine=EXCEL_ENGINE)
    except ValueError as e:  # hoja que no existe
        raise DataError(f"El Excel no tiene las hojas esperadas: {e}") from None


def _sheet(src, name: str, nrows: int | None = None) -> pd.DataFrame:
    """Hoja sin cabecera, desde lo leído por load_book o directamente desde la ruta."""
    if isinstance(src, dict):
        raw = src[name]
        return raw.iloc[:nrows] if nrows else raw
    return pd.read_excel(src, sheet_name=name, header=None, nrows=nrows, dtype=object, engine=EXCEL_ENGINE)


def read_header(src) -> dict:
    """Totales y fecha de corte de las filas 1-2 de la hoja de proyectos."""
    raw = _sheet(src, SHEET_PROJECTS, nrows=2)
    _require(len(raw) == 2, "La hoja de proyectos no tiene la fila de totales en la cabecera")
    labels = [_fold(_clean_str(x)) for x in raw.iloc[0].tolist()]
    values = raw.iloc[1].tolist()
    keys = {
        "PROYECTOS": "proyectos", "PROMOTORES": "promotores",
        "SUPER": "superficie", "PREVISTAS": "prevista", "RETIRADAS": "retirada",
        "DISPONIBLES": "disponible", "BOLSA": "bolsa", "FECHA": "fecha",
    }
    out = {}
    for label, value in zip(labels, values):
        for needle, key in keys.items():
            if needle in label and key not in out:
                out[key] = value
    missing = set(keys.values()) - set(out)
    _require(not missing, f"A la cabecera de totales le faltan: {sorted(missing)}")
    for k in TOTAL_KEYS:
        _require(not _is_blank(out[k]), f"El total «{k}» de la cabecera está vacío")
        try:
            out[k] = _to_number(out[k])
        except ValueError as e:
            raise DataError(f"El total «{k}» de la cabecera no es un número: {e}") from None
    try:
        fecha = _to_date(out["fecha"])
    except ValueError as e:
        raise DataError(f"La fecha de corte de la cabecera no es una fecha: {e}") from None
    _require(fecha is not None, "La fecha de corte de la cabecera está vacía")
    out["fecha"] = fecha.isoformat()
    return out


def _parse_column(df: pd.DataFrame, col: str, parser) -> list:
    out, bad = [], []
    for fila, v in zip(df["_fila"], df[col]):
        try:
            out.append(parser(v))
        except ValueError as e:
            bad.append(f"fila {fila}: {e}")
    _require(not bad, f"Valores no válidos en «{COL_LABELS[col]}» ({len(bad)}): " + "; ".join(bad[:5]))
    return out


def read_projects(src) -> pd.DataFrame:
    raw = _sheet(src, SHEET_PROJECTS)
    first = raw.iloc[:, 0].map(lambda v: _fold(_clean_str(v)))
    hits = first[first == COL_LABELS["nombre"]].index
    _require(len(hits) > 0, "No encuentro la fila de cabecera («Nombre del proyecto») en la hoja de proyectos")
    h = int(hits[0])
    labels = [_fold(_clean_str(v)) for v in raw.iloc[h]]
    cols = {}
    for key, prefix in COL_LABELS.items():
        idx = [i for i, lab in enumerate(labels) if lab.startswith(prefix)]
        _require(len(idx) == 1, f"La columna «{prefix}» aparece {len(idx)} veces en la cabecera (debe aparecer 1)")
        cols[key] = idx[0]

    body = raw.iloc[h + 1:]
    df = pd.DataFrame({key: body.iloc[:, i].tolist() for key, i in cols.items()})
    df.insert(0, "_fila", range(h + 2, h + 2 + len(df)))  # número de fila en Excel
    df["nombre"] = df["nombre"].map(_clean_str)
    # La dimensión de la hoja puede venir inflada: solo cuentan filas con nombre.
    df = df[df["nombre"] != ""].reset_index(drop=True)
    for c in TEXT_COLS:
        df[c] = df[c].map(_clean_str)
    for c in NUM_COLS:
        df[c] = _parse_column(df, c, _to_number)
    df["fecha"] = _parse_column(df, "fecha", _to_date)
    return df


def count_bajas(src) -> int:
    raw = _sheet(src, SHEET_BAJAS)
    names = raw.iloc[:, 0].map(_clean_str)
    hdr = names[names.map(_fold) == COL_LABELS["nombre"]].index
    _require(len(hdr) > 0, "No encuentro la cabecera de la hoja BAJAS")
    return int((names.loc[hdr[0] + 1:] != "").sum())


def compute_totals(df: pd.DataFrame) -> dict:
    return {
        "proyectos": int(len(df)),
        "promotores": int(df["promotor"].map(_prom_key).nunique()),
        "superficie": float(df["superficie"].sum()),
        "prevista": float(df["prevista"].sum()),
        "retirada": float(df["retirada"].sum()),
        "disponible": float(df["disponible"].sum()),
        "bolsa": float(df["bolsa"].sum()),
    }


def _decimals(v: float) -> int:
    """Decimales con que la cabecera da un total (28069 -> 0; 11315923,21 -> 2)."""
    exp = Decimal(repr(round(float(v), 6))).normalize().as_tuple().exponent
    return max(0, -exp)


def same_total(calc: float, header: float) -> bool:
    """Igualdad exacta a la precisión con que la cabecera da el total.

    Unos totales vienen enteros (28069 ha) y otros con decimales (11315923,21 t).
    El calculado se redondea a esos mismos decimales, mitad hacia arriba como Excel,
    y tiene que coincidir exactamente. No se usa round(), que redondea al par:
    round(28068.5) = 28068, mientras que Excel muestra 28069.
    """
    q = Decimal(1).scaleb(-_decimals(header))
    as_dec = lambda v: Decimal(repr(float(v))).quantize(q, ROUND_HALF_UP)
    return as_dec(calc) == as_dec(header)


def check_totals(df: pd.DataFrame, header: dict) -> dict:
    """Compara los totales calculados con los de la cabecera del Excel."""
    calc = compute_totals(df)
    bad = {k: (round(calc[k], 2), header[k]) for k in TOTAL_KEYS if not same_total(calc[k], header[k])}
    _require(not bad, f"Los totales no cuadran con la cabecera (calculado, cabecera): {bad}")
    return calc


def cesion_code(v: str) -> str:
    f = _fold(v)
    if f in ("SI", "S"):
        return "S"
    if f == "NO":
        return "N"
    _require(f == "", f"Valor de cesión inesperado: {v!r}")
    return ""


# --------------------------------------------------------------------------
# Geometría
# --------------------------------------------------------------------------

def _ring_area(r) -> float:
    return sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1)) / 2


def _rdp(pts, eps):
    """Ramer-Douglas-Peucker iterativo sobre una polilínea abierta."""
    n = len(pts)
    if n < 3:
        return pts[:]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if norm == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                d = abs(dy * px - dx * py + bx * ay - by * ax) / norm
            if d > best:
                best, idx = d, i
        if best > eps:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def simplify_ring(ring, eps):
    pts = [tuple(p[:2]) for p in ring]
    if pts[0] == pts[-1]:
        pts = pts[:-1]
    if len(pts) < 4:
        return pts
    # Partir el anillo por el punto más lejano al primero para que RDP no colapse.
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    a = _rdp(pts[: far + 1], eps)
    b = _rdp(pts[far:] + [pts[0]], eps)
    return a[:-1] + b[:-1]


def _prov_ccaa(code: str) -> str:
    _require(code in PROV_CCAA, f"El GeoJSON trae un código de provincia desconocido: {code!r}")
    return PROV_CCAA[code]


def project(lon, lat, shift=(0.0, 0.0)):
    return ((lon + shift[0]) * COS_LAT * SCALE, -(lat + shift[1]) * SCALE)


def build_geometry(geojson: Path) -> dict:
    gj = json.loads(geojson.read_text(encoding="utf-8"))
    feats = []
    for f in gj["features"]:
        props = f["properties"]
        code = props["cod_prov"]
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        largest = max(polys, key=lambda p: abs(_ring_area(p[0])))
        rings = []
        for poly in polys:
            for j, ring in enumerate(poly):
                if abs(_ring_area(ring)) < MIN_RING_AREA and not (poly is largest and j == 0):
                    continue
                s = simplify_ring(ring, TOLERANCE)
                if len(s) >= 3:
                    rings.append(s)
        shift = CANARIAS_SHIFT if code in CANARIAS else (0.0, 0.0)
        rings = [[project(x, y, shift) for x, y in r] for r in rings]
        feats.append({
            "code": code,
            "name": PROV_DISPLAY.get(props["name"], props["name"]),
            "geo_name": props["name"],
            "ccaa": _prov_ccaa(code),
            "rings": rings,
        })
    xs = [x for f in feats for r in f["rings"] for x, _ in r]
    ys = [y for f in feats for r in f["rings"] for _, y in r]
    pad = 8
    x0, y0 = min(xs) - pad, min(ys) - pad
    w, h = max(xs) - x0 + pad, max(ys) - y0 + pad

    def fmt(v):
        s = f"{v:.1f}"
        return s[:-2] if s.endswith(".0") else s

    for f in feats:
        parts = []
        for r in f["rings"]:
            pts = " ".join(f"{fmt(x - x0)} {fmt(y - y0)}" for x, y in r)
            parts.append(f"M{pts}Z")
        f["d"] = "".join(parts)
    can = [(x - x0, y - y0) for f in feats if f["code"] in CANARIAS for r in f["rings"] for x, y in r]
    cpad = 10
    box = [
        round(min(p[0] for p in can) - cpad, 1), round(min(p[1] for p in can) - cpad, 1),
        round(max(p[0] for p in can) - min(p[0] for p in can) + 2 * cpad, 1),
        round(max(p[1] for p in can) - min(p[1] for p in can) + 2 * cpad, 1),
    ]
    # El recuadro no puede pisar ninguna provincia (se comparan los rectángulos que las contienen).
    for f in feats:
        if f["code"] in CANARIAS:
            continue
        fx = [x - x0 for r in f["rings"] for x, _ in r]; fy = [y - y0 for r in f["rings"] for _, y in r]
        apart = max(fx) < box[0] or min(fx) > box[0] + box[2] or max(fy) < box[1] or min(fy) > box[1] + box[3]
        _require(apart, f"El recuadro de Canarias pisa {f['name']}: ajusta CANARIAS_SHIFT")
    w = max(w, box[0] + box[2] + 2)
    h = max(h, box[1] + box[3] + CANARY_LABEL_SPACE)
    return {
        "viewBox": [0, 0, round(w, 1), round(h, 1)],
        "canaryBox": box,
        "origin": [x0, y0],  # para proyectar puntos (centroides municipales) igual que el mapa
        "provinces": [
            {"code": f["code"], "name": f["name"], "geo_name": f["geo_name"], "ccaa": f["ccaa"], "d": f["d"]}
            for f in sorted(feats, key=lambda f: f["code"])
        ],
    }


# --------------------------------------------------------------------------
# Datos compactos
# --------------------------------------------------------------------------

def map_provinces(df: pd.DataFrame, geo: dict) -> pd.Series:
    by_name = {p["geo_name"]: p["code"] for p in geo["provinces"]}
    codes = df["provincia"].map(lambda n: by_name.get(PROV_ALIAS.get(n, n)))
    missing = sorted(df.loc[codes.isna(), "provincia"].unique())
    _require(not missing, f"Provincias sin mapear al GeoJSON (añádelas a PROV_ALIAS): {missing}")
    return codes


def ini_suffix(code: str, pa: str) -> str:
    """«Cód. t disponibles al inicio» sin el codigoPA delante, que ya va en su campo.

    «2022-b254/00001-41625» -> «00001-41625». La página lo recompone tal cual. Si el código no
    empieza por el codigoPA del proyecto se guarda entero, sin interpretarlo.
    """
    head = pa + "/"
    return code[len(head):] if pa and code.startswith(head) else code


def build_data(df: pd.DataFrame, header: dict, bajas: int, geo: dict) -> dict:
    codes = map_provinces(df, geo)
    ccaa = df["ccaa"].map(CCAA_SHORT.get)
    missing = sorted(df.loc[ccaa.isna(), "ccaa"].unique())
    _require(not missing, f"CCAA sin nombre corto (añádelas a CCAA_SHORT): {missing}")
    # codigoPA identifica cada proyecto en la página (#p=, ids=, Mi lista): tiene que ser único y no estar vacío.
    # La geocodificación también lo exige, pero más tarde y con un mensaje que no dice cuál falla.
    vacios = [int(f) for f, c in zip(df["_fila"], df["codigo_pa"]) if not c]
    _require(not vacios, f"Proyectos sin codigoPA (filas de Excel {vacios[:5]})")
    rep = sorted(c for c, n in Counter(df["codigo_pa"]).items() if n > 1)
    _require(not rep, f"codigoPA repetido en {len(rep)} caso(s): {rep[:5]}")
    prov_ccaa = {p["code"]: p["ccaa"] for p in geo["provinces"]}
    wrong = sorted({(c, a) for c, a in zip(codes, ccaa) if prov_ccaa[c] != a})
    _require(not wrong, f"Provincia y CCAA no casan: {wrong}")

    # Un promotor por clave (_prom_key), con su grafía más frecuente (a igualdad, la primera).
    seen = {}
    for name in df["promotor"]:
        seen.setdefault(_prom_key(name), {}).setdefault(name, 0)
        seen[_prom_key(name)][name] += 1
    keys = sorted(seen)
    promotores = [max(seen[k], key=lambda n: seen[k][n]) for k in keys]
    prom_idx = {k: i for i, k in enumerate(keys)}

    def num(v):
        f = float(v)
        return int(f) if f.is_integer() else round(f, 2)

    rows = []
    for r, code, cc in zip(df.itertuples(index=False), codes, ccaa):
        url = r.url if re.match(r"^https?://", r.url, re.IGNORECASE) else ""
        if url.startswith(URL_PREFIX):
            url = url[len(URL_PREFIX):]
        rows.append([
            r.nombre, r.localizacion, code, num(r.superficie), num(r.prevista),
            num(r.retirada), num(r.disponible), cesion_code(r.cesion), int(r.periodo),
            prom_idx[_prom_key(r.promotor)],
            r.fecha.isoformat() if r.fecha else "",
            r.descripcion, num(r.bolsa), r.codigo_pa, url, r.observaciones,
            ini_suffix(r.cod_ini, r.codigo_pa),
        ])
    return {
        "meta": {
            "fecha_corte": header["fecha"],
            "bajas": bajas,
            "cabecera": {k: (round(float(v), 2) if k != "fecha" else v) for k, v in header.items()},
            "url_prefix": URL_PREFIX,
            "fuente": "MITECO · Registro de huella de carbono, compensación y proyectos de absorción de CO₂",
        },
        "fields": [
            "nombre", "localizacion", "prov", "ha", "prevista", "retirada",
            "disponible", "cesion", "periodo", "promotor", "fecha", "descripcion",
            "bolsa", "codigo_pa", "url", "observaciones", "cod_ini",
        ],
        "promotores": promotores,
        "promotor_keys": keys,  # clave exacta de cada promotor (parámetro prom= de la URL)
        "provincias": [
            {"code": p["code"], "name": p["name"], "ccaa": p["ccaa"]} for p in geo["provinces"]
        ],
        "rows": rows,
    }


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_PHONE = re.compile(r"(?<!\d)(?:\+?34[\s.\-]*)?((?:\d[\s.\-]*){8}\d)(?!\d)")
_DIGIT_SEP = re.compile(r"(?<=\d)[\s.\-]+(?=\d)")
_DIGIT_RUN = re.compile(r"\d{9,}")


def check_privacy(df: pd.DataFrame, data: dict) -> None:
    """Ningún correo ni teléfono de «Datos de contacto» puede llegar a la página.

    Es la última barrera: aunque una columna cambie de sitio o un promotor pegue
    su contacto en la descripción, la generación se detiene.
    """
    texts = [v for row in data["rows"] for v in row if isinstance(v, str)] + data["promotores"]
    emails = sorted({m for t in texts for m in _EMAIL.findall(t)})
    _require(not emails, f"Hay {len(emails)} correo(s) en los datos publicados, p. ej. {emails[:3]}")
    phones = {re.sub(r"\D", "", m) for c in df["contacto"] for m in _PHONE.findall(c)}
    # Un teléfono (9 cifras) solo puede estar dentro de una racha de ≥ 9 cifras seguidas.
    # Se buscan contra esas rachas, que son pocas, y no contra cada texto: antes eran
    # teléfonos × textos ≈ 2 millones de búsquedas.
    runs = {run for t in texts for run in _DIGIT_RUN.findall(_DIGIT_SEP.sub("", t))}
    leaked = sorted(p for p in phones if any(p in run for run in runs))
    _require(not leaked, f"Hay {len(leaked)} teléfono(s) de contacto en los datos publicados")


# --------------------------------------------------------------------------
# Página
# --------------------------------------------------------------------------

def embed_json(obj) -> str:
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return s.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def inline_fonts(css_path: Path) -> str:
    """Incrusta cada url(fonts/…) del CSS como data: URI, para no depender de un tercero."""
    def data_uri(m: re.Match) -> str:
        font = css_path.parent / m.group(1)
        _require(font.exists(), f"Falta la fuente {font}")
        return "url(data:font/woff2;base64," + base64.b64encode(font.read_bytes()).decode("ascii") + ")"
    return re.sub(r"url\((fonts/[\w.-]+\.woff2)\)", data_uri, css_path.read_text(encoding="utf-8"))


# --------------------------------------------------------------------------
# Grupos empresariales (información externa al registro, aprobada por una persona)
# --------------------------------------------------------------------------

GRUPOS_COLS = ["grupo", "sociedad_registral", "relacion", "criterio", "fuente"]
# relacion: «propia» = el grupo es el promotor; «desarrollado_para» = el grupo desarrolla el proyecto,
# pero el promotor registral es otra entidad y las toneladas no son del grupo.
RELACIONES = ("propia", "desarrollado_para")
# Interruptor de compilación: con False, las sociedades «desarrollado_para» no entran en grupos.js
# (ni en el grupo ni en ningún total del grupo); siguen siendo promotores sueltos, como en el registro.
MOSTRAR_DESARROLLADOS_PARA = False


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", _fold(s).lower()).strip("-")


def read_groups(path: Path, data: dict, mostrar_desarrollados_para: bool | None = None) -> list[dict] | None:
    """data/grupos.csv -> grupos, o None si el archivo falta o no tiene filas.

    Es la ÚNICA fuente de agrupación: nunca se deduce por parecido de nombre. Cada
    `sociedad_registral` tiene que ser el nombre de un promotor del listado (se compara por clave
    exacta, _prom_key), una sociedad no puede estar en dos grupos y `relacion` es «propia» o
    «desarrollado_para». Si algo no cuadra, se para con un mensaje claro. Las filas
    «desarrollado_para» se validan siempre, pero solo se incluyen si `mostrar_desarrollados_para`
    (por defecto, MOSTRAR_DESARROLLADOS_PARA).
    """
    if mostrar_desarrollados_para is None:
        mostrar_desarrollados_para = MOSTRAR_DESARROLLADOS_PARA
    if path is None or not path.exists():
        return None
    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        _require(reader.fieldnames is not None and [c.strip() for c in reader.fieldnames] == GRUPOS_COLS,
                 f"{path.name}: las columnas deben ser {', '.join(GRUPOS_COLS)} (hay: {reader.fieldnames})")
        rows = [(i, csv_row(r, f"{path.name}, línea {i}")) for i, r in enumerate(reader, start=2)]
    rows = [(i, r) for i, r in rows if any(r.values())]
    if not rows:
        return None
    known = set(data["promotor_keys"])
    seen: dict[str, str] = {}
    groups: dict[str, dict] = {}
    for line, r in rows:
        where = f"{path.name}, línea {line}"
        for c in GRUPOS_COLS:
            _require(r[c] != "", f"{where}: falta «{c}»")
        clave = _prom_key(r["sociedad_registral"])
        _require(clave in known, f"{where}: la sociedad «{r['sociedad_registral']}» no aparece en el listado de proyectos "
                 f"(se busca por su clave «{clave}»: mayúsculas, sin tildes ni puntuación). Escríbela tal como figura en el MITECO.")
        _require(r["relacion"] in RELACIONES,
                 f"{where}: relacion «{r['relacion']}» no válida (debe ser {' o '.join(RELACIONES)})")
        _require(clave not in seen or seen[clave] == r["grupo"],
                 f"{where}: «{r['sociedad_registral']}» está en dos grupos («{seen.get(clave)}» y «{r['grupo']}»)")
        _require(clave not in seen, f"{where}: «{r['sociedad_registral']}» está repetida en el grupo «{r['grupo']}»")
        seen[clave] = r["grupo"]
        g = groups.setdefault(r["grupo"], {"id": _slug(r["grupo"]), "nombre": r["grupo"], "socs": []})
        g["socs"].append((clave, r["relacion"], r["criterio"], r["fuente"]))
    out = []
    for g in groups.values():
        _require(g["id"] != "", f"{path.name}: el grupo «{g['nombre']}» no tiene un nombre utilizable")
        _require(any(rel == "propia" for _, rel, _, _ in g["socs"]),
                 f"{path.name}: el grupo «{g['nombre']}» no tiene ninguna sociedad «propia»")
        socs = [x for x in g["socs"] if x[1] == "propia" or mostrar_desarrollados_para]
        uniq = lambda xs: list(dict.fromkeys(xs))
        out.append({"id": g["id"], "nombre": g["nombre"],
                    "criterio": "; ".join(uniq(x[2] for x in socs)),
                    "fuente": "; ".join(uniq(x[3] for x in socs)),
                    "claves": sorted(x[0] for x in socs),
                    "relacion": {x[0]: x[1] for x in socs}})
    ids = [g["id"] for g in out]
    _require(len(ids) == len(set(ids)), f"{path.name}: dos grupos dan el mismo identificador ({ids})")
    return sorted(out, key=lambda g: g["id"])


# Solo la usa el visor de artifacts de claude.ai (contenido hasta los bordes). En la salida para
# Vercel no hace nada y delata la herramienta (H16): se quita salvo con --artifact.
ARTIFACT_META = '<meta name="claude:viewport-fit-sides" content="cover">'


def build_site(data: dict, geo: dict, out: Path, groups: list[dict] | None = None, artifact: bool = False) -> Path:
    geo_out = {k: v for k, v in geo.items() if k not in ("provinces", "origin")}
    geo_out["provinces"] = [{"code": p["code"], "d": p["d"]} for p in geo["provinces"]]
    html = (WEB / "index.html").read_text(encoding="utf-8")
    _require(html.count(ARTIFACT_META) == 1, "web/index.html: falta la <meta> del visor de artifacts o está repetida")
    if not artifact:
        html = re.sub(r"[ \t]*" + re.escape(ARTIFACT_META) + r"\r?\n", "", html)
    css = (WEB / "styles.css").read_text(encoding="utf-8")
    # titulares.js: funciones puras de los titulares (también se prueban en Node), antes de app.js.
    js = (WEB / "titulares.js").read_text(encoding="utf-8") + "\n" + (WEB / "app.js").read_text(encoding="utf-8")
    payload = embed_json({"data": data, "geo": geo_out})
    iso = data["meta"]["fecha_corte"]
    fecha = date.fromisoformat(iso).strftime("%d/%m/%Y")
    html = (html.replace("/*__FONTS__*/", inline_fonts(WEB / "fonts.css"))
                .replace("/*__CSS__*/", css)
                .replace("/*__JS__*/", js)
                .replace("/*__PAYLOAD__*/", payload)
                .replace("__FECHA_CORTE__", fecha)
                .replace("__FECHA_ISO__", iso))
    # Los grupos viajan en su propio archivo (grupos.js, cargable también desde file://).
    # Sin grupos no hay archivo ni <script>, y la página no muestra nada de agrupación.
    tag = '<script src="grupos.js"></script>' if groups else ""
    html = html.replace("<!--__GRUPOS__-->", tag)
    # Se escribe solo cuando todo está listo: si algo falla antes, dist/ queda como estaba.
    out.mkdir(parents=True, exist_ok=True)
    (out / "data.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    gjs = out / "grupos.js"
    if groups:
        gjs.write_text("window.VISOR_GRUPOS = " + embed_json({"grupos": groups}) + ";\n", encoding="utf-8")
    elif gjs.exists():
        gjs.unlink()
    vj = out / "vercel.json"
    if artifact:  # el artifact no pasa por Vercel
        if vj.exists():
            vj.unlink()
    else:
        vj.write_text(json.dumps(vercel_config(html), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    page = out / "index.html"
    page.write_text(html, encoding="utf-8")
    return page


def vercel_config(html: str) -> dict:
    """H4: cabeceras de seguridad para Vercel.

    La CSP completa va en Report-Only (avisa en la consola, no bloquea) hasta comprobar que no salta
    en ninguna página. frame-ancestors no vale en Report-Only, así que va aparte y sí se aplica.
    El único <script> en línea se autoriza por su hash: cambia con cada app.js y se calcula aquí.
    style-src necesita 'unsafe-inline' por el <style> y los style="" que pinta app.js.
    """
    scripts = re.findall(r"<script>(.*?)</script>", html, flags=re.S)
    _require(len(scripts) == 1, f"index.html: se esperaba un único <script> en línea y hay {len(scripts)}")
    digest = base64.b64encode(hashlib.sha256(scripts[0].encode("utf-8")).digest()).decode("ascii")
    csp = "; ".join([
        "default-src 'none'", f"script-src 'self' 'sha256-{digest}'", "style-src 'unsafe-inline'",
        "img-src 'self' data:", "font-src data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'",
    ])
    headers = [
        ("X-Content-Type-Options", "nosniff"),
        ("Referrer-Policy", "strict-origin-when-cross-origin"),
        ("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()"),
        ("X-Frame-Options", "DENY"),
        ("Content-Security-Policy", "frame-ancestors 'none'"),
        ("Content-Security-Policy-Report-Only", csp),
    ]
    return {"headers": [{"source": "/(.*)", "headers": [{"key": k, "value": v} for k, v in headers]}]}


# --------------------------------------------------------------------------
# Vista municipal aproximada (fase 2)
# --------------------------------------------------------------------------

def ensure_centroids() -> None:
    """Centroides municipales desde es-atlas (npm). Sin Node, se usan los ya generados."""
    if (ROOT / "node_modules" / "es-atlas").exists() and shutil.which("node"):
        r = subprocess.run(["node", str(ROOT / "scripts" / "centroides.js")], cwd=ROOT,
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        _require(r.returncode == 0, f"scripts/centroides.js ha fallado: {(r.stderr or r.stdout).strip()[:400]}")
    else:
        _require(geocode.CENTROIDS.exists(),
                 "Faltan data/geo/municipios_centroides.json y es-atlas: ejecuta `npm install` y vuelve a lanzar prep.py")


def add_geocoding(df: pd.DataFrame, codes: pd.Series, data: dict, geo: dict) -> dict:
    """Añade a cada proyecto su municipio y su posición aproximada (centro del municipio).

    Solo añade campos: no filtra ni duplica proyectos (geocode.check lo garantiza). Escribe
    data/geo/proyectos_geocodificados.csv y data/geo/revisar.csv.
    """
    ensure_centroids()
    projects = [{"codigoPA": r.codigo_pa, "proyecto": r.nombre, "cod_prov": c, "localizacion": r.localizacion}
                for r, c in zip(df.itertuples(index=False), codes)]
    try:
        rows, review = geocode.geocode(projects, geocode.load_centroids())
    except geocode.GeocodeError as e:
        raise DataError(f"Geocodificación: {e}") from None
    geocode.write(rows, review)
    _require(len(rows) == len(data["rows"]), "La geocodificación no tiene una fila por proyecto")
    # Cada municipio usado, con su centro ya proyectado como el mapa (Canarias con el mismo
    # desplazamiento que su recuadro). El punto medio de varios municipios lo calcula la página:
    # la proyección es lineal, así que da lo mismo que proyectar el punto medio del CSV.
    x0, y0 = geo["origin"]
    centroids = {m["id"]: m for m in geocode.load_centroids()}
    used = {}
    i_pa = data["fields"].index("codigo_pa")
    data["fields"].append("ine")
    for row, g in zip(data["rows"], rows):
        _require(row[i_pa] == g["codigoPA"], "Geocodificación desalineada con los proyectos")
        row.append(g["ine_municipios"])
        for i in filter(None, g["ine_municipios"].split(";")):
            m = centroids[i]
            x, y = project(m["lon"], m["lat"], CANARIAS_SHIFT if i[:2] in CANARIAS else (0.0, 0.0))
            used[i] = [m["name"], round(x - x0, 1), round(y - y0, 1)]
    data["municipios"] = dict(sorted(used.items()))
    calidades = {c: 0 for c in geocode.CALIDADES}
    for g in rows:
        calidades[g["calidad"]] += 1
    n_ok = len(rows) - calidades["sin_ubicar"]
    data["meta"]["geo"] = {"ubicados": n_ok, "sin_ubicar": calidades["sin_ubicar"], "municipios": len(used),
                           "calidades": calidades, "revisar": len({r["codigoPA"] for r in review})}
    return data["meta"]["geo"]


# --------------------------------------------------------------------------
# Tipo de promotor: reglas explícitas sobre el nombre (data/tipos_promotor.csv)
# --------------------------------------------------------------------------

# Orden del filtro. «otros» no tiene reglas: es lo que no encaja en ninguna (no se adivina).
TIPOS = [("comunidad_montes", "Comunidad de montes"), ("ayuntamiento", "Ayuntamiento"), ("empresa", "Empresa"),
         ("fundacion_asociacion", "Fundación o asociación"), ("intermediario", "Intermediario"), ("otros", "Otros")]
TIPOS_COLS = ["tipo", "patron", "descripcion"]


def read_tipos(path: Path) -> list[dict]:
    """data/tipos_promotor.csv -> reglas en orden. Cada `patron` es una expresión regular sobre la
    clave del promotor (_prom_key: mayúsculas, sin tildes ni puntuación). Gana la primera regla que
    coincide; una fila sin patrón solo documenta. Para con un mensaje claro si algo no cuadra."""
    _require(path.exists(), f"Falta {path} (reglas del tipo de promotor)")
    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        _require(reader.fieldnames is not None and [c.strip() for c in reader.fieldnames] == TIPOS_COLS,
                 f"{path.name}: las columnas deben ser {', '.join(TIPOS_COLS)} (hay: {reader.fieldnames})")
        rows = [(i, csv_row(r, f"{path.name}, línea {i}")) for i, r in enumerate(reader, start=2)]
    codes = [c for c, _ in TIPOS if c != "otros"]
    rules = []
    for line, r in rows:
        where = f"{path.name}, línea {line}"
        _require(r["tipo"] in codes, f"{where}: tipo «{r['tipo']}» no válido (debe ser {', '.join(codes)}; «otros» no lleva reglas)")
        if not r["patron"]:
            continue
        try:
            rx = re.compile(r["patron"])
        except re.error as e:
            raise DataError(f"{where}: el patrón «{r['patron']}» no es una expresión regular válida ({e})")
        rules.append({"tipo": r["tipo"], "patron": r["patron"], "rx": rx, "descripcion": r["descripcion"], "linea": line})
    return rules


def classify_tipos(data: dict, rules: list[dict]) -> list[dict]:
    """Un registro por promotor: tipo elegido (primera regla) y todas las reglas que coinciden."""
    out = []
    for name, key in zip(data["promotores"], data["promotor_keys"]):
        hits = [r for r in rules if r["rx"].search(key)]
        out.append({"nombre": name, "clave": key, "tipo": hits[0]["tipo"] if hits else "otros", "hits": hits})
    return out


def add_tipos(data: dict, clasif: list[dict]) -> None:
    idx = {c: i for i, (c, _) in enumerate(TIPOS)}
    data["tipos"] = [[c, label] for c, label in TIPOS]
    data["promotor_tipo"] = [idx[c["tipo"]] for c in clasif]


_PUBLICA = re.compile(r"\b(MUNICIPAL|SME|PUBLICA|PUBLICO)\b")
_ENTIDAD = re.compile(r"\b(JUNTA|CONSEJERIA|CONFEDERACION|DIPUTACION|GOBIERNO|CABILDO|SERV|CORPORACION PUBLICA|MUTUALIDAD|CRUZ ROJA|CAJA RURAL)\b")
_MONTE = re.compile(r"\bMONTES?\b|\bCOMUNIDAD DE TERRENOS\b")


def write_informe_tipos(path: Path, data: dict, clasif: list[dict], rules: list[dict], df) -> None:
    """Informe para revisar a mano (no se publica): recuento y casos dudosos."""
    label = dict(TIPOS)
    nproj = df["promotor"].map(_prom_key).value_counts().to_dict()
    by = {c: [x for x in clasif if x["tipo"] == c] for c, _ in TIPOS}
    L = ["# Tipo de promotor: recuento y casos dudosos", "",
         f"Generado por `scripts/prep.py` con el listado de proyectos a {date.fromisoformat(data['meta']['fecha_corte']).strftime('%d/%m/%Y')} "
         "y las reglas de `data/tipos_promotor.csv`. No se publica: es para revisar las reglas.", "",
         "Cada promotor recibe el tipo de la primera regla que coincide con su nombre (en mayúsculas, sin tildes ni puntuación). "
         "Lo que no coincide con ninguna regla va a «Otros»: no se adivina.", "",
         "## Recuento", "", "| Tipo | Promotores | Proyectos |", "|---|---|---|"]
    for c, lab in TIPOS:
        L.append(f"| {lab} | {len(by[c])} | {sum(nproj.get(x['clave'], 0) for x in by[c])} |")
    L.append(f"| **Total** | **{len(clasif)}** | **{sum(nproj.values())}** |")
    L += ["", "## Casos dudosos", ""]
    multi = [x for x in clasif if len({h['tipo'] for h in x["hits"]}) > 1]
    L.append(f"**Coinciden con reglas de dos tipos** ({len(multi)}): " + ("; ".join(
        f"{x['nombre']} → {label[x['tipo']]} (también {', '.join(sorted({label[h['tipo']] for h in x['hits']} - {label[x['tipo']]}))})" for x in multi) or "ninguno") + ".")
    L.append("")
    concretas = [r for r in rules if r["patron"].startswith("^") and r["patron"].endswith("$")]
    L.append("**Reglas de caso concreto** (un solo nombre, por una errata del registro):")
    L += [f"- {x['nombre']} → {label[x['tipo']]}: {r['descripcion']}" for r in concretas for x in clasif if x["hits"] and x["hits"][0] is r] or ["- ninguna"]
    L.append("")
    pub = [x for x in by["empresa"] if _PUBLICA.search(x["clave"])]
    L.append("**Empresas públicas o municipales** (cuentan como «Empresa» por su forma jurídica):")
    L += [f"- {x['nombre']}" for x in pub] or ["- ninguna"]
    L.append("")
    otros = by["otros"]
    ent = [x for x in otros if _ENTIDAD.search(x["clave"])]
    monte = [x for x in otros if x not in ent and _MONTE.search(x["clave"])]
    resto = [x for x in otros if x not in ent and x not in monte]
    L.append("**En «Otros», entidades públicas o sin ánimo de lucro cuyo nombre no lleva una palabra de las reglas** "
             "(juntas vecinales, organismos, cajas…). ¿Ayuntamiento, fundación o asociación? Hace falta una regla explícita:")
    L += [f"- {x['nombre']}" for x in ent] or ["- ninguna"]
    L.append("")
    L.append("**En «Otros», montes que no son comunidades de montes vecinales por su nombre** (juntas gestoras, comunidades de terrenos…):")
    L += [f"- {x['nombre']}" for x in monte] or ["- ninguno"]
    L.append("")
    L.append(f"**Resto de «Otros»** ({len(resto)}): personas físicas y entidades cuyo nombre no lleva forma jurídica "
             "(p. ej. una marca sin «S.A.»). Se dejan en «Otros» aunque sean empresas conocidas:")
    L += [f"- {x['nombre']}" for x in resto]
    L.append("")
    comp = ROOT / "data" / "compradores.json"
    L.append("**Intermediario.** El nombre no dice si un promotor actúa como intermediario, así que no hay reglas por patrón; "
             "solo se asigna con una fila de nombre exacto en `tipos_promotor.csv`. Hoy no hay ninguna.")
    if comp.exists():
        C = json.loads(comp.read_text(encoding="utf-8"))
        keys = set(data["promotor_keys"])
        cand = [c for c in C.get("c", []) if c.get("r") in ("intermediario", "ambos") and _prom_key(c.get("n", "")) in keys]
        fm = C.get("meta", {}).get("fecha_movimientos", "")
        L.append(f"Candidatos según el listado de movimientos ({date.fromisoformat(fm).strftime('%d/%m/%Y') if fm else 'sin fecha'}): titulares con rol "
                 "«intermediario» o «ambos» cuyo nombre coincide exactamente con un promotor:")
        L += [f"- {c['n']} (rol {c['r']}: {c.get('tr', 0)} t recibidas por traspaso que aún conserva, {c.get('tt', 0)} t cedidas). "
              f"Para marcarlo: `intermediario,^{_prom_key(c['n'])}$,revisado a mano`" for c in cand] or ["- ninguno"]
    L.append("")
    L += ["## Reglas", "", "| Tipo | Patrón | Descripción | Promotores |", "|---|---|---|---|"]
    for r in rules:
        n = sum(1 for x in clasif if x["hits"] and x["hits"][0] is r)
        L.append(f"| {label[r['tipo']]} | `{r['patron'].replace('|', '\\|')}` | {r['descripcion']} | {n} |")
    path.write_text("\n".join(L) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("xlsx", nargs="?", type=Path, default=DEFAULT_XLSX)
    ap.add_argument("--geojson", type=Path, default=DEFAULT_GEOJSON)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--grupos", type=Path, default=DEFAULT_GRUPOS,
                    help="CSV de grupos empresariales (" + ", ".join(GRUPOS_COLS) + "); si falta o está vacío, sin agrupación")
    ap.add_argument("--tipos", type=Path, default=DEFAULT_TIPOS, help="reglas del tipo de promotor (tipo, patron, descripcion)")
    ap.add_argument("--mostrar-desarrollados-para", action="store_true",
                    help="incluye en los grupos las sociedades «desarrollado_para» (por defecto, MOSTRAR_DESARROLLADOS_PARA)")
    ap.add_argument("--artifact", action="store_true",
                    help="conserva la <meta> del visor de artifacts de claude.ai (para publicar allí; no para Vercel)")
    ap.add_argument("--sin-movimientos", action="store_true",
                    help="genera la página aunque falte data/compradores.json (sin la fecha del listado de movimientos)")
    a = ap.parse_args(argv)
    # Con la salida redirigida (log, CI, tarea programada) Windows usa cp1252 y
    # print("→") fallaría después de haber escrito la página.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")

    try:
        book = load_book(a.xlsx)
        header = read_header(book)
        df = read_projects(book)
        totals = check_totals(df, header)
        bajas = count_bajas(book)
        geo = build_geometry(a.geojson)
        data = build_data(df, header, bajas, geo)
        # Solo la fecha del listado de movimientos, para fecharlo aparte. Sin data/compradores.json
        # (lo genera scripts/compradores.py) la página saldría distinta sin avisar: se para, salvo
        # que se pida a propósito con --sin-movimientos.
        comp = ROOT / "data" / "compradores.json"
        if comp.exists():
            fm = json.loads(comp.read_text(encoding="utf-8")).get("meta", {}).get("fecha_movimientos")
            _require(fm, f"{comp.name} no trae meta.fecha_movimientos: vuelve a generarlo con scripts/compradores.py")
            data["meta"]["fecha_movimientos"] = fm
        else:
            _require(a.sin_movimientos, f"Falta {comp.relative_to(ROOT).as_posix()}: genéralo antes con "
                     "`python scripts/compradores.py`, o ejecuta prep.py con --sin-movimientos para publicar sin la fecha de movimientos")
        rules = read_tipos(a.tipos)
        clasif = classify_tipos(data, rules)
        add_tipos(data, clasif)
        if a.out.resolve() == DEFAULT_OUT.resolve():  # el informe, solo con la salida de siempre
            write_informe_tipos(INFORME_TIPOS, data, clasif, rules, df)
        check_privacy(df, data)
        geo_stats = add_geocoding(df, map_provinces(df, geo), data, geo)
        groups = read_groups(a.grupos, data, True if a.mostrar_desarrollados_para else None)
        page = build_site(data, geo, a.out, groups, artifact=a.artifact)
    except DataError as e:
        print(f"ERROR: {e}\nNo se ha generado la página.", file=sys.stderr)
        return 1

    paths_kb = sum(len(p["d"]) for p in geo["provinces"]) / 1024
    print(f"Corte {header['fecha']}: {totals['proyectos']} proyectos, "
          f"{totals['promotores']} promotores, {bajas} bajas (excluidas)")
    print(f"Municipios (aproximado): {geo_stats['ubicados']} ubicados, {geo_stats['sin_ubicar']} sin ubicar; "
          f"{geo_stats['revisar']} proyectos con candidatos en data/geo/revisar.csv")
    print("Grupos: " + (", ".join(f"{g['nombre']} ({len(g['claves'])} sociedades"
                                  + (f", {sum(v != 'propia' for v in g['relacion'].values())} de ellas desarrolladas para terceros" if any(v != 'propia' for v in g['relacion'].values()) else "")
                                  + ")" for g in groups)
                        if groups else f"ninguno ({a.grupos.name} vacío o ausente): sin agrupación"))
    tc = {c: sum(1 for x in clasif if x["tipo"] == c) for c, _ in TIPOS}
    print("Tipo de promotor: " + ", ".join(f"{lab} {tc[c]}" for c, lab in TIPOS))
    print(f"Paths SVG: {paths_kb:.1f} KB · página: {page.stat().st_size / 1024:.0f} KB → {page}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
