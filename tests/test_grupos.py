"""Grupos empresariales: data/grupos.csv es la única fuente y nunca cambia proyectos ni totales."""
import csv

import pytest

import prep

# Grupo Sylvestris, corte 30/09/2026, sin filtros (cifras dadas por el propietario del visor).
REF_SYLVESTRIS = dict(proyectos=168, ha=4202, prevista=1543805, retirada=236, disponible=280461,
                      cedible=276319, cedible_pct=21.3, proyectos_cedibles=164, provincias=14, años=(2019, 2026))
SOCIEDADES = {"CARTERA BETULA SL", "CARTERA CASTANEA SL", "CARTERA FAGUS SL", "CARTERA PINUS SL",
              "CARTERA QUERCUS SL", "GRUPO SYLVESTRIS SL"}
REPSOL_IS = "REPSOL IMPACTO SOCIAL SL"  # la desarrolla Grupo Sylvestris; el promotor registral es Repsol
# Con MOSTRAR_DESARROLLADOS_PARA = True (cifras dadas por el propietario del visor)
REF_CON_DP = dict(proyectos=187, prevista=1656205, disponible=300701, cedible=276891)


@pytest.fixture(scope="session")
def data(df, xlsx, geo):
    return prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)


@pytest.fixture(scope="session")
def groups(data):
    return prep.read_groups(prep.DEFAULT_GRUPOS, data)


def _rows():
    with prep.DEFAULT_GRUPOS.open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _write(path, rows):
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(prep.GRUPOS_COLS)
        w.writerows(rows)
    return path


# (a) cada sociedad existe entre los promotores, con el nombre del MITECO
def test_sociedades_existen(data):
    keys = set(data["promotor_keys"])
    rows = _rows()
    assert rows, "data/grupos.csv no tiene filas"
    for r in rows:
        assert prep._prom_key(r["sociedad_registral"]) in keys, r
        assert r["sociedad_registral"] in data["promotores"], r  # escrita tal como figura en el MITECO
        assert r["relacion"] in prep.RELACIONES, r


def test_sociedad_desconocida_falla(tmp_path, data):
    f = _write(tmp_path / "g.csv", [["X", "Cartera Ulmus S.L.", "propia", "prueba", "prueba"]])
    with pytest.raises(prep.DataError, match="no aparece en el listado"):
        prep.read_groups(f, data)


def test_sociedad_desconocida_falla_aunque_no_se_muestre(tmp_path, data):
    f = _write(tmp_path / "g.csv", [["X", "CARTERA FAGUS S.L.", "propia", "prueba", "prueba"],
                                    ["X", "Repsol Inventada SL", "desarrollado_para", "prueba", "prueba"]])
    with pytest.raises(prep.DataError, match="no aparece en el listado"):
        prep.read_groups(f, data, False)


def test_relacion_invalida_falla(tmp_path, data):
    f = _write(tmp_path / "g.csv", [["X", "CARTERA FAGUS S.L.", "filial", "prueba", "prueba"]])
    with pytest.raises(prep.DataError, match="relacion «filial» no válida"):
        prep.read_groups(f, data)


def test_grupo_sin_propia_falla(tmp_path, data):
    f = _write(tmp_path / "g.csv", [["X", "REPSOL IMPACTO SOCIAL SL", "desarrollado_para", "prueba", "prueba"]])
    with pytest.raises(prep.DataError, match="ninguna sociedad «propia»"):
        prep.read_groups(f, data, True)


# (b) ninguna sociedad está en dos grupos
def test_sin_sociedades_en_dos_grupos(groups):
    claves = [k for g in groups for k in g["claves"]]
    assert len(claves) == len(set(claves))


def test_sociedad_en_dos_grupos_falla(tmp_path, data):
    f = _write(tmp_path / "g.csv", [
        ["Grupo A", "CARTERA FAGUS S.L.", "propia", "prueba", "prueba"],
        ["Grupo B", "CARTERA FAGUS S.L.", "propia", "prueba", "prueba"]])
    with pytest.raises(prep.DataError, match="está en dos grupos"):
        prep.read_groups(f, data)


def test_semilla(groups):
    assert [g["nombre"] for g in groups] == ["Grupo Sylvestris"]
    g = groups[0]
    assert g["id"] == "grupo-sylvestris" and set(g["claves"]) == SOCIEDADES
    assert g["fuente"] == "Confirmado por el propietario del visor" and g["criterio"] == "información directa del autor"
    assert set(g["relacion"].values()) == {"propia"}
    # Repsol Impacto Social está en el CSV como «desarrollado_para», pero no entra por defecto.
    assert prep.MOSTRAR_DESARROLLADOS_PARA is False
    assert any(r["sociedad_registral"] == REPSOL_IS and r["relacion"] == "desarrollado_para" for r in _rows())
    assert REPSOL_IS not in g["claves"] and REPSOL_IS not in g["relacion"]


def test_con_desarrollados_para(df, data):
    g = prep.read_groups(prep.DEFAULT_GRUPOS, data, True)[0]
    assert set(g["claves"]) == SOCIEDADES | {REPSOL_IS}
    assert g["relacion"][REPSOL_IS] == "desarrollado_para"
    assert all(g["relacion"][k] == "propia" for k in SOCIEDADES)
    key = df["promotor"].map(prep._prom_key)
    sel = df[key.isin(g["claves"])]
    ofert = sel[(sel["cesion"] == "SÍ") & (sel["disponible"] > 0)]
    r = REF_CON_DP
    assert len(sel) == r["proyectos"]
    assert round(sel["prevista"].sum()) == r["prevista"]
    assert round(sel["disponible"].sum()) == r["disponible"]
    assert round(ofert["disponible"].sum()) == r["cedible"]


# (c) cifras del grupo = suma de sus sociedades = referencia
def test_cifras_del_grupo(df, groups):
    key = df["promotor"].map(prep._prom_key)
    g = df[key.isin(groups[0]["claves"])]
    ofert = g[(g["cesion"] == "SÍ") & (g["disponible"] > 0)]
    tot_of = df.loc[(df["cesion"] == "SÍ") & (df["disponible"] > 0), "disponible"].sum()
    # suma por sociedad = total del grupo (ninguna fila se pierde ni se cuenta dos veces)
    per = g.groupby(key[g.index])
    assert per.size().sum() == len(g) and per.size().index.size == 6
    assert per["prevista"].sum().sum() == g["prevista"].sum()
    r = REF_SYLVESTRIS
    assert len(g) == r["proyectos"]
    assert round(g["superficie"].sum()) == r["ha"]
    assert round(g["prevista"].sum()) == r["prevista"]
    assert round(g["retirada"].sum()) == r["retirada"]
    assert round(g["disponible"].sum()) == r["disponible"]
    assert round(ofert["disponible"].sum()) == r["cedible"] and len(ofert) == r["proyectos_cedibles"]
    assert round(100 * ofert["disponible"].sum() / tot_of, 1) == r["cedible_pct"]
    assert g["provincia"].nunique() == r["provincias"]
    years = [f.year for f in g["fecha"]]
    assert (min(years), max(years)) == r["años"]


def test_agrupar_no_cambia_proyectos_ni_promotores(data, groups):
    # Los grupos no van en data.json: los 460 promotores y los proyectos quedan igual.
    assert "grupos" not in data and len(data["promotores"]) == 460 and len(data["rows"]) == 1377


# (d) archivo vacío o ausente: sin grupos, sin grupos.js y sin <script>
@pytest.mark.parametrize("caso", ["ausente", "vacío", "solo cabecera"])
def test_sin_archivo_no_hay_agrupacion(tmp_path, data, geo, caso):
    f = tmp_path / "grupos.csv"
    if caso == "vacío":
        f.write_text("", encoding="utf-8")
    elif caso == "solo cabecera":
        _write(f, [])
    if caso != "vacío":
        assert prep.read_groups(f, data) is None
    else:
        with pytest.raises(prep.DataError):  # sin cabecera no es un CSV de grupos válido
            prep.read_groups(f, data)
        f = tmp_path / "no-existe.csv"
    out = tmp_path / "dist"
    (out).mkdir()
    (out / "grupos.js").write_text("viejo", encoding="utf-8")  # uno anterior se borra
    page = prep.build_site(data, geo, out, prep.read_groups(f, data))
    html = page.read_text(encoding="utf-8")
    assert not (out / "grupos.js").exists()
    assert 'src="grupos.js"' not in html and "<!--__GRUPOS__-->" not in html


def test_con_archivo_hay_grupos_js(tmp_path, data, geo, groups):
    page = prep.build_site(data, geo, tmp_path, groups)
    js = (tmp_path / "grupos.js").read_text(encoding="utf-8")
    assert js.startswith("window.VISOR_GRUPOS = ") and "grupo-sylvestris" in js
    assert page.read_text(encoding="utf-8").count('<script src="grupos.js"></script>') == 1
    main = (tmp_path / "data.json").read_text(encoding="utf-8")
    assert "Grupo Sylvestris" not in main and "grupo-sylvestris" not in main  # no viaja en el JSON principal


# (e) concentración sin filtros: dos conjuntos distintos de diez
def test_concentracion(df):
    key = df["promotor"].map(prep._prom_key)
    of = df["disponible"].where((df["cesion"] == "SÍ") & (df["disponible"] > 0), 0)
    n = key.value_counts()
    t = of.groupby(key).sum()
    assert round(100 * n.nlargest(10).sum() / n.sum(), 1) == 33.2
    assert round(100 * t.nlargest(10).sum() / t.sum(), 1) == 48.9
    # los diez con más proyectos tienen solo el 39,1 % de lo cedible: no son los mismos diez
    assert round(100 * t[n.nlargest(10).index].sum() / t.sum(), 1) == 39.1
    assert (n == 1).sum() == 283
