"""Validación de totales: si algo no cuadra con la cabecera del Excel, falla."""
import json
import re

import pytest

import prep

# Cifras de referencia del corte 30/09/2026 (cabecera del Excel y cálculos verificados).
REFERENCIA = {
    "2026-09-30": {
        "proyectos": 1377, "promotores": 460, "superficie": 28069,
        "prevista": 11315923, "retirada": 448440, "disponible": 1609011,
        "bolsa": 205714, "bajas": 71,
        "ofertable_t": 1298974, "ofertable_n": 842,
        "cede_sin_disp": 188, "no_cede_con_disp": 148, "sin_dato": 175,
    }
}


@pytest.fixture(scope="session")
def header(xlsx):
    return prep.read_header(xlsx)


@pytest.fixture(scope="session")
def data(df, header, xlsx, geo):
    return prep.build_data(df, header, prep.count_bajas(xlsx), geo)


@pytest.fixture(scope="session")
def ref(header):
    r = REFERENCIA.get(header["fecha"])
    if r is None:
        pytest.skip(f"Sin cifras de referencia para el corte {header['fecha']}: añádelas a REFERENCIA")
    return r


def test_calculo_cuadra_con_cabecera(df, header):
    prep.check_totals(df, header)


@pytest.mark.parametrize("clave", prep.TOTAL_KEYS)
def test_total_igual_a_cabecera(df, header, clave):
    """Cada total calculado desde las filas coincide exactamente con la cabecera del
    Excel (a la precisión con que la cabecera lo da). prep.py hace la misma
    comprobación al regenerar y se para si falla."""
    calc = prep.compute_totals(df)[clave]
    assert prep.same_total(calc, header[clave]), f"{clave}: calculado {calc}, cabecera {header[clave]}"


@pytest.mark.parametrize("clave", ["proyectos", "promotores", "superficie", "prevista",
                                   "retirada", "disponible", "bolsa"])
def test_cabecera_y_calculo_igual_a_referencia(df, header, ref, clave):
    calc = prep.compute_totals(df)
    assert round(float(header[clave])) == ref[clave], "cabecera"
    assert round(calc[clave]) == ref[clave], "cálculo"


def test_bajas(xlsx, ref):
    assert prep.count_bajas(xlsx) == ref["bajas"]


def test_ofertables(data, ref):
    f = {k: i for i, k in enumerate(data["fields"])}
    rows = data["rows"]
    disp = lambda r: r[f["disponible"]]
    ces = lambda r: r[f["cesion"]]
    ofert = [r for r in rows if ces(r) == "S" and disp(r) > 0]
    assert len(ofert) == ref["ofertable_n"]
    assert sum(disp(r) for r in ofert) == ref["ofertable_t"]
    assert sum(1 for r in rows if ces(r) == "S" and disp(r) <= 0) == ref["cede_sin_disp"]
    assert sum(1 for r in rows if ces(r) == "N" and disp(r) > 0) == ref["no_cede_con_disp"]
    assert sum(1 for r in rows if ces(r) == "") == ref["sin_dato"]


def test_data_json_conserva_totales(data, header):
    """Lo que llega a la web suma lo mismo que la cabecera."""
    f = {k: i for i, k in enumerate(data["fields"])}
    rows = data["rows"]
    assert len(rows) == round(header["proyectos"])
    assert len({r[f["promotor"]] for r in rows}) == round(header["promotores"])
    for campo, clave in [("ha", "superficie"), ("prevista", "prevista"), ("retirada", "retirada"),
                         ("disponible", "disponible"), ("bolsa", "bolsa")]:
        assert round(sum(r[f[campo]] for r in rows)) == round(float(header[clave])), campo


def test_todas_las_provincias_mapeadas(df, geo):
    codes = prep.map_provinces(df, geo)
    assert codes.notna().all()


def test_sin_datos_de_contacto(data, df):
    assert "contacto" not in data["fields"]
    blob = json.dumps(data, ensure_ascii=False)
    assert not re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", blob), "hay correos en data.json"
    prep.check_privacy(df, data)  # teléfonos con o sin espacios, fijos y móviles


def test_geometria(geo):
    assert len(geo["provinces"]) == 52
    assert sum(len(p["d"]) for p in geo["provinces"]) < 100 * 1024


def test_embed_json_escapa_menor_que():
    s = prep.embed_json({"x": "</script><b>"})
    assert "<" not in s and "\\u003c/script" in s
