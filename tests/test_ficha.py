"""Datos de la ficha de proyecto: bolsa de garantía, serie inicial y composición de créditos."""
import re

import pytest

import prep

BOLSA_TOTAL = 205714  # cabecera del Excel, corte 30/09/2026 («Aportación a bolsa de garantía»)


@pytest.fixture(scope="session")
def data(df, xlsx, geo):
    return prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)


@pytest.fixture(scope="session")
def rows(data):
    f = {k: i for i, k in enumerate(data["fields"])}
    return [{k: r[i] for k, i in f.items()} for r in data["rows"]]


def test_bolsa_de_garantia_suma_la_cabecera(df, xlsx, rows):
    header = prep.read_header(xlsx)
    assert round(header["bolsa"]) == BOLSA_TOTAL
    assert round(df["bolsa"].sum()) == BOLSA_TOTAL
    assert round(sum(r["bolsa"] for r in rows)) == BOLSA_TOTAL


def test_campos_de_la_ficha_en_el_json(data):
    for k in ("descripcion", "observaciones", "bolsa", "cod_ini", "periodo", "fecha", "url"):
        assert k in data["fields"], k
    assert "contacto" not in data["fields"]


def test_codigo_inicial_se_recompone_tal_cual(df, rows):
    """«Cód. t disponibles al inicio» se guarda sin el codigoPA y se recompone igual que en el Excel."""
    for r, (_, x) in zip(rows, df.iterrows()):
        full = r["cod_ini"] if "/" in r["cod_ini"] else r["codigo_pa"] + "/" + r["cod_ini"]
        assert full == x["cod_ini"]


def test_serie_inicial_casa_con_retiradas_mas_disponibles(rows):
    """El tamaño de la serie es retiradas + disponibles en todos los proyectos menos uno (documentado)."""
    off = []
    for r in rows:
        m = re.fullmatch(r"(\d+)-(\d+)", r["cod_ini"])
        assert m, r["codigo_pa"]
        n = int(m.group(2)) - int(m.group(1)) + 1
        if n != round(r["retirada"] + r["disponible"]):
            off.append(r["codigo_pa"])
    assert off == ["2025-b093"]


def test_composicion_no_supera_la_prevista(rows):
    """Retirada + disponible + bolsa <= prevista en todos: la barra de la ficha nunca es negativa."""
    over = [r["codigo_pa"] for r in rows if r["retirada"] + r["disponible"] + r["bolsa"] > r["prevista"] + 1e-9]
    assert over == []


def test_proyecto_de_ejemplo(rows):
    r = next(r for r in rows if r["codigo_pa"] == "2022-b254")
    assert (r["prevista"], r["retirada"], r["disponible"], r["bolsa"]) == (228942, 1051, 40574, 4163)
    assert r["cod_ini"] == "00001-41625"
