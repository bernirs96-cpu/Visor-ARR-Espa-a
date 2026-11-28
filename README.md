# Visor de proyectos de absorción de CO₂ en España

Página estática con los proyectos de absorción inscritos en el **Registro de huella de carbono, compensación y proyectos de absorción de CO₂ del MITECO**, agregados por provincia. Se organiza en cuatro páginas (ver «Páginas»): un **Resumen** con las cifras, el mapa (por provincia o **por municipio, aproximado**), el gráfico por año y la concentración; las tablas de **Proyectos** y de **Promotores**; y el **Método**, con las definiciones y los límites del dato.

Se inspira en el *Live project map* del Woodland Carbon Code, pero el registro da el municipio como texto («Localización»), no da coordenadas ni polígonos. Por eso el mapa principal es provincial y la vista municipal sitúa cada proyecto en el centro de su municipio, nunca en la parcela.

Listado de proyectos a **30/09/2026**; listado de movimientos (compradores, solo en `data/`) a 05/11/2026. Cada bloque del visor dice la fecha de sus datos («Datos de proyectos a …»): no hay un «corte» único en la cabecera. Incluye 1.377 proyectos de 460 promotores; los 71 dados de baja quedan fuera.

## Estructura

```
data/raw/            Excel del MITECO y GeoJSON de provincias (fuentes, sin tocar)
data/grupos.csv      Grupos empresariales aprobados por una persona (única fuente de agrupación; opcional)
candidatas_grupos.md Candidatas a grupo por denominación, solo para revisión (no se publica)
data/tipos_promotor.csv  Reglas del «Tipo de promotor» sobre el nombre (tipo, patron, descripcion)
informe_tipos_promotor.md  Generado: recuento por tipo y casos dudosos, para revisar las reglas (no se publica)
scripts/prep.py      Excel + GeoJSON → dist/ (valida los totales, geocodifica, simplifica y embebe)
scripts/geocode.py   «Localización» → municipio(s) INE de la misma provincia (lo llama prep.py)
scripts/centroides.js  Centro de cada municipio desde es-atlas 0.6.0 (lo llama prep.py; requiere npm install)
data/geo/alias.csv           Alias revisados a mano (provincia, texto, ine_id, motivo)
data/geo/difusos_aprobados.csv  Parecidos de nombre aprobados a mano; vacío hasta que se apruebe alguno
data/geo/revisar.csv         Generado: candidatos por revisar, NO aplicados
data/geo/proyectos_geocodificados.csv  Generado: una fila por proyecto con su municipio y su calidad
data/geo/municipios_centroides.json    Generado: los 8.213 centros de es-atlas
web/                 Fuentes de la página: index.html (plantilla), styles.css, app.js, fonts.css
web/titulares.js     Titulares de los gráficos, composición de la absorción, concentración (Pareto) y textos de los avisos: funciones puras, sin DOM (prep.py lo pone antes de app.js)
web/fonts/           Archivo recortada (woff2, licencia OFL), incrustada al generar
dist/index.html      Página final autocontenida (CSS, JS, datos y mapa embebidos)
dist/data.json       Los mismos datos en JSON compacto, por si se quieren reutilizar
dist/grupos.js       Generado desde data/grupos.csv; solo existe si el CSV tiene filas
tests/test_totales.py  pytest: totales contra la cabecera del Excel, cedibles con saldo, mapeos, privacidad
tests/test_robustez.py pytest: Excel con columnas movidas o cabecera cambiada, números y fechas en texto, python -O, privacidad
tests/test_geocode.py  pytest: casos conocidos (Ainsa, As Pontes, Forcarey…), prefijo INE = provincia, difusos sin aprobar, totales intactos
tests/test_ficha.py    pytest: bolsa de garantía (205.714 t), serie inicial, composición de créditos que nunca supera la prevista
tests/test_promotores.py  pytest: 460 claves de promotor (falla si cambia), normalización sin quitar sufijos, las 5 «Cartera …» separadas
tests/test_tipos.py   pytest: recuento por tipo (203/32/141/17/0/67), casos concretos, «otros» sin adivinar, errores claros del CSV, totales intactos
tests/test_grupos.py  pytest: claves de grupos.csv existentes, sin sociedades en dos grupos, cifras de Grupo Sylvestris, sin archivo no hay agrupación, concentración 33,2 % y 48,9 %
tests/check_page.mjs   Chrome headless: consola, desbordes, apilado en móvil y contraste WCAG en 320/400/768/820/1360 px, claro/oscuro, las dos vistas del mapa, zoom y arrastre
tests/check_ficha.mjs  Chrome headless: ficha de proyecto, URL de ida y vuelta, Mi lista, lista compartida, CSV, teclado y capturas (npm run check:ficha)
tests/check_promotores.mjs  Chrome headless: página de promotores, gráfico por año, estado de los filtros, URL, teclado y capturas (npm run check:promotores)
tests/check_paginas.mjs  Chrome headless: las cuatro páginas, enlaces con filtros, Atrás/Adelante, enlaces a notas de método, enlaces antiguos y que no se repitan ideas entre paneles (npm run check:paginas)
tests/check_tanda12.mjs  Chrome headless: t/ha y atípicos, filtro «Tipo de promotor», siglas CMVMC, tooltip de cedibles, aviso del enlace y filtros plegados en móvil, claro/oscuro (npm run check:tanda12)
tests/test_revision.py  pytest: revisión backend. Guardas de lo publicado (solo los ficheros previstos en dist/; sin NIF/NIE/CIF, correos ni teléfonos de contacto; personas físicas solo como promotor), codigoPA vacío o repetido, falta de compradores.json (y --sin-movimientos) y CSV revisados a mano con una coma sin comillas; H3 sigue en xfail estricto
tests/test_csv.mjs    node:test: escape de csvCell e inyección de fórmulas (= + - @, tabulador, CR y ＝＋－＠; los negativos siguen siendo número) (npm run test:csv)
tests/check_revision.mjs  Chrome headless: enlaces con __proto__/constructor/toString/valueOf en cada parámetro y en #p=, Mi lista guardada con esos códigos, Atrás a pag=__proto__, «constructor» y «__proto__» tecleados en «Municipio», la página sin JS (<noscript>), el aviso si el arranque falla y los totales sin filtros; con VISOR_URL=https://… prueba un despliegue (npm run check:revision)
tests/check_cabeceras.mjs  Chrome headless sobre un despliegue (VISOR_URL=https://…): cabeceras de seguridad de vercel.json y cero avisos de la CSP en las 4 páginas × móvil/escritorio × claro/oscuro (npm run check:cabeceras)
tests/test_titulares.mjs  node:test: casos límite de los titulares (serie vacía, un año, empate, 0 proyectos, muestra pequeña, año parcial, anomalía) (npm run test:titulares)
tests/check_concentracion.mjs  Chrome headless: concentración (titular = datos, tramos, ceros, ratón/teclado/toque → ficha, URL), avisos (cifras = notas, KPIs y filtros; descartar y recordar), contraste, rendimiento y capturas (npm run check:concentracion)
tests/check_titulares.mjs  Chrome headless: titulares = datos visibles con y sin filtros, año parcial, barra de estado contra la cabecera, tooltip, rayado en claro/oscuro y capturas (npm run check:titulares)
tests/bench.mjs        Rendimiento: CPU de la carga y de cada interacción, con comparación A/B (npm run bench)
tests/inp.mjs          Rendimiento: INP aproximado con clics reales y CPU ×4 (npm run inp)
```

## Requisitos

- Python 3.11 o superior, con `pandas`, `python-calamine`, `openpyxl` y `pytest` (`requirements.txt`). `python-calamine` lee el Excel unas 3 veces más rápido; si no está instalado, se usa `openpyxl`.
- Node 18 o superior, con `npm install`: instala es-atlas 0.6.0, topojson-client y d3-geo, con los que `prep.py` calcula el centro de cada municipio, y `playwright-core` para la comprobación en navegador y las medidas de rendimiento (usa el Chrome instalado y no descarga navegadores; para Edge, `BROWSER_CHANNEL=msedge`). Sin Node, `prep.py` usa el `data/geo/municipios_centroides.json` que ya haya.

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
npm install
```

En macOS o Linux, el intérprete está en `.venv/bin/python`.

## Regenerar con un Excel nuevo

1. Descarga el Excel del registro y cópialo a `data/raw/`.
2. Genera la página:
   ```bash
   .venv/Scripts/python scripts/prep.py data/raw/nuevo.xlsx
   ```
   Las columnas se buscan por el nombre de su cabecera, no por su posición, así que da igual que el MITECO inserte o reordene columnas. El script **se para sin generar nada** (código de salida 1, también con `python -O`) en estos casos:
   - Los totales calculados no cuadran con la cabecera del propio Excel: proyectos, promotores, ha, previstas, retiradas, disponibles y bolsa. La comparación es exacta a la precisión con que la cabecera da cada total: entera para las hectáreas (28.069), con dos decimales para la prevista (11.315.923,21). El redondeo es mitad hacia arriba, como en Excel.
   - La cabecera de totales cambia de formato: una etiqueta renombrada, un total vacío o escrito como texto, o una fecha de corte ilegible.
   - Falta una columna esperada o aparece repetida.
   - Una celda numérica o una fecha escrita como texto no se puede leer, o es ambigua (por ejemplo, «1.234» como texto). El error indica la fila del Excel. Las fechas en texto se leen siempre con el día primero.
   - Aparece una provincia o una CCAA que no sabe mapear. Añádela a `PROV_ALIAS` o a `CCAA_SHORT` en `scripts/prep.py`.
   - Aparece un valor de «Cesión a terceros» distinto de SÍ, NO o vacío.
   - Un `codigoPA` está vacío o se repite. El error dice cuál (desde la revisión del 28/11/2026; antes lo paraba la geocodificación sin decir cuál).
   - Falta `data/compradores.json`, que da la fecha del listado de movimientos. Lo genera `scripts/compradores.py` desde el listado de movimientos. Para publicar a propósito sin esa fecha: `prep.py --sin-movimientos`.
   - Un CSV revisado a mano (`grupos.csv`, `tipos_promotor.csv` o los de compradores) tiene en una línea más campos que columnas, casi siempre por una coma sin comillas en un texto libre. El error da el fichero y la línea: pon ese texto entre comillas dobles.
   - Aparece un correo, o un teléfono de «Datos de contacto», en cualquier dato que se va a publicar.
   - La geocodificación sitúa un proyecto en un municipio de otra provincia (el prefijo del código INE no es el de la provincia del registro), no da exactamente una fila por proyecto, o `alias.csv` o `difusos_aprobados.csv` traen un código INE que no existe o que no es de esa provincia.
3. Revisa `data/geo/revisar.csv` (ver «Vista por municipio» más abajo): son los proyectos que han quedado sin ubicar a municipio, con los municipios de nombre parecido de su provincia. No se aplica ninguno hasta que lo apruebes.
4. Pasa los tests contra ese Excel:
   ```bash
   .venv/Scripts/python -m pytest --xlsx data/raw/nuevo.xlsx
   ```
   Las cifras fijas de referencia (`REFERENCIA` en `tests/test_totales.py`) solo se comprueban en el corte al que corresponden. En un corte nuevo esos tests aparecen como *skipped*. Si quieres fijarlas, añade una entrada con la fecha del corte. La comparación con la cabecera del Excel se hace siempre.
5. Comprueba la página en el navegador:
   ```bash
   npm run check
   ```
   Las capturas quedan en `tests/screenshots/`.

La fecha de corte, el número de bajas y todas las cifras de la página salen del Excel. Con un listado de movimientos nuevo, ejecuta antes `scripts/compradores.py`, que regenera `data/compradores.json`; `prep.py` toma de ahí la fecha de movimientos.

## Repositorio y CI

La carpeta es un repositorio git local (rama `main`), creado el 28/11/2026 en la tanda B de la revisión backend. **Todavía no tiene remoto.**

**Qué se versiona.** El código, los datos de entrada públicos (el Excel de proyectos, las provincias y las fuentes) y los ficheros revisados a mano de `data/`. También lo generado: `dist/`, `data/geo/`, `data/compradores.json`, `data/conciliacion.json` y los informes. Así se ve en cada commit qué cambia en lo publicado, y la CI puede comprobar que se regenera igual.

**Qué no se versiona** (`.gitignore`):
- `privado/`, con los nombres de personas físicas;
- el listado de movimientos del MITECO (`data/raw/listadomovimientos_*.xlsx`), que trae el NIF de cada titular;
- `dist/.vercel/`, `.env*`, las capturas, `.venv` y `node_modules`.

Sin el listado de movimientos, pytest salta `tests/test_compradores.py` y `prep.py` usa `data/compradores.json`, que sí está versionado.

**Finales de línea.** `.gitattributes` (`* text=auto`) los guarda como LF en el repositorio. En Windows `prep.py` escribe CRLF, y git no lo cuenta como cambio.

**CI** (`.github/workflows/ci.yml`, GitHub Actions en Ubuntu). Se ejecuta en cada push y en cada pull request, y no despliega nada:
1. Falla si hay algún fichero privado versionado.
2. Instala `requirements.txt` y `npm ci`, ejecuta `prep.py` y exige que `git diff --exit-code` no dé diferencias y que no aparezcan ficheros nuevos sin versionar (`git ls-files --others --exclude-standard`). Es decir, que la regeneración dé exactamente lo versionado. Se compara por contenido y no con `git status`, porque en Windows un fichero con otros finales de línea sale como modificado aunque sea idéntico.
3. Ejecuta pytest, `test:titulares` y `test:csv`.
4. Ejecuta `check:tanda12` y `check:revision` en Chrome.

Hasta que haya un remoto en GitHub, la CI no se ejecuta sola. Lo mismo a mano, en un clon limpio: `git clone`, crear el venv, `pip install -r requirements.txt`, `npm ci`, `prep.py`, `git diff --exit-code` y `git ls-files --others --exclude-standard` (ninguno debe dar salida), y después las pruebas. Probado así el 28/11/2026 en Windows: lo regenerado es idéntico. pytest da 124 passed, 5 skipped (lo que necesita el listado de movimientos o `privado/`) y 5 xfailed. `test:titulares`, `test:csv`, `check:tanda12` y `check:revision` pasan.

## Publicar

`dist/index.html` es un único archivo sin dependencias externas: no usa tiles, CDNs ni backend. Puedes subirlo tal cual a GitHub Pages, Netlify, S3 o cualquier hosting estático. También funciona abierto con doble clic.

**Vercel** (proyecto `visor-absorcion-co2`, publicado en https://visor-absorcion-co2.vercel.app). La carpeta `dist` ya está enlazada al proyecto (`dist/.vercel/`). Para publicar un corte nuevo, regenera la página y despliega:

```bash
npx --yes vercel@63.1.2 login
npx --yes vercel@63.1.2 deploy --prod --cwd dist
```

El primer comando solo hace falta si no hay sesión abierta. Se fija la versión de la CLI a propósito.

**Despliegue con preview (como se hizo el 28/11/2026).** Primero `deploy` sin `--prod`, que da una URL de preview; se comprueba y, si todo está bien, `vercel promote <url-del-preview> --cwd dist`. Los preview piden iniciar sesión en Vercel (protección del proyecto, que no se toca), así que se revisan en un navegador con sesión. Vercel les añade la barra `vercel.live`: su `<script>` al final del HTML y sus avisos de la CSP solo existen en el preview. Después, en el dominio: `VISOR_URL=https://visor-absorcion-co2.vercel.app npm run check:revision` y `npm run check:cabeceras`.

Para volver al despliegue anterior: `npx --yes vercel@63.1.2 rollback <url-del-despliegue-anterior> --cwd dist` (las URL salen en `vercel ls visor-absorcion-co2 --prod`).

**No borres `dist/` entero:** se pierde el enlace `dist/.vercel/`. Si pasa, `vercel link --yes --project visor-absorcion-co2 --scope br-amirez-sanche-s-projects --cwd dist` lo rehace sin tocar el proyecto, pero crea `dist/.env.local` con un token, y Vercel sube los ficheros ocultos salvo `.vercel/` y `.gitignore`. Hay que borrarlo antes de desplegar; `tests/test_revision.py` falla mientras siga ahí.

**Cabeceras (H4).** `prep.py` escribe `dist/vercel.json` (Vercel lo lee y no lo sirve): `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY` y `frame-ancestors 'none'`, que se aplican. La CSP completa va en `Content-Security-Policy-Report-Only`: autoriza el único `<script>` en línea por su hash, que `prep.py` recalcula en cada build. Pasarla a bloqueante es cambiar el nombre de la cabecera en `vercel_config()`.

**Artifact.** `prep.py --artifact` genera la versión para el visor de artifacts: con la `<meta name="claude:viewport-fit-sides">` y sin `vercel.json`. Sin la bandera (Vercel), esa meta no sale.

## Páginas

Es un solo archivo HTML; cada página es un conjunto de secciones que se muestran u ocultan (`data-pag` en `web/index.html`, `applyPage()` en `web/app.js`).

| Página | Qué tiene | URL |
|---|---|---|
| Resumen | filtros, barra de estado de la absorción con el aviso ex ante, KPIs (proyectos, superficie, cedibles con saldo), mapa y ranking, inscripciones por año, concentración | sin `pag` |
| Proyectos | filtros, aviso de cesión sin dato y tabla (o tarjetas) de proyectos | `pag=proyectos` |
| Promotores | filtros y tabla de promotores, con el interruptor de grupos | `pag=promotores` |
| Método | notas de método: fuente, definiciones, avisos, privacidad | `pag=metodo` |

- **Los filtros son los mismos en todas las páginas** y viajan en la URL. Las pestañas son enlaces de verdad que llevan los filtros puestos, así que se pueden abrir en otra pestaña.
- **Historial**: cambiar de página añade una entrada (Atrás vuelve a la anterior); los filtros y el orden la reemplazan, como antes.
- **Enlaces a las notas** (`#n-prevista`, `#n-sin-dato`…): llevan a Método con el foco en la nota. Pulsar un promotor lleva a Proyectos con su filtro. La ficha (`#p=`) se abre en cualquier página.
- **Enlaces antiguos**: `tabla=promotores` abre la página de promotores. Un `pag` desconocido se avisa y se muestra el Resumen.

**Cada idea, una vez** (revisión del 27/11/2026). Las toneladas previstas, retiradas, disponibles y en bolsa solo están en la barra de estado, no en los KPIs. La entradilla dice qué es el visor y no repite cifras. Se quitaron la nota de resolución de la cabecera (está en la nota «Ubicación») y la etiqueta «Filtrado» (repetía los chips de los filtros). El «ex ante» está en un solo aviso, junto a la barra. El par de años 2021–2022 sale en el aviso de cesión y no bajo el gráfico por año. En Método se fundieron las notas que se solapaban: Resolución y Vista por municipio en «Ubicación»; Cedibles, Por confirmar y Sin dato en dos notas; Fichas y Ficha de proyecto; Promotores y Grupos; Bajas dentro de «Fuente y corte».

## Vista por municipio (aproximada)

El registro no da coordenadas. `prep.py` casa el texto de «Localización» con los nombres oficiales de los municipios **de la misma provincia** (límites del IGN, vía es-atlas 0.6.0) y pone cada proyecto en el centro de su municipio. Es una aproximación al municipio, nunca a la parcela: los KML de los proyectos no son públicos. La página lo dice siempre bajo el mapa, con el porcentaje de proyectos sin ubicar calculado.

Todo sale de `python scripts/prep.py`, sin pasos a mano: `scripts/centroides.js` calcula el centro de cada municipio (centroide esférico de d3-geo; plano para las tres piezas del atlas con el anillo invertido) y `scripts/geocode.py` hace el casado. Los terrenos compartidos (códigos 53xxx y 54xxx) no se usan.

**Calidad del casado** (columna `calidad` de `proyectos_geocodificados.csv`):

| calidad | qué significa |
|---|---|
| `exacto` | el texto es el nombre oficial o una de sus formas bilingües, también en forma canónica: sin artículo inicial (Bruc = El Bruc), con «del», «do», «da»… como «de» y sin espacios (Pontecaldelas = Ponte Caldelas). Coincidencia única en la provincia, sin umbral de parecido |
| `exacto_partes` | el texto es una parte de un nombre compuesto (Ainsa → Aínsa-Sobrarbe) |
| `exacto_partes+multi` | cada trozo de una lista es un municipio («Moguer, Almonte y Lucena del Puerto» → 3) |
| `contiene` | el texto contiene un solo nombre oficial completo, o es el comienzo de uno solo (As Pontes → As Pontes de García Rodríguez); también una lista en la que algún trozo es así («Berrocal, Escacena y Paterna del Campo» → 3). Si el texto contiene varios municipios distintos sin ser una lista, no se elige ninguno |
| `alias_manual` | `data/geo/alias.csv`, decisiones humanas con su motivo (Forcarey → Forcarei, Mora de Ebro → Móra d'Ebre) |
| `difuso` | solo los pares de `data/geo/difusos_aprobados.csv`, revisados a mano |
| `sin_ubicar` | nada de lo anterior (Montoro en Teruel: Montoro es de Córdoba) |

**No hay umbral difuso en producción.** «Ainsa» se parece a «Aisa» (otro municipio de Huesca), pero es Aínsa-Sobrarbe. Los parecidos (similitud ≥ 0,80, solo para proponer) van a `data/geo/revisar.csv` y no se aplican. Para aprobar uno, copia su fila a `difusos_aprobados.csv` con estas columnas:

```
provincia,texto,ine_id,revisado_por,motivo
21,Rocina del Condado,21061,tu nombre,errata de Rociana del Condado
```

`texto` es el texto completo de «Localización» tal cual sale en `revisar.csv`. Si no hay candidato (una pedanía o un paraje), añade un alias a `alias.csv` (`provincia,texto,ine_id,motivo`). En los dos casos, `prep.py` comprueba que el código INE exista y sea de esa provincia.

**Los totales no cambian.** Los proyectos sin ubicar cuentan en los KPIs y en la tabla («Sin ubicar» en la columna «Municipio») y aparecen por su nombre en la página Método. Un proyecto de varios municipios es un solo círculo en su punto medio, con borde discontinuo; sus toneladas no se reparten.

**En la página**: el conmutador «Provincias | Municipios (aproximado)» está en la cabecera del mapa, y la vista provincial sigue siendo la de inicio. Los círculos tienen el área proporcional a la magnitud elegida (mínimo 2 px), se suman por municipio y aplican todos los filtros salvo el de municipio. Al pulsar uno se filtra por ese municipio, sincronizado con el campo «Municipio» de «Más filtros» y con un chip que se puede quitar. Canarias lleva el mismo desplazamiento que su recuadro. El zoom es propio, sin teselas ni librerías de mapas: rueda, arrastre, pellizco y botones; con el teclado, Tab hasta los círculos, flechas para recorrerlos, Enter para filtrar, + y − para el zoom y Mayús + flechas para moverse.

**Licencia de los límites municipales**: los datos del IGN se usan con licencia CC BY 4.0 (Orden FOM/2807/2015; [condiciones del IGN](https://www.ign.es/resources/licencia/Condiciones_licenciaUso_IGN.pdf), comprobadas el 25/10/2026). Para una obra derivada piden la fórmula «Obra derivada de <producto> <fecha> CC-BY 4.0 ign.es». El pie dice: «Límites municipales (centro de cada municipio): obra derivada de Líneas límite municipales del IGN, CC BY 4.0 ign.es, vía es-atlas 0.6.0 (MIT, 2024)». es-atlas descarga los recintos municipales del Centro de Descargas del CNIG, y la versión 0.6.0 se publicó el 10/02/2024. Ese año es la fecha de la versión de es-atlas, no la edición exacta de los datos del IGN, que el paquete no indica.

## Definiciones

Prevista, retirada, disponible, bolsa de garantía, cedible con saldo, por confirmar y sin dato de cesión se definen en la página **Método** (`renderNotes()` en `web/app.js`, con las cifras calculadas del corte). Es la única copia: no se repiten aquí para que no se desincronicen.

El 27/11/2026 se corrigió «Retirada»: no son solo toneladas usadas para compensar, sino todas las que han salido de la cuenta del proyecto (compensadas, canceladas o traspasadas). Lo muestra la conciliación con el listado de movimientos (`informe_datos_compradores.md`, sección 6).

## Decisiones técnicas

- **Geometría**: provincias de [codeforamerica/click_that_hood](https://github.com/codeforamerica/click_that_hood). Se descartan los anillos de menos de 0,001 grados² (salvo el principal de cada provincia) y se simplifican con Ramer-Douglas-Peucker en Python puro, con una tolerancia de 0,01°. La proyección es equirrectangular con cos(40°). Canarias se desplaza +17,3° de longitud y +7,5° de latitud, a un recuadro discontinuo en la esquina inferior derecha (Mediterráneo, al este de Almería). Bajo la península alargaba el mapa y lo ensanchaba por el oeste; en la esquina, y con el mapa algo más alto, la península sale un 22–23 % más ancha en escritorio y un 17 % en móvil (medido a 1280, 1360 y 400 px). `prep.py` comprueba que el recuadro no pise ninguna provincia. Los paths suman unos 73 KB.
- **CCAA de cada provincia**: se toma de una tabla fija por código INE de provincia. El `cod_ccaa` del GeoJSON no sigue la numeración del INE.
- **Mapa**: tiene 5 tramos por cuantiles de las provincias con valor > 0. Los cortes se redondean a 2 cifras significativas y se fusionan si coinciden. El gris indica 0. El mapa y el ranking aplican todos los filtros salvo el de provincia, mientras que los KPIs y la tabla los aplican todos.
- **Rampa verde**: validada como ordinal (L monótona, saltos ≥ 0,06 y contraste ≥ 2:1 del primer paso). En modo oscuro se invierte: los valores bajos son más oscuros.
  - **El 0 y el primer tramo** deben distinguirse incluso en pantallas con poco contraste. Por eso el 0 es un gris neutro, sin matiz verde, y los dos primeros tramos van más saturados.
    - En claro, el contraste entre el 0 y el tramo 1 es de 1,96:1 (antes 1,69) y la diferencia de color ΔE de 26,6 (antes 20,3).
    - En oscuro, 2,30:1 (antes 2,08) y ΔE de 22,6 (antes 19,1).
    - El 1,96:1 en claro es el máximo que permiten a la vez una rampa válida y un 0 que siga distinguiéndose del fondo como tierra.
  - La muestra del 0 en la leyenda lleva un borde fino (5,5:1 en claro, 6,0:1 en oscuro).
- **Contraste del texto**: `npm run check` comprueba la proporción WCAG de cada tipo de texto y control de su lista (rótulos, chips, tabla, notas…) frente a su fondo real, en claro y en oscuro. En la revisión del 25/10/2026 detectó rótulos de filtros y encabezados de tabla a 4,47:1 sobre el panel gris. El gris de rótulos del tema claro pasó de `#646f67` a `#5f6a62` (4,8:1).
- **Trampas de Chromium**: los paths llevan `outline: none`. El hover, la selección y el foco de teclado se dibujan con un trazo superpuesto encima de todas las provincias, así los vecinos no lo tapan y no aparece el anillo nativo sobre los islotes. Los bordes usan `vector-effect: non-scaling-stroke`.
- **Embebido**: el JSON va dentro de un `<script>` con `<` escapado como `\u003c`.

## Diseño

- **Dirección**: hoja de registro forestal con rótulos de mapa. Los neutros llevan un punto de verde y el acento es un verde pino. Los titulares y rótulos van en Archivo expandida, como los rótulos cartográficos. El texto y las cifras van en la fuente del sistema, con cifras tabulares, y los códigos del registro (`2015-b005`) en la monoespaciada del sistema. Todos los colores son tokens en `styles.css`, con tema claro y oscuro.
- **Resumen**: tres cifras sobre el papel (proyectos, superficie y cedibles con saldo), separadas por filetes; las toneladas están en la barra de estado de encima.
- **Unidades**: los rótulos van en mayúsculas, pero las unidades conservan su caja («t», no «T», que sería el tesla).
- **El verde es de los datos**: rampa del mapa, barras del ranking (cada una con el color de su tramo en el mapa) y el KPI de cedibles. Los controles activos, los chips de filtro y los enlaces usan un neutro oscuro (`--ui`).
- **Móvil (< 700 px)**: a la vista quedan el buscador, el botón «Filtros» (cuenta los activos) y la barra de estado con sus chips. Comunidad, provincia, cesión, «Más filtros» y las acciones se despliegan con el botón, en una columna, así que «Comunidad: todas» ya no se corta. El texto de ayuda del buscador pasa a «Proyecto, promotor o municipio». Fuera del Resumen no se muestra la entradilla de la cabecera. A 375×812, en Promotores, el encabezado del panel queda a 383 px y la primera tarjeta a 760 px.
- **Valores del enlace contra las tablas**: cada parámetro (`prov`, `muni`, `tipo`, `m`, `grupo`, `pag`, `prom`, `ids`, `#p=`) y cada código de Mi lista se busca como clave propia con `own()` (`hasOwnProperty`), no con `TABLA[v]`. Así `__proto__`, `constructor` o `toString` no encuentran lo heredado de `Object.prototype`: se ignoran con el aviso de siempre y la página arranca con los 1.377 proyectos. Antes, `?muni=constructor` o `?pag=toString` dejaban la página sin arrancar y `?tipo=__proto__` mostraba 0 proyectos sin avisar.
- **Avisos del enlace**: «Se han ignorado valores no válidos del enlace» y los demás avisos de lo leído en el enlace desaparecen al cambiar de pestaña, al quitar un filtro con su chip y al limpiar los filtros. La lista compartida se mantiene, porque es un estado y no un aviso.
- **El mapa en la primera pantalla**: cabecera y KPIs compactos y una sola fila de filtros (buscador, comunidad, provincia y cesión); el resto va bajo «Más filtros», que cuenta los filtros ocultos activos. Con las pestañas, los filtros arriba y la barra de estado, a 1280×800 el panel del mapa empieza a unos 695 px (desde la tanda 10, el titular del estado ocupa dos líneas y se añaden el subtítulo con la fecha y la fuente). `npm run check` exige que el panel (título y selectores) asome al menos 100 px en la primera pantalla.
- **Tabla**: la columna «Proyecto» queda fija al desplazar en horizontal, y una sombra marca el borde que oculta columnas («Cesión», «Ficha»).
- **Leyenda en móvil**: una sola barra continua con el límite inferior de cada tramo debajo, en formato compacto («8,3 mil»); el rango completo está en el tooltip de cada tramo.
- **Una sola fuente web, alojada en la página**: Archivo, solo para titulares y rótulos. No se carga desde Google Fonts, que enviaría la IP de cada visitante a un tercero (un tribunal alemán lo consideró contrario al RGPD en 2022). `prep.py` la incrusta como data URI y añade unos 50 KB a la página.
  - **Por qué una sola**: en A/B, maquetar el texto corrido con una fuente web era lo que más encarecía la carga. Con tres fuentes, el DOMContentLoaded pasaba de 291 a 369 ms con CPU ×4. Usar la del sistema para el texto lo deja en 338 ms. Una sola familia para todo no ayudaba (380 ms). Además, la fuente del sistema trae cifras tabulares, y Source Sans 3 tal como la sirve Google no las trae.
  - `scripts/fonts.py` recorta Archivo a los ejes y caracteres que usa la página (88 → 38 KB), a partir del original de `data/raw/fonts/`. Solo hace falta volver a ejecutarlo al cambiar de pesos o anchuras, y necesita `fonttools` y `brotli`.
  - Licencia: SIL Open Font License 1.1, © The Archivo Project Authors (Omnibus-Type); el texto está en `web/fonts/archivo-OFL.txt`. Archivo no tiene nombre reservado, así que la versión recortada puede seguir llamándose así.

## Rendimiento

Medido con `npm run bench` (CPU del hilo principal: JS + estilo + layout) y `npm run inp` (INP aproximado con clics reales), en Chrome headless a 1360 px. La columna ×4 simula un móvil de gama media.

- **Qué es caro**: casi solo maquetar las 100 filas de la tabla (10–15 ms, 4 veces más en un móvil). Re-pintar los KPIs, el ranking o la leyenda cuesta menos de 1 ms.
- **Qué se hace**:
  - Cambiar de magnitud solo re-pinta el mapa, la leyenda y el ranking.
  - Las filas de la tabla se reconcilian por clave: las que siguen en la página no se tocan.
  - Los textos solo se reescriben si cambian.
  - Los campos de texto usan *debounce* de 120 ms.
  - El orden de las columnas de texto se precalcula, y la lista ordenada se reutiliza al paginar.
  - Tras un cambio de filtros o de orden, la tabla se actualiza en la tarea que sigue al pintado, para que el clic responda enseguida. Un temporizador de respaldo (100 ms) la pinta igualmente si no llega ningún fotograma. Hay contextos que se declaran visibles pero no generan fotogramas (un panel o un iframe fuera de pantalla), y sin el respaldo la tabla se quedaba vacía. `npm run check` lo simula anulando `requestAnimationFrame`. Medido con CPU ×4, no empeora el INP.
  - El payload va como `<script type="application/json">` y se lee con `JSON.parse`.
- **Límite conocido**: cuando la página de la tabla cambia de verdad (otra provincia, otro orden, página siguiente), maquetar las filas nuevas cuesta lo mismo que antes. Lo que mejora es que el clic ya no espera a ese trabajo.

| Mediana, ms | antes ×1 | ahora ×1 | antes ×4 | ahora ×4 |
|---|---:|---:|---:|---:|
| Carga hasta DOMContentLoaded | 64,7 | 41,0 | 507 | 335 |
| Cambiar magnitud (CPU por clic) | 27,6 | 3,7 | 215 | 19,5 |
| Teclear «10000» en un filtro (CPU) | 82,5 | 10,7 | 839 | 43 |
| Clic en provincia (CPU) | 24,9 | 26,7 | 188 | 197 |
| Clic en provincia (INP, ×4) | | | 312 | 80 |
| Ordenar por nombre (INP, ×4) | | | 296 | 64 |

**Coste del rediseño visual.** Se midió en A/B contra la versión anterior al rediseño y se abarató en dos pasos:
- **Tabla**: las filas sobrantes se quitan de una vez (antes, nodo a nodo), el HTML de cada fila se memoriza y las filas que salen se guardan en una caché de 300.
- **Fuentes**: una sola fuente web, Archivo, para titulares y rótulos.

Cifras en ms (mediana, 1360 px):

| | antes ×1 | rediseño v4 ×1 | ahora ×1 | antes ×4 | rediseño v4 ×4 | ahora ×4 |
|---|---:|---:|---:|---:|---:|---:|
| Carga hasta DOMContentLoaded | 79,5 | 102,3 | 99,6 | 329 | 422 | 380 |
| Clic en provincia (CPU) | 35,2 | 44,3 | 34,5 | 205 | 293 | 256 |
| Ordenar, tabla a la vista (CPU) | 27,5 | 41,8 | 34,6 | 170 | 236 | 213 |
| Página siguiente (CPU) | 23,1 | 37,2 | 30,7 | 156 | 222 | 180 |
| Hover, 52 provincias (CPU) | 12,3 | 27,9 | 29,8 | 73 | 161 | 161 |

**INP** (`npm run inp -- --rounds 6 --n 10`): CPU ×4, 60 interacciones por versión, percentil 75 en ms.

| | antes del rediseño | v4 | ahora |
|---|---:|---:|---:|
| Clic en provincia | 104 | 128 | 120 |
| Clic en el ranking | 120 | 120 | 120 |
| Cambiar magnitud | 72 | 88 | 88 |
| Ordenar por nombre | 80 | 88 | 88 |

Todas quedan muy por debajo de 200 ms. Con solo 6 muestras parecía que la versión actual respondía 16 ms peor que la v4, pero era ruido: Chrome redondea estas medidas a 8 ms.

**Hover**: cuesta unos 3–4 ms por provincia con CPU ×4, casi todo layout de la ficha, y queda muy por debajo de un fotograma. Dos intentos de abaratarlo se descartaron tras medirlos en A/B:
- **Dibujar las provincias y los contornos con `<use>`** para no copiar el trazado: el hover salió un 22–53 % **más caro**. Chrome reconstruye el clon del `<use>` y vuelve a analizar el trazado en cada cambio de `href`.
- **`contain: strict` en la ficha**: ganaba solo un 3–10 % y obligaba a fijar su altura en cada tamaño de pantalla, con riesgo de recortar texto con zoom.

Lo que queda de sobrecoste es propio del diseño: filas con más contenido, una fuente web y una ficha de provincia con seis cifras.

`prep.py` pasó de unos 2,5 s a 1,0 s de principio a fin. Ahora lee el Excel una sola vez con `python-calamine` (0,77 s → 0,11 s). Además, el control de privacidad compara los teléfonos solo contra las rachas de cifras de los textos, en lugar de contra cada texto (0,32 s → 0,09 s).

**Vista municipal**:
- **Arrastre y zoom sin repintar.** Al mover el viewBox en cada fotograma, Chrome volvía a pintar los trazados de las provincias, y el arrastre iba a 20–30 fps a 1360 px (fotogramas de 33–50 ms). Ahora, mientras dura el gesto (arrastre, rueda o pellizco), el SVG se mueve y escala como una capa de la GPU con un `transform`, y el viewBox se fija al soltar. La rueda se fija 160 ms después del último giro. Con un movimiento por fotograma, el fotograma mediano es de 16,7 ms y el p95 de 17 ms a 1360, 768 y 400 px, sin tareas largas. `npm run check` lo comprueba.
- La capa de círculos se crea la primera vez que se abre la vista. La lista de municipios del campo de búsqueda se rellena al enfocarlo.
- Coste en la carga frente a la versión anterior (A/B, 15 ejecuciones alternas): de 116 a 124 ms de CPU hasta el DOMContentLoaded, y de 3,19 a 3,45 MB de heap. Salen del código nuevo y de unos 27 KB más de datos (centros de los municipios y código INE de cada proyecto).

## Ficha de proyecto, enlace compartible y Mi lista

**Ficha.** Se abre al pulsar una fila de la tabla, una tarjeta o un proyecto del círculo elegido en el mapa municipal. A partir de 1.100 px es un panel fijo a la derecha, no modal: la tabla sigue a mano y otra fila cambia la ficha. Por debajo es una hoja inferior modal, al 94 % del alto, que se cierra con Esc, con la ×, tocando fuera o deslizándola hacia abajo. Al abrirla, el foco entra en la ficha (`role="dialog"` con `aria-label`); al cerrarla, vuelve a la fila de origen.

- **Créditos.** La barra reparte la prevista en retiradas, disponibles, bolsa de garantía y resto de la prevista (aún no disponible), que es la diferencia. Los cuatro tramos suman exactamente la prevista. Si retiradas + disponibles + bolsa superaran la prevista, se muestran las cifras sin barra y con el aviso «las cifras del registro no suman la prevista». En este corte no pasa en ningún proyecto (`test_ficha.py`).
- **«Cód. t disponibles al inicio».** Esta columna del Excel no trae toneladas: trae el código de la serie, por ejemplo `2022-b254/00001-41625`. La ficha muestra el código tal cual y su tamaño (41.625 t). Ese tamaño coincide con retiradas + disponibles en 1.376 de los 1.377 proyectos. En el que no coincide (2025-b093: la serie da 60 t y retiradas + disponibles suman 131 t) se avisa en la ficha. En `data.json` el campo es `cod_ini`, sin el codigoPA delante.

**Estado en la URL** (query string, sin recargar: `history.pushState` al cambiar de página, `replaceState` para lo demás). Solo se escribe lo que difiere del valor por defecto:

| Parámetro | Valor | Por defecto |
|---|---|---|
| `q` | texto de búsqueda | vacío |
| `ccaa`, `prov`, `ces` | valores de los filtros (`prov` es el código INE; `ces`: `ofertable`, `confirmar`, `S`, `N`, `-`) | todas |
| `muni` | municipio INE, o `a;b` para un círculo de varios | ninguno |
| `prom` | promotor, por su clave exacta (ver «Página de promotores»); también vale el nombre tal cual del registro | ninguno |
| `y0`, `y1` | años de inscripción | primer y último año |
| `dmin`, `hmin` | disponibles y superficie mínimas (punto decimal) | 0 |
| `m` | magnitud del mapa (`n`, `ha`, `prev`, `ret`, `disp`, `ofert`) | `n` |
| `vista` | `municipios` | provincias |
| `orden`, `dir` | columna y sentido (`asc`/`desc`); `dir` solo si no es el natural de esa columna | disponible, de mayor a menor |
| `pag` | `proyectos`, `promotores`, `metodo` (se acepta el antiguo `tabla=promotores`) | Resumen |
| `porden`, `pdir` | columna de la tabla de promotores (`name`, `n`, `ha`, `prev`, `ret`, `disp`, `ofert`, `nprov`, `years`) y sentido | proyectos, de mayor a menor |
| `graf` | magnitud del gráfico por año (`prev`, `disp`) | proyectos |
| `agrupar` | `1`: vista de promotores con las sociedades de un grupo en una fila (solo con `grupos.js`) | desactivado |
| `grupo` | filtro exacto por grupo, por su identificador (p. ej. `grupo-sylvestris`; solo con `grupos.js`) | ninguno |
| `ids` | códigos de la lista (Mi lista o compartida), separados por comas, 80 como máximo | ninguno |
| `lista=mia` | Mi lista cuando tiene más de 80 proyectos: solo vale en este navegador | — |
| `#p=` | proyecto con la ficha abierta (también se acepta `?p=` al cargar) | ninguno |

Al cargar, cada valor se valida: lo desconocido o fuera de rango se ignora y se avisa en un recuadro bajo los filtros. «Copiar enlace» usa `navigator.clipboard`. Si falla, prueba con `execCommand('copy')`, y si tampoco funciona, deja el enlace seleccionado en un campo. La confirmación va en un `role="status"`. `check_ficha.mjs` comprueba la ida y vuelta: con cinco combinaciones de filtros, órdenes, vista y ficha, la URL leída de nuevo da el mismo conjunto y orden de proyectos, los mismos controles y la misma URL, en otra pestaña y en otro navegador.

**Mi lista.** Hay una estrella en cada fila, cada tarjeta y la ficha. La lista se guarda en `localStorage` (`visor-absorcion-co2:mi-lista`). Si el navegador no deja guardar, funciona solo mientras la página está abierta y lo avisa. «Mi lista (n)» filtra a los favoritos. Para compartirla no hay base de datos: con Mi lista activa, el enlace lleva sus códigos en `ids=`. Quien lo abre ve «Lista compartida (n proyectos)» y un botón «Guardar en mi lista». Los códigos que no existen en el corte se ignoran y se cuentan en el aviso, y una lista de más de 80 no se aplica. Con un filtro de lista activo aparece «Exportar CSV de la lista». El CSV lleva la lista visible, con sus filtros y su orden, en UTF-8 con BOM y separador `;`, con las columnas codigoPA, proyecto, promotor, provincia, municipio (texto de «Localización»), año, ha, prevista, retirada, disponible, cesión y enlace_pdf. No lleva datos de contacto.

**Tarjetas.** Por debajo de 700 px, la tabla se sustituye por tarjetas con los mismos datos, el mismo orden y la misma paginación. Solo se pinta una de las dos.

**Coste.** La página pasa de 651 a 712 KB: 19 KB de datos (`cod_ini`) y el resto de código y estilos. El INP aproximado (`npm run inp`, CPU ×4, 60 interacciones por versión contra la versión publicada) queda dentro del ruido de la medida: la mediana varía entre 0 y 16 ms según la interacción, y los máximos saltan en las dos versiones.

## Promotores e inscripciones por año

**Página de promotores.** Una fila por promotor, con todos los filtros aplicados: proyectos, ha, prevista, t/ha, retirada, disponible, cedible con saldo, número de provincias (con la lista en el `title` y para lectores de pantalla) y primer–último año. Se ordena por cualquier columna, pagina de 100 en 100 y la fila de total suma lo mismo que los KPIs. Por debajo de 700 px son tarjetas. Pulsar un promotor aplica el filtro exacto, pasa a la página Proyectos y muestra el chip «Promotor: X ×». El botón de promotor de la ficha usa el mismo filtro.

- **Clave exacta.** Mayúsculas, sin tildes, sin puntuación (se borra: «S.L.» → «SL») y con los espacios colapsados (`_prom_key` en `prep.py`, `promKey` en `app.js`, `promotor_keys` en `data.json`). No se quitan sufijos legales ni se juntan nombres parecidos: las cinco «Cartera Betula/Castanea/Fagus/Pinus/Quercus» siguen separadas. En este corte, 460 nombres dan 460 claves; `test_promotores.py` falla si eso cambia. Se muestra la grafía más frecuente de cada clave.
- **t/ha.** Prevista ÷ superficie del promotor (o del grupo) con los proyectos filtrados, en la tabla, en el total y en las tarjetas. Se marca con un icono ámbar y la nota «Dato tal como figura en el registro; conviene contrastarlo» cuando supera **2.581 t/ha, el percentil 95 de la t/ha de los 1.377 proyectos**. El umbral es fijo (todos los proyectos, sin filtros), así que un promotor no deja de estar marcado al filtrar. Sin filtros quedan marcados 7: Olaiz Miyar (5.361), Ingeaf 360 (3.467), Kodama Spirits.L. (3.335), Azul Business Travel (3.248), Smartree Desarrollos 1 (3.057), José Gabriel Martínez Paños (2.982) y CMVMC de Cexo (2.979). No se corrige ni se excluye nada. Se eligió el P95 porque con el P99 (3.528 t/ha) no quedaban marcados Smartree ni Kodama. Bajo la tabla, una línea dice cuántos superan el umbral y enlaza a la nota de método.
- **Tipo de promotor.** Filtro en «Más filtros», con el número de promotores de cada tipo: comunidad de montes (203), ayuntamiento (32), empresa (141), fundación o asociación (17), intermediario (0, desactivado) y otros (67). Va a la URL (`tipo=comunidad_montes`), da un chip y cuenta en «Más filtros». Lo clasifica `prep.py` con las reglas de `data/tipos_promotor.csv`: una expresión regular sobre la clave del promotor por fila, y gana la primera que coincide. Lo que no coincide con ninguna va a «otros»: no se adivina. «Intermediario» no se deduce del nombre y solo se asigna con una fila de nombre exacto. Cada vez que se genera, `prep.py` escribe `informe_tipos_promotor.md` con el recuento y los casos dudosos: reglas de caso concreto, empresas públicas, entidades públicas en «otros» y candidatas a intermediario según el listado de movimientos.
- **Siglas.** Buscar «CMVMC» (o «C.M.V.M.C.») encuentra también «Comunidade de Montes Veciñais en Man Común de …» y «Comunidad de Montes Vecinales en Mano Común de …», y al revés. Es solo texto de búsqueda añadido a cada proyecto: las comunidades no se fusionan y cada una sigue siendo su promotor.
- **Cedible con saldo.** El encabezado lleva el tooltip «Habilitado para ceder según el registro. No implica que esté a la venta ni a qué precio.», que aparece con el ratón o con el foco del teclado y es su descripción accesible. En las tarjetas va como `title` del chip.
- **Concentración.** «Los 10 promotores con más proyectos reúnen el X % de los proyectos. Los 10 con más toneladas cedibles reúnen el Y % de ellas. N de M promotores tienen un solo proyecto.» Son dos conjuntos distintos de diez: sin filtros, X = 33,2 % e Y = 48,9 %, y los diez con más proyectos solo reúnen el 39,1 % de lo cedible. Con 10 promotores o menos no se da el porcentaje (sería el 100 %). Con «Agrupar», un grupo cuenta como un promotor.

**Inscripciones por año.** Barras apiladas en SVG propio, 2015–2026, por cesión: cede (liso), no cede (rayado) y sin dato (trama con borde), así que no dependen solo del color. Magnitud: proyectos, prevista o disponible. Aplica todos los filtros salvo los años, así que siempre suma los proyectos filtrados sin contar el filtro de años. Con todo, suma 1.377. Pulsar una barra fija `y0 = y1` en los selectores y en la URL; pulsarla otra vez vuelve a todos los años. Los demás años se atenúan. Cada barra es un botón con `aria-label` («2022: 225 proyectos, 114 sin dato de cesión…»), con tabindex itinerante (flechas, Inicio, Fin, Enter y Espacio), y la tabla equivalente está en un `<details>`. El eje empieza en 0. En móvil se acortan las etiquetas (’22, 1,2 M), no los datos. 2026 lleva «*»: datos hasta el 30/09. La nota calculada da el año con mayor porcentaje sin dato **entre los que tienen al menos 20 proyectos**, el mismo umbral de las notas de método: 2022, 114 de 225 (51 %). En 2020 el porcentaje es mayor (10 de 15, 67 %), pero con 15 proyectos. Cuánto se concentra el «sin dato» en 2021–2022 lo dice el aviso de cesión, no esta nota.

## Grupos empresariales (opcional)

El registro del MITECO no dice qué sociedades pertenecen a un mismo grupo. Si se sabe por otra vía, se apunta a mano en `data/grupos.csv`, que es la **única fuente** de agrupación: nunca se deduce un grupo por parecido de nombre ni por patrones como «Cartera X».

```
grupo,sociedad_registral,relacion,criterio,fuente
Grupo Sylvestris,CARTERA FAGUS S.L.,propia,información directa del autor,Confirmado por el propietario del visor
Grupo Sylvestris,REPSOL IMPACTO SOCIAL SL,desarrollado_para,información directa del autor,Confirmado por el propietario del visor
```

- `sociedad_registral` es el nombre tal como figura en el MITECO. Se busca por su clave exacta (la de «Página de promotores»: mayúsculas, sin tildes ni puntuación). Añadir un grupo es añadir filas.
- `relacion`: `propia` (el grupo es el promotor) o `desarrollado_para` (el grupo desarrolla el proyecto, pero el promotor registral es otro y sus toneladas no son del grupo). Hoy, Grupo Sylvestris tiene 6 propias y una desarrollada para terceros, REPSOL IMPACTO SOCIAL SL. FUNDACIÓN REPSOL no está: no se añade ninguna sociedad sin confirmación.
- **Interruptor de compilación** `MOSTRAR_DESARROLLADOS_PARA` en `scripts/prep.py`, `False` por defecto. Con `False`, las filas `desarrollado_para` se validan pero no entran en `grupos.js`: no aparecen en el grupo ni en ningún total del grupo, y siguen como promotores sueltos. Con `True` (o `prep.py --mostrar-desarrollados-para`), entran en el grupo con la etiqueta «desarrollado para».
- `prep.py` valida el archivo y para con un mensaje claro si una sociedad no aparece en el listado (también las que no se muestran), si una sociedad está en dos grupos, si falta un campo, si `relacion` no es una de las dos o si un grupo no tiene ninguna sociedad propia.
- Las candidatas por parecido de nombre, solo para revisión, están en `candidatas_grupos.md`. No se publica ni activa nada.
- Los grupos van en su propio archivo, `dist/grupos.js` (un `<script>`, para que funcione también abriendo la página con doble clic), no en `data.json` ni en el JSON de la página.
- **Sin agrupación:** si `data/grupos.csv` falta o no tiene filas, `prep.py` no genera `grupos.js` ni el `<script>`, y la página no muestra nada de esto (`--grupos` cambia la ruta del CSV). Si se borra `grupos.js` de un despliegue ya generado, la página también funciona sin grupos, pero el navegador anota en la consola que falta el archivo; lo limpio es regenerar.

En la página Promotores aparece el interruptor «Agrupar sociedades vinculadas», **desactivado por defecto** (`agrupar=1` en la URL). Con él activo:

- Las sociedades de un grupo son una sola fila con el nombre del grupo, la marca «grupo» y un desplegable con cada sociedad, sus cifras y su etiqueta («propia» o «desarrollado para»). Las columnas y el orden son los mismos, y el total sigue siendo el de los KPIs.
- Si el grupo incluye sociedades desarrolladas para terceros, la fila suma todas y debajo lleva el desglose «propias: N proyectos, X t cedibles · desarrolladas para terceros: M proyectos, Y t cedibles». Las de terceros no cuentan en las cedibles propias.
- El recuento dice que solo se agrupa un conjunto: «455 filas: 454 sociedades tal como constan en el registro y Grupo Sylvestris (6 sociedades), el único conjunto que se agrupa».
- Pulsar el grupo aplica un filtro exacto por sus sociedades (`grupo=<id>`, chip «Grupo: X ×»). Pulsar una sociedad sigue filtrando solo esa sociedad.
- La marca «grupo» lleva como tooltip, y bajo la tabla como nota, «Agrupación elaborada por el autor del visor; no es un dato del MITECO. Criterio: {criterio}.». La página Método tiene un apartado «Agrupaciones» con el criterio y el motivo de que solo haya una; termina con el marcador literal `[DECLARACIÓN_DE_AUTORÍA]`, que completa el autor.
- Agrupar no cambia ningún proyecto ni el KPI de promotores, que sigue contando sociedades (460).

Con la semilla actual (Grupo Sylvestris, 6 sociedades propias, `MOSTRAR_DESARROLLADOS_PARA = False`) y sin filtros, la tabla agrupada tiene 455 filas. El grupo suma 168 proyectos, 4.202 ha, 1.543.805 t previstas, 236 retiradas, 280.461 disponibles y 276.319 cedibles con saldo (21,3 % del total; 164 proyectos), en 14 provincias, con inscripciones de 2019 a 2026. Con `True`, el grupo pasa a 187 proyectos, 1.656.205 t previstas, 300.701 disponibles y 276.891 cedibles; las 572 t cedibles de Repsol Impacto Social se desglosan aparte. Capturas: `node tests/capturas_grupos.mjs`.

**Para publicar en el artifact**, `grupos.js` tiene que ir como archivo adjunto junto a la página. Hay que declarar además la capacidad `downloads`: el visor de artifacts no deja descargar con un enlace, así que allí «Exportar CSV de la lista» usa `claude.use("downloads").save()` (el visor pide confirmación). Sin la capacidad, el botón no aparece. Fuera del artifact (Vercel, file://) no hay `window.claude` y se descarga con un enlace, como siempre. `npm run check:ficha` lo prueba con la capacidad simulada.

## Titulares calculados y barra de estado

Cada gráfico lleva encima su rótulo fijo (pequeño) y una frase calculada con los datos que muestra en ese momento, con los mismos filtros que el gráfico. Las frases salen de funciones puras de `web/titulares.js` (`titular(serie, opciones)` como punto de entrada; `titularAnual`, `titularMapa`, `titularRanking`, `titularEstado`, `lineaEstado`, `composicion`), probadas en Node sin navegador.

- **Reglas.** Cifras es-ES, sin adjetivos valorativos («alcanzaron su máximo», no «tocaron techo»). Con menos de 10 proyectos: «Muestra pequeña: n proyectos.». Sin proyectos: «Ningún proyecto cumple los filtros.».
- **Año en curso.** Se dibuja más claro (opacidad 0,45) y la leyenda dice «2026*: parcial, hasta 30/09/2026». No entra en el máximo ni en ninguna comparación del titular: se compara el último año completo con el máximo (o con el anterior, si el último es el máximo). Con empate en el máximo se citan todos los años.
- **Mapa y ranking.** «Pontevedra concentra el 19,0 % de los proyectos del total.» / «Las 3 primeras provincias (…) reúnen el 44,9 %…». Dicen «del filtro actual» si hay filtros que afectan al mapa (el de provincia no, igual que el propio mapa). En la vista municipal el ámbito es «del mapa municipal» (los proyectos sin municipio no cuentan). Si hay empate en el puesto 3, el ranking no da nombres.
- **Barra de estado de la absorción**, arriba del todo: retiradas | disponibles | bolsa de garantía | pendiente de emitir, con pendiente = prevista − retiradas − disponibles − bolsa (rayado con un `<pattern>` cuyos colores son tokens del tema). Sin filtros: 448.440 + 1.609.011 + 205.714 + 9.052.758 = 11.315.923 t. Cada tramo tiene `aria-label`, `<title>`, foco de teclado y tooltip (ratón, foco o toque; Escape lo cierra). Debajo: «X t previstas, de las cuales el Y % ya existe como unidad», la fórmula de «pendiente de emitir» y el aviso ex ante, con el rango de permanencia de los proyectos filtrados (30–50 años).
- **Titular del estado** (tanda 10), calculado con los proyectos filtrados: «El MITECO habilita por adelantado el E % de lo previsto; el P % restante espera una metodología ex post que aún no se ha publicado.» E = emitidas / prevista a un decimal (sin «,0»), P = 100 − E. Debajo, «De ese E %, ≈ D % disponible o retirada y ≈ B % a la bolsa de garantía», con B = bolsa / emitidas redondeado al entero (sin filtros, 91 % y 9 %). Al final del bloque, «Fuente: Registro MITECO»; la constante `REFERENCIA_NORMATIVA` de `web/app.js` está vacía a propósito y, si se rellena, se añade detrás.
- **El 20 % es estructural.** Sin filtros, el 20,0 % de la prevista ya existe como unidad porque el registro emite disponibles + bolsa en esa proporción al inscribir; no es un ritmo de avance.
- **Anomalía.** Si retiradas + disponibles + bolsa superan la prevista (en el total filtrado o en un proyecto), se anota en la consola (`[visor] Anomalía…`) y en un aviso visible; no se recorta. En este corte no hay ninguna.

## Concentración y avisos de calidad del dato

**Gráfico de concentración** (panel «Concentración», al final del Resumen), con todos los filtros:

- **Titular:** «151 proyectos (11,0 % del total) concentran la mitad de la absorción prevista.» Es el menor número de proyectos que, de mayor a menor, llega al 50 % (`Titulares.concentracion`). El porcentaje es sobre todos los proyectos filtrados, ceros incluidos. Con filtros dice «de los filtrados». Con menos de 10 proyectos, «Muestra pequeña».
- **Dibujo:** arriba, un segmento del mismo ancho por proyecto, de mayor a menor; abajo, cada uno ocupa su parte de las toneladas; unas cintas unen los dos. En oscuro, los que llegan a la mitad; en claro, el resto; punteados, los que tienen 0 («Sin retiradas todavía: 913»). Líneas discontinuas en el corte y en el 50 %. Arriba hay una raya por proyecto solo si cada uno mide ≥ 3 px; si no (con «Todos», a cualquier ancho de pantalla), una marca de 0,5 px cada N proyectos, con N el menor de 2, 5, 10, 20, 25, 50… que deje tramos de ≥ 4 px (20 a 360 px de pantalla, 10 a 800 y 5 a 1400). El pie lo dice: «Las marcas finas los agrupan de N en N». Todos los proyectos siguen con el mismo ancho. Capturas antes/después: `node tests/capturas_concentracion.mjs antes|despues`.
- **Magnitud:** prevista, disponibles o retiradas (`conc=disp|ret` en la URL). **Tramo:** Top 10, Top 50 % o Todos (`tramo=10|50`). En Top 10 y Top 50 % la franja de abajo sigue en la escala del total: los proyectos que no se dibujan quedan en un bloque gris («Resto»), así el Top 10 ocupa su parte real (12,3 % de la prevista) y no todo el ancho.
- **Interacción:** el puntero localiza el proyecto por su posición, en las dos franjas y en las cintas; clic abre la ficha de siempre. Con el dedo, el primer toque enseña el proyecto con un botón «Abrir la ficha» (los segmentos miden menos de un píxel). Con el teclado es un `role="slider"`: flechas, Re Pág/Av Pág (de 10 en 10), Inicio/Fin y Enter; el lector de pantalla lee `aria-valuetext` («3 de 1.377 · nombre (provincia): t, % del total, acumulado»). Debajo, «Ver los proyectos del tramo en una tabla», que solo se maqueta al abrirla.
- **Rendimiento:** un `<path>` por color (unos 10 elementos SVG para los 1.377 proyectos). Cambiar de magnitud tarda unos 16–18 ms hasta el fotograma.

**Avisos de calidad del dato**: cajas ámbar con cifras calculadas (`Titulares.avisoUbicacion`, `avisoCesion`, `avisoExAnte`). Con filtros dicen «De los N proyectos filtrados…». Se cierran con ×; lo cerrado se guarda en `localStorage` (`visor-avisos-ocultos`) y en la página Método hay un botón para volver a mostrarlos. Si el navegador bloquea `localStorage`, se cierran solo durante la visita.

| Aviso | Dónde | Sin filtros |
|---|---|---|
| Posición aproximada | bajo el mapa, solo en la vista municipal (sustituye al texto fijo de antes) | 8 sin ubicar a municipio y 23 repartidos entre varios municipios (punto medio) |
| Cesión sin dato | encima de la tabla de Proyectos | 175 sin dato; 139 con saldo (185.023 t) por confirmar; 142 de los 175 (81 %) inscritos en 2021–2022 |
| Las toneladas son ex ante | bajo la barra de estado, en el Resumen | periodo de permanencia 30–50 años; enlace a la definición de «prevista» |

La frase de los años solo sale con 10 o más proyectos sin dato y si dos años seguidos reúnen al menos la mitad; si no, no se afirma que se concentren. `check_concentracion.mjs` comprueba que las cifras coinciden con las notas «Sin ubicar a municipio», «Ubicación» y «Sin dato de cesión», con el KPI «+ … t por confirmar» y con los recuentos de los filtros «Sin dato» (175) y «Por confirmar» (139), sin filtros y con filtros.

## Colores de cesión

Los tres estados se codifican igual en todas partes (chips de la tabla, tarjetas, ficha y gráfico por año):
- **cede:** verde, con el punto relleno si tiene saldo («Cedible») y hueco si no («Cede · 0 disp.»);
- **no cede:** gris neutro (`--ces-no`, 3,9:1 sobre el panel en claro y 4,8:1 en oscuro), con textura de líneas en el gráfico;
- **sin dato:** trazo discontinuo, y trama en el gráfico.

## Fuera de alcance

Los polígonos reales de los proyectos (KML), los polígonos municipales completos (1,8 MB), las teselas de fondo y la geocodificación por pedanías o parajes, que requeriría el Nomenclátor de entidades de población del IGN.

## Pendiente

Pendientes, sin prisa (fuera del mantenimiento del 28/11/2026, a propósito): la sección «Compradores» (tanda 8, sin interfaz), la agregación por grupos ampliada, cambios en el modelo de datos, cambios de diseño y el rendimiento (H7). También la CSP bloqueante (H4), ver «Publicar».

Cruzar los proyectos con el inventario de créditos de Sylvestris. `data.json` conserva `localizacion`, `codigo_pa` y el código INE del municipio de cada proyecto.
