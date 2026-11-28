"""Recorta la fuente original (data/raw/fonts) a lo que usa la página y la deja en web/fonts.

Uso: python scripts/fonts.py
Solo hace falta al cambiar de fuentes o de pesos; requiere fonttools y brotli
(pip install fonttools brotli). prep.py no lo necesita: usa los .woff2 ya recortados.

Las fuentes van incrustadas en la página, así que cada KB cuenta en la carga. El
original de Archivo trae todos sus ejes (grosor 100-900, anchura 62-125); aquí se limitan
a los rangos que usa styles.css y a los caracteres del español: 88 KB -> 38 KB.
El texto y las cifras van en la fuente del sistema: maquetar el texto corrido con una
fuente web era lo que más encarecía la carga.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "raw" / "fonts"
OUT = ROOT / "web" / "fonts"

# Ejes que usa styles.css (deben coincidir con los @font-face de web/fonts.css).
FONTS = {
    "archivo": {"wght": (600, 800), "wdth": (100, 125)},
}

# Latín básico y Latin-1 (todo el español, catalán, gallego y euskera), más la
# tipografía que aparece en la página: comillas, rayas, flechas, ≥, ×, CO₂…
UNICODES = [
    *range(0x20, 0x7F), *range(0xA0, 0x100), 0x152, 0x153,
    *range(0x2010, 0x2028), *range(0x2030, 0x203B), 0x20AC, 0x2122,
    *range(0x2190, 0x219A), 0x2212, 0x2264, 0x2265, 0x25B2, 0x25BC, *range(0x2080, 0x208A),
]


def build(name: str, axes: dict) -> tuple[int, int]:
    src = SRC / f"{name}-latin.woff2"
    out = OUT / f"{name}.woff2"
    font = TTFont(src)
    opts = subset.Options()
    opts.layout_features = ["*"]       # kern, tnum, ligaduras…
    opts.name_IDs = ["*"]              # conserva copyright y licencia (OFL)
    opts.name_languages = ["*"]
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=UNICODES)
    # Primero los caracteres y después los ejes: al revés, fontTools puede fallar con una
    # tabla gvar ya instanciada (KeyError en glifos sin variaciones).
    sub.subset(font)
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font.save(out)
    return src.stat().st_size, out.stat().st_size


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, axes in FONTS.items():
        before, after = build(name, axes)
        print(f"{name:15s} {before / 1024:6.1f} KB -> {after / 1024:6.1f} KB")
    for name in FONTS:  # la licencia viaja con la fuente
        shutil.copyfile(SRC / f"{name}-OFL.txt", OUT / f"{name}-OFL.txt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
