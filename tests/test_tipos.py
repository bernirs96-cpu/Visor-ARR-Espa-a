"""Tipo de promotor: reglas explícitas de data/tipos_promotor.csv; lo que no encaja va a «otros»."""
import pytest

import prep


@pytest.fixture(scope="session")
def data(df, xlsx, geo):
    d = prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)
    rules = prep.read_tipos(prep.DEFAULT_TIPOS)
    prep.add_tipos(d, prep.classify_tipos(d, rules))
    return d


def _tipo(data, name):
    return data["tipos"][data["promotor_tipo"][data["promotores"].index(name)]][0]


def _write(path, text):
    path.write_text("tipo,patron,descripcion\n" + text, encoding="utf-8")
    return path


def test_recuento_por_tipo(data):
    n = {c: 0 for c, _ in prep.TIPOS}
    for i in data["promotor_tipo"]:
        n[data["tipos"][i][0]] += 1
    assert n == {"comunidad_montes": 203, "ayuntamiento": 32, "empresa": 141,
                 "fundacion_asociacion": 17, "intermediario": 0, "otros": 67}
    assert len(data["promotor_tipo"]) == len(data["promotores"]) == 460


def test_orden_y_etiquetas(data):
    assert [c for c, _ in data["tipos"]] == ["comunidad_montes", "ayuntamiento", "empresa",
                                             "fundacion_asociacion", "intermediario", "otros"]


@pytest.mark.parametrize("name,tipo", [
    ("CMVMC DE CEXO", "comunidad_montes"),
    ("C.M.V.M.C. DE SABAXANS", "comunidad_montes"),
    ("COMUNIDADE DE MONTES VECIÑAIS EN MAN COMÚN DE CEPEDA", "comunidad_montes"),
    ("SMARTREE DESARROLLOS 1, S.L.U", "empresa"),
    ("KODAMA SPIRITS.L.", "empresa"),           # regla de caso concreto (forma jurídica pegada)
    ("MADERAS VILLAPOL, S.A.", "empresa"),
])
def test_casos(data, name, tipo):
    assert _tipo(data, name) == tipo


def test_sin_regla_va_a_otros(data):
    """Una marca sin forma jurídica no se adivina: queda en «otros»."""
    keys = dict(zip(data["promotor_keys"], data["promotores"]))
    assert _tipo(data, keys["OKLIMA"]) == "otros"


def test_primera_regla_gana(tmp_path, data):
    rules = prep.read_tipos(_write(tmp_path / "t.csv", "empresa,\\bSL\\b,a\ncomunidad_montes,\\bCMVMC\\b,b\n"))
    c = {x["nombre"]: x for x in prep.classify_tipos(data, rules)}
    assert c["CMVMC DE CEXO"]["tipo"] == "comunidad_montes"
    assert c["SMARTREE DESARROLLOS 1, S.L.U"]["tipo"] == "otros"  # «SLU» no es «SL»: la regla no lo alcanza


def test_fila_sin_patron_solo_documenta(tmp_path):
    assert prep.read_tipos(_write(tmp_path / "t.csv", "intermediario,,nota\n")) == []


@pytest.mark.parametrize("body,msg", [
    ("otros,X,nota\n", "no válido"),
    ("raro,X,nota\n", "no válido"),
    ("empresa,(,nota\n", "expresión regular"),
])
def test_errores_claros(tmp_path, body, msg):
    with pytest.raises(prep.DataError, match=msg):
        prep.read_tipos(_write(tmp_path / "t.csv", body))


def test_columnas(tmp_path):
    p = tmp_path / "t.csv"
    p.write_text("tipo,regex\nempresa,X\n", encoding="utf-8")
    with pytest.raises(prep.DataError, match="columnas"):
        prep.read_tipos(p)


def test_no_cambia_proyectos_ni_totales(df, xlsx, geo, data):
    base = prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)
    assert base["rows"] == data["rows"] and base["promotores"] == data["promotores"]
