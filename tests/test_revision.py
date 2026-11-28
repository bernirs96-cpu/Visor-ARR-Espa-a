"""Pruebas de la revisión backend (informe_revision_backend.md).

Hay dos clases:
- Guardas que deben pasar ya: lo que hay en dist/ no contiene NIF, correos ni teléfonos
  de contacto, y solo están los ficheros previstos.
- Hallazgos aún sin arreglar, marcados `xfail(strict=True)` con su ID (hoy, solo H3). H6 y H13
  se arreglaron en la revisión del 28/11/2026 y sus pruebas son ya normales.
  Fallan a propósito. Cuando se arregle el código pasarán, pytest dará XPASS y
  romperá la batería: en ese momento hay que quitar la marca.

No se usan datos reales de personas: los NIF sembrados son inventados (12345678Z,
B12345674) y los nombres de `privado/` solo se cuentan, nunca se imprimen.
"""
import csv
import json
import re

import pytest

import geocode
import prep

DIST = prep.DEFAULT_OUT
PRIVADO = prep.ROOT / "privado" / "personas_fisicas.csv"
MOV = prep.ROOT / "data" / "raw" / "listadomovimientos_16.xlsx"

# Lo que se sube a Vercel. Los ficheros que empiezan por punto (.vercel/, .gitignore)
# no se sirven: comprobado con curl, dan 404.
# vercel.json (H4) lo lee Vercel como configuración y no se sirve: comprobado, da 404.
PERMITIDOS = {"index.html", "grupos.js", "data.json", "vercel.json"}

_DNI_LETRAS = "TRWAGMYFPDXBNJZSQVHLCKE"
_DNI = re.compile(r"(?<![A-Z0-9])([XYZ]?\d{7,8}[A-Z])(?![A-Z0-9])")
_CIF = re.compile(r"(?<![A-Z0-9])([ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J])(?![A-Z0-9])")
_DATA_URI = re.compile(r"data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+")


def dni_valido(s: str) -> bool:
    n = s.replace("X", "0", 1).replace("Y", "1", 1).replace("Z", "2", 1) if s[0] in "XYZ" else s
    return len(n) == 9 and n[:8].isdigit() and _DNI_LETRAS[int(n[:8]) % 23] == n[8]


def cif_valido(s: str) -> bool:
    d = [int(c) for c in s[1:8]]
    pares = d[1] + d[3] + d[5]
    impares = sum(sum(divmod(2 * x, 10)) for x in (d[0], d[2], d[4], d[6]))
    c = (10 - (pares + impares) % 10) % 10
    return s[8] in (str(c), "JABCDEFGHI"[c])


def nifs_en(texto: str) -> list[str]:
    """NIF, NIE y CIF con dígito de control válido. Antes se quitan las fuentes en base64."""
    t = _DATA_URI.sub(" ", texto).upper()
    return sorted({m for m in _DNI.findall(t) if dni_valido(m)} | {m for m in _CIF.findall(t) if cif_valido(m)})


def publicados():
    return sorted(p for p in DIST.rglob("*") if p.is_file() and not any(x.startswith(".") for x in p.relative_to(DIST).parts))


# ---------------------------------------------------------------- guardas (deben pasar)

def test_verificadores_de_nif():
    assert dni_valido("12345678Z") and not dni_valido("12345678A")
    assert dni_valido("X1234567L") and not dni_valido("X1234567A")
    assert cif_valido("B12345674") and not cif_valido("B12345675")
    assert nifs_en("ver 12345678z y B12345674.") == ["12345678Z", "B12345674"]
    assert nifs_en("2022-b254/00001-41625 M123,45 L10 Z") == []


def test_dist_solo_ficheros_permitidos():
    """H3/H9: lo que se sirve es exactamente la lista prevista. Un compradores.json copiado a dist/ lo rompe."""
    if not DIST.exists():
        pytest.skip("sin dist/: ejecuta prep.py")
    assert {p.relative_to(DIST).as_posix() for p in publicados()} == PERMITIDOS


def test_dist_sin_ocultos_salvo_enlace_de_vercel():
    """Vercel sube los ficheros ocultos salvo .vercel/ y .gitignore: un .env.local en dist/ se publicaría.
    (`vercel link` lo crea con un token: hay que borrarlo antes de desplegar.)"""
    if not DIST.exists():
        pytest.skip("sin dist/: ejecuta prep.py")
    ocultos = {p.relative_to(DIST).as_posix() for p in DIST.rglob("*") if p.is_file()
               and any(x.startswith(".") for x in p.relative_to(DIST).parts)}
    assert {o for o in ocultos if not (o == ".gitignore" or o.startswith(".vercel/"))} == set()


@pytest.mark.parametrize("fn", sorted(PERMITIDOS))
def test_publicado_sin_nif_ni_correo(fn):
    """H3: ningún NIF/NIE/CIF con dígito de control válido ni correo en lo que se sirve."""
    p = DIST / fn
    if not p.exists():
        pytest.skip(f"sin dist/{fn}")
    txt = p.read_text(encoding="utf-8")
    assert nifs_en(txt) == []
    assert prep._EMAIL.findall(_DATA_URI.sub(" ", txt)) == []


@pytest.mark.skipif(not MOV.exists(), reason="sin el listado de movimientos")
@pytest.mark.parametrize("fn", sorted(PERMITIDOS))
def test_publicado_sin_nif_del_listado_de_movimientos(fn):
    """H3: ninguno de los NIF del Excel de movimientos (que tiene NIF de personas físicas) aparece en lo servido."""
    import compradores as cp
    p = DIST / fn
    if not p.exists():
        pytest.skip(f"sin dist/{fn}")
    mov = cp.read_movements(cp.DEFAULT_MOV)
    nifs = {cp._nif(n) for h in ("compensaciones", "cancelaciones", "traspasos") if "nif" in mov[h]["df"]
            for n in mov[h]["df"]["nif"] if n}
    assert len(nifs) > 500
    txt = p.read_text(encoding="utf-8").upper()
    assert sum(1 for n in nifs if n in txt) == 0


def test_publicado_sin_telefonos_de_contacto(df):
    """H3: los teléfonos de «Datos de contacto» no están en ningún fichero servido, no solo en las filas."""
    phones = {re.sub(r"\D", "", m) for c in df["contacto"] for m in prep._PHONE.findall(c)}
    assert len(phones) > 100
    for p in publicados():
        t = prep._DIGIT_SEP.sub("", _DATA_URI.sub(" ", p.read_text(encoding="utf-8")))
        runs = set(prep._DIGIT_RUN.findall(t))
        assert sum(1 for ph in phones if any(ph in r for r in runs)) == 0, p.name


@pytest.mark.skipif(not PRIVADO.exists(), reason="sin privado/personas_fisicas.csv")
def test_personas_fisicas_solo_como_promotor_del_registro():
    """H11: las personas físicas del listado de movimientos solo aparecen donde el MITECO ya las publica
    con nombre, como promotor de un proyecto. Nunca en otro campo, en los grupos ni como comprador."""
    with PRIVADO.open(encoding="utf-8", newline="") as fh:
        pf = {r["nombre"] for r in csv.DictReader(fh) if r["nombre"]}
    assert pf
    d = json.loads((DIST / "data.json").read_text(encoding="utf-8"))
    promotores = set(d["promotores"]) | set(d["promotor_keys"])
    fields = d["fields"]
    fuera = sum(1 for r in d["rows"] for k, v in zip(fields, r)
                if k != "promotor" and isinstance(v, str) and any(n in v for n in pf))
    assert fuera == 0
    gjs = DIST / "grupos.js"
    if gjs.exists():
        assert sum(1 for n in pf if n in gjs.read_text(encoding="utf-8")) == 0
    html = (DIST / "index.html").read_text(encoding="utf-8")
    assert {n for n in pf if n in html} <= promotores


# ---------------------------------------------------------------- hallazgos pendientes (xfail estricto)

@pytest.mark.xfail(strict=True, raises=AssertionError,
                   reason="H3: check_privacy solo busca correos y teléfonos de contacto, no NIF")
@pytest.mark.parametrize("nif", ["12345678Z", "X1234567L", "B12345674"])
def test_check_privacy_para_un_nif_sembrado(df, xlsx, geo, nif):
    df2 = df.copy()
    df2.loc[df2.index[0], "descripcion"] = f"{df2.loc[df2.index[0], 'descripcion']} Titular con NIF {nif}."
    data = prep.build_data(df2, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)
    try:
        prep.check_privacy(df2, data)
    except prep.DataError:
        return
    raise AssertionError("check_privacy no ha parado con un NIF en la descripción")


def test_codigo_pa_duplicado_para(df, xlsx, geo):
    """H13: mismo número de filas y mismos totales; solo cambia un codigoPA por el de otra fila.

    Antes ya lo paraba la geocodificación, pero más tarde y con «tiene que dar exactamente una fila
    por proyecto», sin decir cuál. Ahora build_data lo dice."""
    df2 = df.copy()
    pa = df2.loc[df2.index[0], "codigo_pa"]
    df2.loc[df2.index[1], "codigo_pa"] = pa
    with pytest.raises(prep.DataError, match="codigoPA repetido.*" + re.escape(pa)):
        prep.build_data(df2, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)


def test_codigo_pa_vacio_para(df, xlsx, geo):
    df2 = df.copy()
    df2.loc[df2.index[3], "codigo_pa"] = ""
    with pytest.raises(prep.DataError, match="sin codigoPA"):
        prep.build_data(df2, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)


def _main_sin_compradores(tmp_path, monkeypatch, *args):
    raiz = tmp_path / "raiz"
    (raiz / "data").mkdir(parents=True)  # sin compradores.json
    monkeypatch.setattr(prep, "ROOT", raiz)
    monkeypatch.setattr(geocode, "write", lambda *a, **k: None)  # no reescribir data/geo/ del repo
    return prep.main(["--out", str(tmp_path / "dist"), *args])


def test_sin_compradores_json_para(tmp_path, monkeypatch, capsys):
    """H6: sin data/compradores.json, prep.py para con un mensaje y no escribe la página."""
    assert _main_sin_compradores(tmp_path, monkeypatch) == 1
    assert "compradores.json" in capsys.readouterr().err
    assert not (tmp_path / "dist" / "index.html").exists()


def test_sin_movimientos_a_proposito(tmp_path, monkeypatch):
    """Con --sin-movimientos se genera igual, sin la fecha de movimientos."""
    assert _main_sin_compradores(tmp_path, monkeypatch, "--sin-movimientos") == 0
    d = json.loads((tmp_path / "dist" / "data.json").read_text(encoding="utf-8"))
    assert "fecha_movimientos" not in d["meta"]


# ---------------------------------------------------------------- CSV revisados a mano

_CSV_CON_COMA = {
    "tipos": ("tipo,patron,descripcion\n", "empresa,\\bSLU\\b,forma jurídica, sin comillas\n"),
    "grupos": ("grupo,sociedad_registral,relacion,criterio,fuente\n", "X,KODAMA SPIRITS.L.,propia,mismo grupo, según su web,web\n"),
}


@pytest.mark.parametrize("cual", sorted(_CSV_CON_COMA))
def test_csv_con_una_coma_sin_comillas_da_un_error_claro(tmp_path, cual):
    """Antes: AttributeError ('NoneType' object has no attribute 'strip'). Ahora: la línea y qué hacer."""
    head, row = _CSV_CON_COMA[cual]
    p = tmp_path / f"{cual}.csv"
    p.write_text(head + row, encoding="utf-8")
    leer = {"tipos": lambda: prep.read_tipos(p),
            "grupos": lambda: prep.read_groups(p, {"promotor_keys": ["KODAMA SPIRITSL"]})}[cual]
    with pytest.raises(prep.DataError, match=r"línea 2: tiene más campos que columnas"):
        leer()


def test_csv_de_compradores_con_una_coma_sin_comillas(tmp_path):
    import compradores as cp
    p = tmp_path / "alias.csv"
    p.write_text("clave_variante,clave_canonica,estado,motivo\na,b,pendiente,dudoso, revisar\n", encoding="utf-8")
    with pytest.raises(prep.DataError, match=r"alias.csv, línea 2: tiene más campos"):
        cp._read_csv(p, ["clave_variante", "clave_canonica", "estado", "motivo"])


# ---------------------------------------------------------------- H16: <meta> del visor de artifacts

@pytest.mark.parametrize("artifact", [False, True])
def test_meta_del_visor_de_artifacts_solo_con_artifact(df, xlsx, geo, tmp_path, artifact):
    """Para Vercel (por defecto) la <meta name="claude:viewport-fit-sides"> no sale; con --artifact, sí."""
    data = prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)
    page = prep.build_site(data, geo, tmp_path, None, artifact=artifact)
    html = page.read_text(encoding="utf-8")
    assert (prep.ARTIFACT_META in html) is artifact
    assert '<meta name="viewport"' in html and "<title>" in html  # el resto del <head> sigue


def test_dist_para_vercel_sin_meta_del_visor():
    if not (DIST / "index.html").exists():
        pytest.skip("sin dist/")
    assert "claude:viewport-fit-sides" not in (DIST / "index.html").read_text(encoding="utf-8")


# ---------------------------------------------------------------- H4: cabeceras de seguridad (vercel.json)

@pytest.mark.parametrize("artifact", [False, True])
def test_vercel_json_solo_para_vercel(df, xlsx, geo, tmp_path, artifact):
    data = prep.build_data(df, prep.read_header(xlsx), prep.count_bajas(xlsx), geo)
    (tmp_path / "vercel.json").write_text("{}", encoding="utf-8")  # uno viejo: con --artifact se borra
    prep.build_site(data, geo, tmp_path, None, artifact=artifact)
    assert (tmp_path / "vercel.json").exists() is not artifact


def _cabeceras(dist):
    cfg = json.loads((dist / "vercel.json").read_text(encoding="utf-8"))
    assert [b["source"] for b in cfg["headers"]] == ["/(.*)"] and set(cfg) == {"headers"}
    return {h["key"]: h["value"] for h in cfg["headers"][0]["headers"]}


def test_vercel_json_cabeceras_y_hash_del_script():
    """El hash de la CSP es el del único <script> en línea de dist/index.html: si no cuadra, la CSP lo bloquearía."""
    if not (DIST / "vercel.json").exists():
        pytest.skip("sin dist/vercel.json")
    import base64, hashlib
    h = _cabeceras(DIST)
    assert h["X-Content-Type-Options"] == "nosniff"
    assert h["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in h["Permissions-Policy"] and "geolocation=()" in h["Permissions-Policy"]
    assert h["X-Frame-Options"] == "DENY" and h["Content-Security-Policy"] == "frame-ancestors 'none'"
    html = (DIST / "index.html").read_text(encoding="utf-8")
    (script,) = re.findall(r"<script>(.*?)</script>", html, flags=re.S)
    want = "'sha256-" + base64.b64encode(hashlib.sha256(script.encode("utf-8")).digest()).decode() + "'"
    csp = h["Content-Security-Policy-Report-Only"]
    assert f"script-src 'self' {want}" in csp and "default-src 'none'" in csp
    assert "unsafe-eval" not in csp and "script-src 'self' 'unsafe-inline'" not in csp
