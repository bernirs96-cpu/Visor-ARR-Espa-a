"""Datos de compradores (scripts/compradores.py): cabeceras, privacidad, sumas y reglas de nombres."""
import json
import re

import pandas as pd
import pytest

import compradores as cp
from prep import DataError

# El listado de movimientos trae NIF y no se versiona (.gitignore): sin él (p. ej. en la CI) no hay nada que probar aquí.
if not cp.DEFAULT_MOV.exists():
    pytest.skip(f"sin {cp.DEFAULT_MOV.name} (no se versiona: trae NIF)", allow_module_level=True)

# Cifras de cabecera del listado de movimientos a 2026-11-05 (enunciado de la tanda 8).
CABECERA = {
    "compensaciones": {"t": 238_754, "n": 1_681, "proyectos": 362},
    "cancelaciones": {"t": 46_461, "n": 122, "proyectos": 39},
    "traspasos": {"t": 191_899, "n": 449, "proyectos": 212},
}
BOLSA = 214_588


@pytest.fixture(scope="module")
def R(tmp_path_factory):
    out = tmp_path_factory.mktemp("compradores")
    r = cp.run(cp.DEFAULT_MOV, cp.DEFAULT_PROY, out_dir=out, report=out / "informe.md", private_dir=out / "privado")
    r["out"] = out
    return r


@pytest.fixture(scope="module")
def pub(R):
    return json.loads((R["out"] / "compradores.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def conc(R):
    return json.loads((R["out"] / "conciliacion.json").read_text(encoding="utf-8"))


# ---------------------------------------------------------------- cabeceras
@pytest.mark.parametrize("hoja", list(CABECERA))
def test_cifras_de_cabecera(R, hoja):
    v = R["val"][hoja]
    assert {k: v[k] for k in ("t", "n", "proyectos")} == CABECERA[hoja]
    assert {k: v["cabecera"][k] for k in ("t", "n", "proyectos")} == CABECERA[hoja]


def test_bolsa_y_anulaciones(R):
    a = R["val"]["anulaciones"]
    assert a["bolsa"] == BOLSA
    assert a["anul_resp"] == a["bolsa_empleada"] == 1_403
    assert a["anul_no_resp"] == 3_312
    assert a["bolsa"] - a["bolsa_empleada"] == a["bolsa_remanente"]


def test_para_si_no_cuadra_la_cabecera():
    mov = cp.read_movements(cp.DEFAULT_MOV)
    mov["cancelaciones"]["df"].loc[0, "t"] += 1
    with pytest.raises(DataError, match="cabecera"):
        cp.validate_movements(mov)


def test_cabecera_por_texto_no_por_posicion():
    """La fila y las columnas se localizan por su texto: filas y columnas de más no la mueven."""
    hdr = ["CEDENTE", "RECEPTOR", None, "t CO2", "CÓDIGO UNIDADES", "CÓDIGO  PROYECTO", "NOMBRE PROYECTO (origen)", "FECHA  TRASPASO"]
    raw = pd.DataFrame([[None] * 10, ["Nº TRASPASOS", 2] + [None] * 8, [None] * 10, [None, None] + hdr,
                        [None, None, "A, S.L.", "B, S.A.", None, 5, "2020-b001-d1/00001-00005", "2020-b001", "X", "2024-01-01"]])
    h, idx = cp._find_header(raw, cp.SHEETS["traspasos"]["cols"], "TRASPASOS")
    assert h == 3
    assert idx == {"ced": 2, "rec": 3, "t": 5, "cu": 6, "cp": 7, "np": 8, "f": 9}
    assert cp._totals(raw, [("n", "NTRASPASOS")], h, "TRASPASOS") == {"n": 2}


def test_columna_duplicada_para():
    raw = pd.DataFrame([["CEDENTE", "RECEPTOR", "t CO2", "t CO2", "CÓDIGO UNIDADES", "CÓDIGO PROYECTO", "NOMBRE PROYECTO", "FECHA TRASPASO"]])
    with pytest.raises(DataError, match="aparece 2 veces"):
        cp._find_header(raw, cp.SHEETS["traspasos"]["cols"], "TRASPASOS")


# ---------------------------------------------------------------- privacidad
def _nifs():
    mov = cp.read_movements(cp.DEFAULT_MOV)
    return {cp._nif(n) for n in mov["compensaciones"]["df"]["nif"] if n}


@pytest.mark.parametrize("fn", ["compradores.json", "conciliacion.json", "informe.md"])
def test_ningun_nif_en_las_salidas(R, fn):
    txt = (R["out"] / fn).read_text(encoding="utf-8").upper()
    nifs = _nifs()
    assert len(nifs) > 500  # 614 NIF distintos en 1.679 filas
    assert [n for n in nifs if n in txt] == []
    assert "NIF\"" not in txt and "\"NIF" not in txt  # tampoco como clave


@pytest.mark.parametrize("fn", ["compradores.json", "conciliacion.json"])
def test_ningun_nombre_de_persona_fisica_en_los_json(R, fn):
    data = json.loads((R["out"] / fn).read_text(encoding="utf-8"))
    assert R["pf_names"], "debería haber personas físicas que esconder"
    assert R["pf_names"] & set(cp._strings(data)) == set()


def test_ningun_nombre_de_persona_fisica_en_el_informe(R):
    txt = (R["out"] / "informe.md").read_text(encoding="utf-8")
    assert [n for n in R["pf_names"] if n in txt] == []


def test_personas_fisicas_agregadas_y_lista_local(R, pub):
    pf = [c for c in pub["c"] if c["i"] == cp.PF_ID]
    assert len(pf) == 1 and pf[0]["n"] == "Persona física"
    assert pf[0]["nt"] == sum(1 for c in R["ent"]["comp"].values() if c["tipo"] == "persona")
    priv = (R["out"] / "privado" / "personas_fisicas.csv").read_text(encoding="utf-8")
    assert all(n in priv for n in R["pf_names"])


def test_dni_es_persona_fisica():
    assert cp.nif_kind("12345678Z") == "persona"
    assert cp.nif_kind("X1234567L") == "persona"
    assert cp.nif_kind("B12345678") == "entidad"


# ---------------------------------------------------------------- sumas
def test_suma_por_titular_es_el_total_de_cada_hoja(pub):
    c = pub["c"]
    assert sum(x["tc"] for x in c) == CABECERA["compensaciones"]["t"]
    assert sum(x["tk"] for x in c) == CABECERA["cancelaciones"]["t"]
    assert sum(x["tr"] for x in c) == CABECERA["traspasos"]["t"]
    assert sum(x["tt"] for x in c) == CABECERA["traspasos"]["t"]


def test_suma_titular_por_proyecto_y_enlaces(pub):
    assert sum(m[2] for m in pub["m"]) == CABECERA["compensaciones"]["t"]
    assert sum(m[3] for m in pub["m"]) == CABECERA["cancelaciones"]["t"]
    assert sum(m[4] for m in pub["m"]) == CABECERA["traspasos"]["t"]
    assert sum(m[5] for m in pub["m"]) == CABECERA["compensaciones"]["n"]
    assert sum(m[6] for m in pub["m"]) == CABECERA["cancelaciones"]["n"]
    assert sum(e[2] for e in pub["e"]) == CABECERA["traspasos"]["t"]
    assert sum(e[3] for e in pub["e"]) == CABECERA["traspasos"]["n"]


def test_compensado_de_proyectos_propios(pub):
    own = [c for c in pub["c"] if "tcp" in c]
    assert own, "ningún titular compensa con sus propios proyectos"
    for c in own:
        assert 0 <= c["tcp"] <= c["tc"] and 0 <= c["tkp"] <= c["tk"] and c["tcp"] + c["tkp"] > 0
        assert "promotor" in c.get("f", [])
    assert all("tcp" not in c for c in pub["c"] if c["i"] == cp.PF_ID)


def test_serie_por_anio_de_huella_suma_lo_compensado(pub):
    for c in pub["c"]:
        assert sum(c["s"].values()) == c["tc"]
        assert (c["a0"] is None) == (c["tc"] == 0)


def test_ids_unicos_y_referencias_validas(pub):
    ids = [c["i"] for c in pub["c"]]
    assert len(ids) == len(set(ids))
    s = set(ids)
    assert all(m[0] in s for m in pub["m"]) and all(e[0] in s and e[1] in s for e in pub["e"])


def test_no_localizados_se_conservan(R, pub):
    nl = R["cross"]["_no_localizados"]
    assert nl
    codes = {m[1] for m in pub["m"]}
    assert all(k in codes and pub["p"][k]["e"] == "x" for k in nl)


# ---------------------------------------------------------------- nombres
@pytest.mark.parametrize("nombre,clave", [
    ("ENGIE ESPAÑA RENOVABLES S.L.U.", "engie espana renovables"),
    ("Ibercaja Gestión, S.G.I.I.C., S.A.U.,", "ibercaja gestion"),
    ("BANCO FORESTAL HUELLA DE CARBONO SOCIEDAD LIMITADA", "banco forestal huella de carbono"),
    ("AXA SEGUROS GENERALES, S.A. DE SEGUROS Y REASEGUROS", "axa seguros generales sa de seguros y reaseguros"),
    ("TORRES Y SAEZ, S.A.U.", "torres y saez"),
    ("Uría  Menéndez Abogados, S.L.P.", "uria menendez abogados"),
    ("C.M.V.M.C. DE ARAÑO", "cmvmc de arano"),
    ("S.A.", "sa"),
])
def test_clave_de_nombre(nombre, clave):
    assert cp.name_key(nombre) == clave


@pytest.mark.parametrize("nombre,forma", [
    ("CLIMATETRADE CORP", True), ("WAYAJ  INC", True), ("SUMA CAPITAL S.G.E.I.C. S.A.", True),
    ("Air France", False), ("JUAN PÉREZ", False), ("SAAVEDRA", False),
])
def test_forma_juridica(nombre, forma):
    assert cp.has_legal_form(nombre) is forma


def test_sin_coincidencia_difusa(R):
    """Dos titulares solo comparten entidad por clave exacta, NIF o un alias aprobado del fichero."""
    ent = R["ent"]
    aprobados = {frozenset((a["clave_variante"], a["clave_canonica"])) for a in ent["alias_applied"]}
    nif_pairs = {frozenset(ks) for ks in ent["nif_merges"]}
    for c in ent["comp"].values():
        if len(c["keys"]) > 1:
            ks = c["keys"]
            assert any(p <= ks for p in aprobados | nif_pairs), ks


def test_alias_pendientes_no_se_aplican(R):
    ent = R["ent"]
    for a in ent["alias_pending"] + ent["alias_rejected"]:
        ra, rb = ent["uf"].find(a["clave_variante"]), ent["uf"].find(a["clave_canonica"])
        assert ra != rb, a


def test_grupo_solo_desde_fichero(R, pub):
    assert len([c for c in pub["c"] if "g" in c]) == len(R["ent"]["grupos"])


# ---------------------------------------------------------------- conciliación
def test_conciliacion_totales(conc):
    res = conc["resumen"]
    assert res["total_retiradas_activos"] == 448_440
    assert res["total_comp_canc_todos"] == CABECERA["compensaciones"]["t"] + CABECERA["cancelaciones"]["t"]
    assert res["cuadran"] + res["con_diferencia"] == res["proyectos_activos"] == 1_377
    assert sum(d["proyectos"] for d in res["distribucion"]) == 1_377
    i = conc["cols"].index("dif")
    assert res["con_diferencia"] == sum(1 for f in conc["filas"] if f[1] == "activo" and f[i] != 0)


def test_conciliacion_no_fuerza_el_cuadre(conc):
    res = conc["resumen"]
    best = next(h for h in res["hipotesis"] if h["id"] == res["mejor"])
    assert best["no_cuadran"] == len(res["residuos"])
    assert all(abs(r["residuo"]) >= 1 for r in res["residuos"])


def test_ruta_y_rango_de_unidades():
    assert cp.unit_route("2023-b143-d0002216-d0002304-c0001754/00002-00031") == "ddc"
    assert cp.unit_count("2023-b143-d0002216-d0002304-c0001754/00002-00031") == 30
    assert cp.norm_code("2022-B242") == "2022-b242"


def test_privado_fuera_de_dist():
    dist = cp.ROOT / "dist"
    if dist.exists():
        assert not list(dist.rglob("personas_fisicas*"))
        assert not list(dist.rglob("compradores.json"))  # aún no se publica: la interfaz no se ha tocado
