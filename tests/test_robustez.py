"""Regresiones: cada test reproduce un fallo encontrado y comprueba que ya no ocurre."""
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

import openpyxl
import pytest

import prep

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "prep.py"
HEADER_ROW = 5  # fila de cabecera de columnas en el Excel actual (1-based)


@pytest.fixture(scope="session")
def variant(xlsx, tmp_path_factory):
    """Guarda una copia del Excel modificada por `edit(ws)` y devuelve su ruta."""
    base = tmp_path_factory.mktemp("variantes")

    def make(name, edit):
        wb = openpyxl.load_workbook(xlsx)
        edit(wb[prep.SHEET_PROJECTS])
        path = base / f"{name}.xlsx"
        wb.save(path)
        return path
    return make


def _col(ws, label):
    for c in range(1, ws.max_column + 1):
        v = ws.cell(HEADER_ROW, c).value
        if v and prep._fold(str(v)).startswith(prep.COL_LABELS[label]):
            return c
    raise KeyError(label)


def _swap_columns(ws, a, b):
    for r in range(HEADER_ROW, ws.max_row + 1):
        ca, cb = ws.cell(r, a), ws.cell(r, b)
        ca.value, cb.value = cb.value, ca.value


def _run(*args, env=None):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", env=env)


# --- Columnas por nombre, no por posición -------------------------------------

def test_columna_insertada_y_contacto_movido(df, variant):
    def edit(ws):
        _swap_columns(ws, _col(ws, "contacto"), _col(ws, "descripcion"))
        ws.insert_cols(3)
        ws.cell(HEADER_ROW, 3, "Municipio INE")
    moved = prep.read_projects(variant("reordenado", edit))
    for c in ("nombre", "provincia", "promotor", "descripcion", "contacto", "disponible", "url"):
        assert moved[c].tolist() == df[c].tolist(), c


def test_columna_que_falta_para(variant):
    def edit(ws):
        ws.cell(HEADER_ROW, _col(ws, "promotor"), "Titular")
    with pytest.raises(prep.DataError, match="PROMOTOR"):
        prep.read_projects(variant("sin_promotor", edit))


# --- La validación no depende de assert ---------------------------------------

def test_python_O_sigue_validando(variant, tmp_path):
    def edit(ws):
        ws["F2"] = 999  # total de retiradas de la cabecera manipulado
    bad = variant("cabecera_mala", edit)
    out = tmp_path / "out"
    r = _run("-O", str(SCRIPT), str(bad), "--out", str(out))
    assert r.returncode == 1
    assert "no cuadran" in r.stderr
    assert not (out / "index.html").exists()


def test_salida_redirigida_sin_utf8(tmp_path):
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONIOENCODING", "PYTHONUTF8")}
    r = _run(str(SCRIPT), "--out", str(tmp_path), env=env)
    assert r.returncode == 0, r.stderr
    assert (tmp_path / "index.html").exists()


# --- Números y fechas escritos como texto -------------------------------------

@pytest.mark.parametrize("raw, value", [
    (None, 0), ("", 0), (12, 12), (2.5, 2.5), ("12,5", 12.5), ("1.234,5", 1234.5),
    ("1.234.567", 1234567), ("12.5", 12.5), (" 7 ", 7),
])
def test_to_number(raw, value):
    assert prep._to_number(raw) == value


@pytest.mark.parametrize("raw", ["1.234", "abc", "12 t", True, float("inf")])
def test_to_number_rechaza(raw):
    with pytest.raises(ValueError):
        prep._to_number(raw)


@pytest.mark.parametrize("raw", ["10/12/2015", "10-12-2015", "2015-12-10"])
def test_to_date_dia_primero(raw):
    # pd.to_datetime("10/12/2015") daba el 12 de octubre.
    assert prep._to_date(raw) == date(2015, 12, 10)


def test_to_date_serial_excel():
    assert prep._to_date((date(2015, 12, 10) - date(1899, 12, 30)).days) == date(2015, 12, 10)


def test_to_date_rechaza_texto():
    with pytest.raises(ValueError):
        prep._to_date("diciembre")


def test_texto_ilegible_en_numero_para_con_fila(variant):
    def edit(ws):
        ws.cell(HEADER_ROW + 3, _col(ws, "disponible"), "1.234")
    with pytest.raises(prep.DataError, match=r"fila 8.*ambiguo"):
        prep.read_projects(variant("numero_ambiguo", edit))


# --- Coherencia de cifras -----------------------------------------------------

def test_promotores_misma_clave_en_totales_y_datos(df, geo):
    d = df.copy()
    d.loc[1, "promotor"] = d.loc[0, "promotor"].lower()
    data = prep.build_data(d, {"fecha": "2026-09-30"}, 0, geo)
    assert len(data["promotores"]) == prep.compute_totals(d)["promotores"]


def test_redondeo_como_excel():
    assert prep.same_total(28068.5, 28069)  # round() daría 28068
    assert prep.same_total(28069.269, 28069)
    assert not prep.same_total(28068.4, 28069)


def test_total_con_decimales_es_exacto():
    # La prevista viene con 2 decimales: debe coincidir a esa precisión, no «± 0,5».
    assert prep.same_total(11315923.209999999, 11315923.21)
    assert not prep.same_total(11315923.30, 11315923.21)
    assert not prep.same_total(11315923.0, 11315923.21)


# --- La cabecera de totales: un cambio de formato tiene que hacer fallar, no pasar callado ---

@pytest.mark.parametrize("celda, valor, mensaje", [
    ("E1", "TOTAL CO2 ESPERADO", "faltan"),        # etiqueta renombrada: ya no se reconoce
    ("F2", None, "vacío"),                          # total de retiradas borrado
    ("G2", "1.609.011 t", "no es un número"),       # total escrito como texto
    ("I2", "septiembre 2026", "no es una fecha"),   # fecha de corte ilegible
])
def test_cabecera_con_formato_cambiado_falla(variant, celda, valor, mensaje):
    def edit(ws):
        ws[celda] = valor
    with pytest.raises(prep.DataError, match=mensaje):
        prep.read_header(variant(f"cabecera_{celda}", edit))


# --- Privacidad ---------------------------------------------------------------

def _phone_of(df):
    for c in df["contacto"]:
        m = prep._PHONE.search(c)
        if m:
            return m.group(1)
    pytest.skip("Ningún contacto con teléfono en este corte")


def test_privacidad_detecta_telefono_en_descripcion(df, geo):
    d = df.copy()
    tel = _phone_of(d)
    d.loc[0, "descripcion"] = f"Contacto: {tel}"
    with pytest.raises(prep.DataError, match="teléfono"):
        prep.check_privacy(d, prep.build_data(d, {"fecha": "2026-09-30"}, 0, geo))


def test_privacidad_detecta_correo(df, geo):
    d = df.copy()
    d.loc[0, "observaciones"] = "Escribir a alguien@example.com"
    with pytest.raises(prep.DataError, match="correo"):
        prep.check_privacy(d, prep.build_data(d, {"fecha": "2026-09-30"}, 0, geo))
