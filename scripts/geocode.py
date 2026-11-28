"""Geocodificación APROXIMADA de los proyectos: municipio(s) de «Localización» -> centroide.

El registro no da coordenadas: «Localización» es texto libre con el municipio (a veces
varios, a veces en castellano, a veces con errores). Este módulo lo casa con los municipios
de es-atlas 0.6.0 (IGN) de la MISMA provincia que el proyecto y devuelve el centroide del
municipio, o el punto medio de varios. Es una aproximación al centro del municipio, nunca la
parcela.

Orden de casado, de más a menos fiable (columna `calidad`):
  alias_manual          data/geo/alias.csv, decisiones humanas con su motivo
  exacto                el texto es el nombre oficial (o una de sus formas bilingües), también
                        en forma canónica: sin artículo inicial (El Bruc = Bruc), con «del»,
                        «de la», «do», «da»… como «de» y sin espacios (Ponte Caldelas =
                        Pontecaldelas). No es casado difuso: no hay umbral de parecido y la
                        coincidencia tiene que ser única en la provincia
  exacto_partes         el texto es una parte de un nombre compuesto («Ainsa» de
                        «Aínsa-Sobrarbe»), o cada trozo de una lista es un municipio
  exacto_partes+multi   lo anterior con varios municipios distintos
  contiene              el texto contiene un nombre oficial completo (uno solo), o es el
                        comienzo de uno solo («As Pontes» -> «As Pontes de García Rodríguez»);
                        también una lista en la que algún trozo es así («Escacena»)
  difuso                SOLO pares de data/geo/difusos_aprobados.csv (revisados a mano)
  sin_ubicar            nada de lo anterior

El casado difuso no usa umbral en producción: los parecidos («Ainsa» ~ «Aisa») se escriben
en data/geo/revisar.csv y no se aplican hasta que una persona copie la fila a
difusos_aprobados.csv. Nunca se filtra ni se duplica un proyecto: sale una fila por proyecto.
"""
from __future__ import annotations

import csv
import difflib
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEO = ROOT / "data" / "geo"
CENTROIDS = GEO / "municipios_centroides.json"
ALIAS = GEO / "alias.csv"
FUZZY_OK = GEO / "difusos_aprobados.csv"
OUT = GEO / "proyectos_geocodificados.csv"
REVIEW = GEO / "revisar.csv"

# Códigos 53xxx/54xxx: terrenos compartidos entre municipios («Comunidad de…», facerías).
SHARED_PREFIXES = ("53", "54")
# Solo para PROPONER candidatos en revisar.csv. Nunca decide un casado.
FUZZY_SUGGEST = 0.80

CALIDADES = ("exacto", "exacto_partes", "exacto_partes+multi", "contiene", "difuso",
             "alias_manual", "sin_ubicar")
OUT_COLUMNS = ["codigoPA", "proyecto", "cod_prov", "localizacion_registro", "ine_municipios",
               "municipios", "lon", "lat", "calidad"]
ALIAS_COLUMNS = ["provincia", "texto", "ine_id", "motivo"]
FUZZY_COLUMNS = ["provincia", "texto", "ine_id", "revisado_por", "motivo"]
REVIEW_COLUMNS = ["provincia", "codigoPA", "texto", "candidato_ine", "candidato_nombre", "similitud", "motivo"]


class GeocodeError(Exception):
    """Algo no cuadra: el pipeline se detiene en vez de publicar posiciones dudosas."""


def norm(s: str) -> str:
    """Minúsculas, sin tildes ni signos: «Móra d'Ebre» -> «mora d ebre»."""
    s = unicodedata.normalize("NFKD", str(s).lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.replace("l·l", "ll").replace("l.l", "ll")
    s = re.sub(r"[’'`´]", " ", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


_ARTICLES = r"(el|la|los|las|lo|o|a|os|as|l|els|les|es|sa|ses|s)"
_PREPS = re.compile(r" (del|de la|de las|de los|do|da|dos|das|d|de l|des) ")


def canon(t: str) -> str:
    """Forma canónica de un nombre ya normalizado (ver «exacto» arriba)."""
    t = re.sub(rf"^{_ARTICLES} ", "", t)
    t = _PREPS.sub(" de ", f" {t} ").strip()
    return t.replace(" ", "")


# Trozos de una lista de municipios: «Moguer, Almonte y Lucena del Puerto».
_SPLIT = re.compile(r"\s*[,;]\s*|\s+y\s+|\s*/\s*", re.IGNORECASE)
# Conjunciones de otras lenguas: solo se usan si todos los trozos resultan ser municipios.
_SPLIT_CO = re.compile(r"\s+[ei]\s+", re.IGNORECASE)


def pieces(text: str) -> list[str]:
    return [p for p in (norm(x) for x in _SPLIT.split(text)) if p]


# --------------------------------------------------------------------------- índice

class Index:
    """Nombres de municipio por provincia: formas completas y partes de nombres compuestos."""

    def __init__(self, centroids: list[dict]):
        self.muni = {m["id"]: m for m in centroids if not m["id"].startswith(SHARED_PREFIXES)}
        self.full: dict[str, dict[str, set]] = {}   # prov -> forma -> ids
        self.part: dict[str, dict[str, set]] = {}
        self.canon: dict[str, dict[str, set]] = {}  # prov -> forma canónica -> ids
        self.names: dict[str, list[tuple[str, str]]] = {}  # prov -> [(forma completa, id)]
        for mid, m in self.muni.items():
            prov = mid[:2]
            full = self.full.setdefault(prov, {}); part = self.part.setdefault(prov, {})
            forms = {norm(m["name"])} | {norm(x) for x in m["name"].split("/")}
            cano = self.canon.setdefault(prov, {})
            for f in forms:
                full.setdefault(f, set()).add(mid)
                cano.setdefault(canon(f), set()).add(mid)
                self.names.setdefault(prov, []).append((f, mid))
            for x in re.split(r"[-/]", m["name"]):
                f = norm(x)
                if len(f) >= 3 and f not in forms:
                    part.setdefault(f, set()).add(mid)

    def exact(self, prov: str, t: str) -> tuple[list[str], str] | None:
        ids = self.full.get(prov, {}).get(t)
        if ids and len(ids) == 1:
            return sorted(ids), "exacto"
        ids = self.part.get(prov, {}).get(t)
        if ids and len(ids) == 1:
            return sorted(ids), "exacto_partes"
        ids = self.canon.get(prov, {}).get(canon(t))
        if ids and len(ids) == 1:
            return sorted(ids), "exacto"
        return None

    def contains(self, prov: str, t: str) -> list[str] | None:
        """Un nombre completo dentro del texto, o el texto como comienzo de un único nombre.

        Un nombre que solo aparece dentro de otro casado más largo no cuenta («Paterna» dentro
        de «Paterna del Campo»). Si quedan varios municipios distintos, el texto es ambiguo y
        no se elige ninguno: antes se tomaba el más largo y «Berrocal, Escacena y Paterna del
        Campo» quedaba solo en Paterna del Campo.
        """
        spans = [(m.start(1), m.end(1), mid) for f, mid in self.names.get(prov, []) if len(f) >= 4
                 for m in re.finditer(rf"(?:^| )({re.escape(f)})(?= |$)", t)]
        inside = {mid for s, e, mid in spans
                  if not any(s2 <= s and e <= e2 and e2 - s2 > e - s for s2, e2, _ in spans)}
        if len(inside) == 1:
            return sorted(inside)
        if inside:
            return None
        return self.prefix(prov, t)

    def prefix(self, prov: str, t: str) -> list[str] | None:
        """El texto es el comienzo de un único nombre: «As Pontes», «Escacena»."""
        if len(t) >= 4:
            starts = {mid for f, mid in self.names.get(prov, []) if f.startswith(t + " ")}
            if len(starts) == 1:
                return sorted(starts)
        return None

    def similar(self, prov: str, t: str) -> list[tuple[str, str, float]]:
        forms = {**{f: ids for f, ids in self.full.get(prov, {}).items()},
                 **{f: ids for f, ids in self.part.get(prov, {}).items()}}
        out = []
        for f in difflib.get_close_matches(t, list(forms), n=3, cutoff=FUZZY_SUGGEST):
            for mid in sorted(forms[f]):
                out.append((mid, self.muni[mid]["name"], round(difflib.SequenceMatcher(None, t, f).ratio(), 3)))
        return out


# --------------------------------------------------------------------------- tablas humanas

def _read_table(path: Path, columns: list[str]) -> list[dict]:
    if not path.exists():
        with path.open("w", newline="", encoding="utf-8") as fh:
            csv.writer(fh).writerow(columns)
        return []
    with path.open(newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    missing = set(columns[:3]) - set(rows[0].keys() if rows else columns)
    if missing:
        raise GeocodeError(f"{path.name}: faltan columnas {sorted(missing)}")
    return rows


def load_pairs(path: Path, columns: list[str], index: Index) -> dict[tuple[str, str], list[str]]:
    """(provincia, texto normalizado) -> códigos INE. Valida cada fila contra el atlas."""
    pairs: dict[tuple[str, str], list[str]] = {}
    for n, r in enumerate(_read_table(path, columns), start=2):
        prov, text, mid = r["provincia"].strip().zfill(2), norm(r["texto"]), r["ine_id"].strip().zfill(5)
        if mid not in index.muni:
            raise GeocodeError(f"{path.name}, línea {n}: el código INE {mid} no existe en es-atlas")
        if mid[:2] != prov:
            raise GeocodeError(f"{path.name}, línea {n}: {mid} no es de la provincia {prov}")
        pairs.setdefault((prov, text), [])
        if mid not in pairs[(prov, text)]:
            pairs[(prov, text)].append(mid)
    return pairs


# --------------------------------------------------------------------------- casado

def match(text: str, prov: str, index: Index, alias: dict, fuzzy_ok: dict) -> tuple[list[str], str]:
    """Códigos INE y calidad para un texto de «Localización» en una provincia."""
    t = norm(text)
    if (prov, t) in alias:
        return alias[(prov, t)], "alias_manual"
    hit = index.exact(prov, t)
    if hit:
        return hit

    parts = pieces(text)
    if len(parts) > 1 or (parts and parts[0] != t):
        ids, kinds = [], set()
        for p in parts:
            if (prov, p) in alias:
                got, kind = alias[(prov, p)], "alias_manual"
            else:
                h = index.exact(prov, p)
                if not h:
                    # «Castellet i la Gornal» es un nombre; «Ribas e Sil» podría ser una lista
                    sub = [s for s in (norm(x) for x in _SPLIT_CO.split(p)) if s]
                    hs = [index.exact(prov, s) for s in sub] if len(sub) > 1 else [None]
                    if all(hs):
                        got, kind = [i for h2 in hs for i in h2[0]], "exacto_partes"
                    elif index.prefix(prov, p):
                        # un trozo que es el comienzo de un único nombre: «Escacena» del Campo
                        got, kind = index.prefix(prov, p), "contiene"
                    else:
                        break
                else:
                    got, kind = h
            ids += [i for i in got if i not in ids]; kinds.add(kind)
        else:
            # La calidad es la del trozo menos seguro.
            if "alias_manual" in kinds:
                return ids, "alias_manual"
            if "contiene" in kinds:
                return ids, "contiene"
            return ids, "exacto_partes+multi" if len(ids) > 1 else "exacto_partes"

    got = index.contains(prov, t)
    if got:
        return got, "contiene"
    if (prov, t) in fuzzy_ok:
        return fuzzy_ok[(prov, t)], "difuso"
    return [], "sin_ubicar"


def geocode(projects: list[dict], centroids: list[dict], alias_path: Path = ALIAS,
            fuzzy_path: Path = FUZZY_OK) -> tuple[list[dict], list[dict]]:
    """projects: [{codigoPA, proyecto, cod_prov, localizacion}]. Devuelve (filas, revisar)."""
    index = Index(centroids)
    alias = load_pairs(alias_path, ALIAS_COLUMNS, index)
    fuzzy_ok = load_pairs(fuzzy_path, FUZZY_COLUMNS, index)
    rows, review = [], []
    for p in projects:
        prov = str(p["cod_prov"]).zfill(2)
        ids, calidad = match(p["localizacion"], prov, index, alias, fuzzy_ok)
        if ids:
            lon = sum(index.muni[i]["lon"] for i in ids) / len(ids)  # punto medio si son varios
            lat = sum(index.muni[i]["lat"] for i in ids) / len(ids)
        else:
            lon = lat = ""
            # La fila lleva siempre el texto COMPLETO, para que aprobarla sea copiarla tal cual
            # a difusos_aprobados.csv (aunque el parecido salga de un trozo: «Pardesoa, Forcadei»).
            whole, seen = norm(p["localizacion"]), set()
            for t in [whole] + pieces(p["localizacion"]):
                for mid, name, score in index.similar(prov, t):
                    if mid in seen:
                        continue
                    seen.add(mid)
                    review.append({"provincia": prov, "codigoPA": p["codigoPA"], "texto": p["localizacion"], "candidato_ine": mid,
                                   "candidato_nombre": name, "similitud": score,
                                   "motivo": ("parecido de nombre" + (f" (por el trozo «{t}»)" if t != whole else "") +
                                              "; NO aplicado hasta que una persona lo apruebe")})
            if not seen:
                review.append({"provincia": prov, "codigoPA": p["codigoPA"], "texto": p["localizacion"],
                               "candidato_ine": "", "candidato_nombre": "", "similitud": "",
                               "motivo": "sin candidatos en la provincia (¿pedanía o paraje?); solo con un alias manual"})
        rows.append({"codigoPA": p["codigoPA"], "proyecto": p["proyecto"], "cod_prov": prov,
                     "localizacion_registro": p["localizacion"], "ine_municipios": ";".join(ids),
                     "municipios": ";".join(index.muni[i]["name"] for i in ids),
                     "lon": round(lon, 5) if ids else "", "lat": round(lat, 5) if ids else "", "calidad": calidad})
    check(projects, rows)
    return rows, review


def check(projects: list[dict], rows: list[dict]) -> None:
    """Reglas que, si fallan, detienen el pipeline."""
    if len(rows) != len(projects) or len({r["codigoPA"] for r in rows}) != len(projects):
        raise GeocodeError("La geocodificación tiene que dar exactamente una fila por proyecto")
    bad = [r for r in rows if r["ine_municipios"] and any(i[:2] != r["cod_prov"] for i in r["ine_municipios"].split(";"))]
    if bad:
        raise GeocodeError("Municipios fuera de la provincia del registro: " +
                           "; ".join(f"{r['codigoPA']} ({r['cod_prov']}) -> {r['ine_municipios']}" for r in bad[:5]))
    unknown = {r["calidad"] for r in rows} - set(CALIDADES)
    if unknown:
        raise GeocodeError(f"Calidad desconocida: {sorted(unknown)}")


def write(rows: list[dict], review: list[dict], out: Path = OUT, review_path: Path = REVIEW) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, OUT_COLUMNS); w.writeheader(); w.writerows(rows)
    with review_path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, REVIEW_COLUMNS); w.writeheader(); w.writerows(review)


def load_centroids(path: Path = CENTROIDS) -> list[dict]:
    if not path.exists():
        raise GeocodeError(f"Falta {path}: ejecuta `npm install` (instala es-atlas) y vuelve a lanzar prep.py")
    return json.loads(path.read_text(encoding="utf-8"))
