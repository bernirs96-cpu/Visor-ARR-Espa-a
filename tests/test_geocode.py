"""Geocodificación aproximada (fase 2): casos conocidos y reglas que detienen el pipeline."""
import csv

import pytest

import geocode
import prep


@pytest.fixture(scope="session")
def centroids():
    try:
        return geocode.load_centroids()
    except geocode.GeocodeError as e:
        pytest.skip(str(e))


@pytest.fixture(scope="session")
def index(centroids):
    return geocode.Index(centroids)


@pytest.fixture(scope="session")
def alias(index):
    return geocode.load_pairs(geocode.ALIAS, geocode.ALIAS_COLUMNS, index)


@pytest.fixture(scope="session")
def projects(df, geo):
    codes = prep.map_provinces(df, geo)
    return [{"codigoPA": r.codigo_pa, "proyecto": r.nombre, "cod_prov": c, "localizacion": r.localizacion}
            for r, c in zip(df.itertuples(index=False), codes)]


@pytest.fixture(scope="session")
def geocoded(projects, centroids):
    """Lo mismo que hace prep.py, con los alias y los difusos aprobados del repositorio."""
    return geocode.geocode(projects, centroids)


def names(index, ids):
    return [index.muni[i]["name"] for i in ids]


def locate(index, alias, text, prov, fuzzy_ok=None):
    ids, calidad = geocode.match(text, prov, index, alias, fuzzy_ok or {})
    return names(index, ids), calidad


# --------------------------------------------------------------------------- casos conocidos

def test_ainsa_es_ainsa_sobrarbe_no_aisa(index, alias):
    got, calidad = locate(index, alias, "Ainsa", "22")
    assert got == ["Aínsa-Sobrarbe"] and "Aisa" not in got
    assert calidad == "exacto_partes"


def test_as_pontes(index, alias):
    assert locate(index, alias, "As Pontes", "15")[0] == ["As Pontes de García Rodríguez"]


def test_forcarey_es_forcarei(index, alias):
    assert locate(index, alias, "Forcarey", "36") == (["Forcarei"], "alias_manual")


def test_mora_de_ebro_es_mora_d_ebre(index, alias):
    assert locate(index, alias, "Mora de Ebro", "43") == (["Móra d'Ebre"], "alias_manual")


def test_lista_de_tres_municipios(index, alias):
    got, calidad = locate(index, alias, "Moguer, Almonte y Lucena del Puerto", "21")
    assert sorted(got) == ["Almonte", "Lucena del Puerto", "Moguer"]
    assert calidad == "exacto_partes+multi"


def test_lista_con_un_nombre_abreviado(index, alias):
    # «Escacena» es el comienzo de un solo nombre (Escacena del Campo): no se pierden los otros dos.
    got, calidad = locate(index, alias, "Berrocal, Escacena y Paterna del Campo", "21")
    assert sorted(got) == ["Berrocal", "Escacena del Campo", "Paterna del Campo"]
    assert calidad == "contiene"


def test_varios_nombres_dentro_del_texto_no_se_elige_uno(index):
    # Dos municipios distintos dentro del texto: ambiguo, no se toma el más largo.
    assert index.contains("21", geocode.norm("monte entre berrocal y paterna del campo")) is None
    # Un nombre dentro de otro más largo sí se resuelve al largo.
    assert names(index, index.contains("21", geocode.norm("finca en paterna del campo"))) == ["Paterna del Campo"]


def test_montoro_en_teruel_queda_sin_ubicar(index, alias):
    # Montoro es de Córdoba (14); el proyecto es de Teruel (44): no se fuerza.
    assert locate(index, alias, "Montoro", "44") == ([], "sin_ubicar")


def test_total_ubicados(geocoded):
    rows, _ = geocoded
    ubicados = sum(1 for r in rows if r["ine_municipios"])
    assert ubicados >= 1369, (
        f"{ubicados} ubicados: faltan aprobaciones de data/geo/revisar.csv en "
        "data/geo/difusos_aprobados.csv (o alias en data/geo/alias.csv)")


# --------------------------------------------------------------------------- reglas

def test_prefijo_ine_igual_a_provincia(geocoded):
    rows, _ = geocoded
    for r in rows:
        for i in filter(None, r["ine_municipios"].split(";")):
            assert i[:2] == r["cod_prov"], r


def test_una_fila_por_proyecto_en_el_mismo_orden(geocoded, projects):
    rows, _ = geocoded
    assert [r["codigoPA"] for r in rows] == [p["codigoPA"] for p in projects]
    assert {r["calidad"] for r in rows} <= set(geocode.CALIDADES)


def test_sin_ubicar_no_tiene_posicion_y_va_a_revisar(geocoded):
    rows, review = geocoded
    pending = {r["codigoPA"] for r in review}
    for r in rows:
        if r["calidad"] == "sin_ubicar":
            assert r["lon"] == r["lat"] == r["ine_municipios"] == ""
            assert r["codigoPA"] in pending
        else:
            assert r["lon"] != "" and r["lat"] != ""


def test_alias_de_otra_provincia_detiene_el_pipeline(tmp_path, projects, centroids):
    bad = tmp_path / "alias.csv"
    bad.write_text("provincia,texto,ine_id,motivo\n44,Montoro,14043,mal: Montoro es de Córdoba\n", encoding="utf-8")
    with pytest.raises(geocode.GeocodeError, match="no es de la provincia 44"):
        geocode.geocode(projects, centroids, alias_path=bad, fuzzy_path=tmp_path / "difusos.csv")


def test_alias_con_codigo_inexistente_detiene_el_pipeline(tmp_path, index):
    bad = tmp_path / "alias.csv"
    bad.write_text("provincia,texto,ine_id,motivo\n22,Ainsa,22999,no existe\n", encoding="utf-8")
    with pytest.raises(geocode.GeocodeError, match="no existe"):
        geocode.load_pairs(bad, geocode.ALIAS_COLUMNS, index)


def test_check_detiene_municipio_fuera_de_provincia(projects):
    rows = [{"codigoPA": p["codigoPA"], "cod_prov": p["cod_prov"], "ine_municipios": "", "calidad": "sin_ubicar"}
            for p in projects]
    rows[0]["ine_municipios"], rows[0]["calidad"] = "99001", "exacto"
    with pytest.raises(geocode.GeocodeError, match="fuera de la provincia"):
        geocode.check(projects, rows)


def test_check_detiene_filas_perdidas_o_duplicadas(projects):
    rows = [{"codigoPA": p["codigoPA"], "cod_prov": p["cod_prov"], "ine_municipios": "", "calidad": "sin_ubicar"}
            for p in projects]
    with pytest.raises(geocode.GeocodeError, match="una fila por proyecto"):
        geocode.check(projects, rows[:-1])
    with pytest.raises(geocode.GeocodeError, match="una fila por proyecto"):
        geocode.check(projects, rows[:-1] + rows[:1])


def test_parecido_no_se_aplica_sin_aprobacion(tmp_path, index, alias):
    # «Rocina del Condado» (errata de Rociana del Condado): solo se propone.
    assert locate(index, alias, "Rocina del Condado", "21") == ([], "sin_ubicar")
    assert any(c[1] == "Rociana del Condado" for c in index.similar("21", geocode.norm("Rocina del Condado")))
    ok = tmp_path / "difusos.csv"
    ok.write_text("provincia,texto,ine_id,revisado_por,motivo\n"
                  "21,Rocina del Condado,21061,test,errata\n", encoding="utf-8")
    approved = geocode.load_pairs(ok, geocode.FUZZY_COLUMNS, index)
    assert locate(index, alias, "Rocina del Condado", "21", approved) == (["Rociana del Condado"], "difuso")


def test_aisa_no_aparece_como_casado(geocoded):
    rows, _ = geocoded
    for r in rows:
        if r["cod_prov"] == "22" and geocode.norm(r["localizacion_registro"]) == "ainsa":
            assert r["municipios"] == "Aínsa-Sobrarbe"


def test_fila_de_revisar_se_aprueba_copiandola(geocoded):
    """El texto de revisar.csv es el original completo: copiarlo a difusos_aprobados lo casa."""
    rows, review = geocoded
    by_code = {r["codigoPA"]: r for r in rows}
    for r in review:
        assert r["texto"] == by_code[r["codigoPA"]]["localizacion_registro"]
        assert r["candidato_ine"] == "" or r["candidato_ine"][:2] == r["provincia"]


def test_tablas_humanas_tienen_cabecera(tmp_path):
    for path, cols in ((geocode.ALIAS, geocode.ALIAS_COLUMNS), (geocode.FUZZY_OK, geocode.FUZZY_COLUMNS)):
        with path.open(newline="", encoding="utf-8") as fh:
            assert next(csv.reader(fh)) == cols


# --------------------------------------------------------------------------- integración

def test_geocodificar_no_cambia_totales(df, xlsx, geo, monkeypatch):
    """add_geocoding solo añade campos: mismas filas, mismos totales."""
    header = prep.read_header(xlsx)
    base = prep.build_data(df, header, prep.count_bajas(xlsx), geo)
    data = prep.build_data(df, header, prep.count_bajas(xlsx), geo)
    monkeypatch.setattr(prep, "ensure_centroids", lambda: None)
    monkeypatch.setattr(prep.geocode, "write", lambda *a, **k: None)
    stats = prep.add_geocoding(df, prep.map_provinces(df, geo), data, geo)
    assert {k: v for k, v in data["meta"].items() if k != "geo"} == base["meta"]
    assert len(data["rows"]) == len(base["rows"])
    n = len(base["fields"])
    assert [r[:n] for r in data["rows"]] == base["rows"]
    assert stats["ubicados"] + stats["sin_ubicar"] == len(base["rows"])
    f = data["fields"]
    for r in data["rows"]:
        for i in filter(None, r[f.index("ine")].split(";")):
            assert i in data["municipios"]
