"""Promotores: clave exacta, sin agrupar entidades parecidas."""
import pytest

import prep

CLAVES = 460  # corte 30/09/2026: 460 nombres en el registro, 460 claves


@pytest.fixture(scope="session")
def data(df, xlsx, geo):
    return prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)


def test_460_claves_de_promotor(df, xlsx):
    keys = {prep._prom_key(n) for n in df["promotor"]}
    assert len(keys) == CLAVES, f"{len(keys)} claves: la normalización junta o separa promotores"
    assert df["promotor"].nunique() == CLAVES
    assert round(prep.read_header(xlsx)["promotores"]) == CLAVES


def test_clave_normaliza_sin_quitar_sufijos():
    k = prep._prom_key
    assert k("Carbon2Nature, S.A.U") == "CARBON2NATURE SAU"
    assert k("  CARTERA  BÉTULA S.L. ") == "CARTERA BETULA SL"
    assert k("Cartera Pinus, S.L.") != k("Cartera Quercus SL")
    assert k("Comunidade de Montes Vecinais en Man Común de Cepeda") != k("Comunidade de Montes Vecinais en Man Común de Novelúa")


def test_carteras_por_separado(data):
    carteras = [n for n in data["promotores"] if n.upper().startswith("CARTERA ")]
    assert len(carteras) == 5


def test_claves_en_data_json(data):
    keys = data["promotor_keys"]
    assert len(keys) == len(set(keys)) == len(data["promotores"]) == CLAVES
    assert keys == sorted(keys)
    assert all(prep._prom_key(n) == k for n, k in zip(data["promotores"], keys))
