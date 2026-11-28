# Revisión backend y de seguridad del visor de absorción de CO₂

Fecha: 28/11/2026. Objeto: el código en `C:\Users\berni\Proyectos\visor-absorcion-co2` y lo que sirve https://visor-absorcion-co2.vercel.app (despliegue del 28/11/2026, tanda 12).

En esta pasada no se ha modificado ningún archivo del repositorio, salvo este informe. Las sondas temporales se escribieron en `tests/_*.mjs` y se borraron al terminar. La regeneración y las pruebas se hicieron en una copia limpia, en el directorio temporal de la sesión.

## 1. Resumen ejecutivo

- **Riesgo global: MEDIO.** No hay XSS, la canalización es reproducible byte a byte y lo publicado no contiene NIF, teléfonos ni correos.
- **Fallo real en el cliente.** Un enlace con claves como `__proto__`, `constructor` o `toString` en `muni`, `pag`, `tipo`, `prov` o `m` rompe la página o la deja en 0 proyectos sin avisar. Ocurre porque las tablas de consulta son objetos JS normales (H1).
- **No hay control de versiones ni puerta de despliegue.** La carpeta no es un repositorio git. Se despliega a mano todo lo que haya en `dist/`. La comprobación de privacidad solo busca correos y los teléfonos de «Datos de contacto». Para la sección Compradores, con NIF y personas físicas en origen, es el riesgo principal (H2, H3).
- **Faltan las cabeceras de seguridad** (CSP, nosniff, Referrer-Policy, Permissions-Policy, frame-ancestors) y las versiones de Python no están fijadas (H4, H5).
- **Lo demás es menor:**
  - una dependencia silenciosa de `data/compradores.json`;
  - unos 700 ms de tarea larga al cargar en móvil con CPU ×4;
  - el CSV no neutraliza un `-` inicial;
  - `data.json` y `grupos.js` se sirven como ficheros;
  - una `<meta>` no estándar real.

## 2. Hallazgos

Severidad: crítica / alta / media / baja. Esfuerzo: S (≤ ½ día), M (1–2 días), L (más).

| ID | Sev. | Área | Evidencia | Impacto | Arreglo propuesto | Esf. |
|---|---|---|---|---|---|---|
| H1 | **alta** · *arreglado en la tanda A (28/11/2026), sin desplegar* | Seguridad cliente / robustez | Las tablas de consulta son objetos `{}` y la validación es `if (MAPA[v])`: `MET` (`web/app.js:134`, uso en 1831), `PAGES` (2336, uso en 1840 y 2382), `TIPO_N` (284, uso en 1822), `MUNI`/`GROUPS` (67/423, uso en 1816), `provWithData` (123, uso en 1813), `GRP.byId` (2062, uso en 1839). Detalle de la sonda debajo de la tabla. | Cualquiera puede compartir un enlace del dominio oficial que muestra el visor roto o, peor, «0 proyectos» sin avisar, como si fuera un dato. No ejecuta código: no es XSS. | Comprobar con `Object.prototype.hasOwnProperty.call(M, v)`, o crear los mapas con `Object.create(null)` o `Map`. Prueba nueva con las 16 URL de la sonda: la página arranca, muestra los 1.377 proyectos y avisa del parámetro. | S |
| H2 | **alta** · *en parte arreglado en la tanda B: git local y CI escrita; faltan el remoto y desplegar desde la CI* | Mantenimiento / despliegue | `git status` → «fatal: not a git repository». Hay `.gitignore`, pero no `.git`. Tampoco hay CI ni ramas. El despliegue es `npx vercel deploy --prod --cwd dist` desde el portátil (README, «Publicar»). | Sin historial, revisión ni vuelta atrás del código fuente (Vercel solo guarda builds). No se puede auditar qué cambió antes de publicar. La carpeta ya se trasladó una vez porque OneDrive se llenó. | `git init`, primer commit y remoto privado. CI que ejecute pytest y `check:tanda12` en cada push. Desplegar solo desde `main`. | M |
| H3 | **alta** (de cara a Compradores) | Privacidad / despliegue | `check_privacy` (`scripts/prep.py:624-643`) busca correos en todo y teléfonos, pero solo los que figuran en «Datos de contacto». No busca NIF/NIE/CIF ni nombres de personas físicas. `vercel deploy --cwd dist` sube todo `dist/` sin lista blanca: hoy `index.html`, `data.json`, `grupos.js`, `.gitignore` y `.vercel/`. | Un `compradores.json` copiado a `dist/`, o un NIF dentro de una descripción u observación, se publicaría sin que nada lo pare. | Paso `npm run deploy`: generar en un directorio nuevo con lista blanca de ficheros, escanear todos (NIF con dígito de control, NIE, CIF, correo, teléfono y nombres de `privado/personas_fisicas.csv`), desplegar y comparar con `cmp` lo que queda en vivo. Pytest que siembre un NIF falso en una descripción y espere el fallo. | M |
| H4 | media · *aplicadas el 28/11/2026 (ver 4.5); la CSP, en Report-Only* | Cabeceras | `curl -sI https://visor-absorcion-co2.vercel.app/`: solo `Strict-Transport-Security` (la pone Vercel) y `Access-Control-Allow-Origin: *`. No hay CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` ni `X-Frame-Options`/`frame-ancestors`. Tampoco hay `vercel.json`. | El escape actual evita el XSS (sección 3), pero no hay segunda barrera. La página se puede incrustar en otro sitio (clickjacking, poco relevante aquí). | `vercel.json` de la sección 2.1, generado por `prep.py` con el hash del script en línea. | S |
| H5 | media | Reproducibilidad | `requirements.txt` usa `>=`: en limpio instaló pandas **3.1.1**, el `.venv` del proyecto tiene 3.1.0 y python-calamine instaló 0.10.0. `scripts/fonts.py` importa `fontTools` (4.67.0 en el `.venv`), que no figura en `requirements.txt`. El README pide «Python 3.11 o superior» y se usa 3.14.6. `package-lock.json` sí fija Node. | Hoy la salida es idéntica byte a byte (sección 3), pero nada lo garantiza en la próxima instalación: un cambio de pandas o calamine en la lectura de fechas o números movería los datos. | `requirements.lock` (`pip freeze`) con `fonttools`, más `.python-version`. Instalar con `pip install -r requirements.lock`. | S |
| H6 | media · *arreglado el 28/11/2026 (2.ª revisión)* | Canalización | `prep.py:965-969` lee `data/compradores.json`, que genera otro script (`compradores.py`, desde otro Excel), solo para `fecha_movimientos`. Sin ese fichero, `prep.py` termina con código 0 y publica otra página: `cmp` da «differ: char 438» en `data.json` y `fecha_movimientos: None`. El README («Regenerar») no lo menciona. | La regeneración no es «un solo comando»: con un corte nuevo de proyectos y el JSON de movimientos viejo, la fecha de movimientos queda desfasada sin aviso. | Leer la fecha del Excel de movimientos, o parar si falta (salvo con `--sin-movimientos`). Que `npm run build` lance en orden `compradores.py` y `prep.py`. Documentarlo. | S |
| H7 | media | Rendimiento | Móvil 375 px, CPU ×4, web en vivo: 4G lenta → LCP 2,42 s, una tarea larga de **701 ms**, TBT 681 ms; 4G → LCP 1,72 s, tarea de 764 ms. Al teclear en el buscador, tareas de 61–172 ms. Un único documento de 846 KB (265 KB con br): JSON 520 KB (141 KB gzip), JS 199 KB (61 KB), fuentes 50 KB (39 KB), CSS 55 KB (13 KB). `Cache-Control: public, max-age=0, must-revalidate` y nada versionado por hash. | En gama media la primera interacción puede tardar y el INP al filtrar puede pasar de 200 ms. Cada visita revalida el documento entero, aunque solo cambie un dato. | Pintar primero lo visible y aplazar el resto (gráficos y notas) a `requestIdleCallback`. Medir con `npm run inp`. Opcional: sacar el payload a `data.<hash>.json` con caché inmutable. | M |
| H8 | baja · *arreglado el 28/11/2026 (2.ª revisión)* | CSV | `csvCell` (`web/app.js:1966`) antepone `'` solo ante `^[=+@\t\r]`. `-1+1` y `-2+3+cmd|' /C calc'!A0` salen tal cual. Hoy ningún campo exportado empieza por `-`, `=`, `+`, `@`, tabulador ni espacio (0 casos). | Con un dato futuro que empiece por `-`, Excel lo evaluaría como fórmula al abrir el CSV. | Añadir `-` y los equivalentes de ancho completo `＝＋－＠`. Prueba unitaria en Node. | S |
| H9 | baja | Ficheros servidos | `/data.json` → 200, 456.687 B (113 KB br). La página no lo usa: no hay `fetch` ni `data.json` en `web/app.js`. | Superficie pública duplicada. Si es dato abierto, le falta su atribución (fuente, fecha y «elaboración propia»). | Decidir (pregunta 1): quitarlo de `dist/`, o documentarlo como descarga con un `LEEME` y la atribución. | S |
| H10 | baja | Privacidad / grupos | `/data/grupos.csv` → **404**: el CSV no se sirve. Sí se sirve `/grupos.js` (200, 510 B), con nombre, criterio, fuente, las 6 claves y su relación. Es lo mismo que muestra la interfaz. REPSOL IMPACTO SOCIAL SL **no** aparece (`MOSTRAR_DESARROLLADOS_PARA = False`). | La agrupación de Sylvestris queda accesible como fichero, además de en la interfaz. No revela nada que la interfaz no muestre. | Aceptarlo, o embeber los grupos en `index.html` como el payload. La lista blanca de H3 decide qué ficheros salen. | S |
| H11 | baja | Privacidad | Entre los promotores hay personas físicas tal como las publica el MITECO. Hay 56 promotores en «Otros» sin forma jurídica (personas y marcas mezcladas) y uno de los 7 marcados como t/ha atípica es una persona física. | El visor añade una marca de calidad del dato («conviene contrastarlo») junto al nombre de una persona. Hay riesgo reputacional y conviene revisar la minimización de datos. | Decidir (pregunta 2). | S–M |
| H12 | baja · *arreglado el 28/11/2026: `<noscript>` y aviso si el arranque falla* | Robustez | No hay `<noscript>` (`grep -c noscript web/index.html` → 0). `JSON.parse` del payload no tiene `try` (`web/app.js:7`). `promKey` usa `\p{L}` con la bandera `u`: en navegadores sin esa sintaxis el script entero no compila. | Sin JS, o en un navegador antiguo, se ve una página vacía sin explicación. | `<noscript>` con un mensaje y el enlace al Excel del MITECO. Un `try/catch` en el arranque que muestre un aviso. | S |
| H13 | baja · *corregido: ya lo paraba geocode.check, sin decir cuál; desde el 28/11/2026 lo dice build_data* | Claves | `prep.py` no comprueba que `codigoPA` sea único. Hoy hay 0 duplicados y 0 vacíos. En el cliente, `BYPA[r.pa] = r` sobrescribiría sin avisar. | Un duplicado futuro rompería en silencio `#p=`, `ids=` y Mi lista. | `_require` de unicidad en `build_data` y su prueba. | S |
| H14 | baja | Licencias (sospecha) | El README atribuye las provincias a `codeforamerica/click_that_hood`, pero no dice la licencia ni el origen de `spain-provinces.geojson`. No lo he podido verificar sin red y no lo doy por hecho. | Es posible que el dato no tenga licencia declarada. | Verificarlo, o sustituirlo por las provincias de es-atlas/IGN (CC BY 4.0, ya atribuidas). | S |
| H15 | baja · *arreglado el 28/11/2026* | Atribución | El pie con «Elaboración propia; no es una publicación oficial» está en las 4 páginas, en 1360 y 375 px (comprobado en vivo). El CSV exportado no lleva fuente, fecha de corte en el contenido ni esa nota. Solo lleva la fecha en el nombre del fichero. | Quien reutilice el CSV pierde la atribución al MITECO y la advertencia. | Una primera línea comentada o una última fila con la fuente, la fecha y la nota. | S |
| H16 | baja · *arreglado el 28/11/2026: solo con `prep.py --artifact`* | `<head>` | `<meta name="claude:viewport-fit-sides" content="cover">` existe de verdad (`web/index.html:7`) y se sirve en Vercel. No es un artefacto de la lectura. No es estándar. | Inofensiva. Solo sirve en el visor de artifacts y delata la herramienta. | Quitarla en la salida de Vercel o dejarla documentada. | S |
| H17 | baja | Mantenimiento | `web/app.js`: 3.193 líneas en un IIFE. `compradores.py`: `make_report` tiene 222 líneas y `build_public` 145. El README pesa 53 KB y mezcla manual y historial de tandas. Las baterías de navegador tardan más de 5 min y escriben capturas dentro del repo. No hay un `npm test` que lo lance todo. | Cuesta revisar los cambios y se cuelan regresiones como H1 (introducido en parte en la tanda 12 con `TIPO_N`). | Ver tandas F y G. | M |
| H18 | baja (sospecha) | Accesibilidad | `#f-status` (`aria-live="polite"`) contiene el recuento y todos los chips. `#kpis` y `#detail` también son regiones vivas. No lo he verificado con un lector de pantalla. | Posible verbosidad: cada filtrado reanuncia los chips y los KPIs. | Una región viva propia con una frase corta («418 de 1.377 proyectos»). Probarlo con NVDA. | S |

**Detalle de la sonda de H1** (Chrome headless sobre `dist/index.html`):

```
m=toString         arranca | kpi 1.377 | error Cannot read properties of undefined (reading 'toLowerCase')
tipo=__proto__     arranca | kpi 0     | (sin aviso)
muni=constructor   NO ARRANCA          | error Cannot read properties of undefined (reading 'name')
pag=toString       NO ARRANCA
prov=constructor   arranca | kpi 0     | error paths[code].getAttribute is not a function
grupo=__proto__    arranca | kpi 1.377 | (se acepta sin aviso)
```

Para comparar, `porden`, `orden`, `ccaa`, `prom` y `conc` sí se rechazan con aviso. `#p=__proto__` y `#p=constructor` también fallan (ver 4.1). Prueba: `npm run check:revision`.

### 2.1 Cabeceras propuestas (aplicadas el 28/11/2026 con cambios, ver 4.5)

`dist/vercel.json`. Vercel lo lee en el directorio que se despliega con `--cwd dist`. Conviene que lo escriba `prep.py`, porque el hash del script cambia en cada build:

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Content-Security-Policy", "value": "default-src 'none'; script-src 'self' 'sha256-<hash del <script> en línea>'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" }
      ]
    }
  ]
}
```

- **Scripts sin `'unsafe-inline'`.** Hay un único `<script>` ejecutable en línea. El del build actual es `sha256-GXhR6DfMmyx2naKuv7Ogocm0HXGPVVAoYZxBXqwvdMs=`. El payload `type="application/json"` no se ejecuta y no necesita hash. `grupos.js` queda cubierto por `'self'`.
- **Estilos: `'unsafe-inline'` hace falta hoy.** Hay 5 atributos `style="…"` generados con `innerHTML`: la leyenda del mapa (`app.js:1005`, 1008, 1015), las barras del ranking (1135) y la barra de composición (1621). Pasándolos a CSSOM (`el.style.x = …`, que la CSP permite) o a clases, se puede poner `style-src 'sha256-CERDAI9b9mpkmPAlInllCBPOZpBTjwR0LifDpcDTZAk='` (el `<style>` actual) y quitar `'unsafe-inline'`.
- **`img-src data:` y `font-src data:`.** El icono es un SVG `data:` y las fuentes van en base64. La descarga del CSV usa un enlace `blob:` con `download`, que no requiere directiva.
- **`frame-ancestors 'none'`.** Impide incrustar la web de Vercel. No afecta al artifact de claude.ai, que se sirve aparte.

## 3. Lo que está bien hecho (no tocar)

- **Reproducible byte a byte.** En una copia limpia (sin `.venv`, `node_modules`, `dist` ni los ficheros generados de `data/geo/`), con `python -m venv`, `pip install -r requirements.txt`, `npm ci` y `python scripts/prep.py` (13 s):
  - `index.html`, `data.json` y `grupos.js` son **idénticos** (`cmp`) a los que sirve Vercel y al `dist/` local;
  - también coinciden `municipios_centroides.json`, `proyectos_geocodificados.csv`, `revisar.csv` e `informe_tipos_promotor.md`.
- **Cabeceras por nombre, no por posición.** `COL_LABELS` (`prep.py:118`) y cada columna se exige una sola vez (`prep.py:335-338`). Los totales de cabecera se buscan por etiqueta y toleran la errata «SUPERIFICIE» del Excel. Si falta o se repite una columna, o un valor es ilegible, para con un error que da la fila. `tests/test_robustez.py` lo prueba: columna insertada, contacto movido, columna que falta, `python -O`, formatos de cabecera cambiados.
- **Totales contra la cabecera del Excel, exactos.** Se comparan a la precisión de cada total y con redondeo mitad hacia arriba, como Excel (`same_total`, `prep.py:380`). Las pruebas de totales comprueban 1.377 proyectos, 11.315.923 t previstas, 448.440 retiradas y 1.609.011 disponibles. La fecha de corte sale de la cabecera, no se escribe a mano.
- **Claves sin coincidencia difusa.** 460 nombres dan 460 claves y no hay ninguna con dos grafías. Los alias geográficos y los difusos solo vienen de ficheros aprobados a mano. No hay `codigoPA` duplicados ni URL descartadas en silencio (0). Las filas sin nombre se descartan, pero los totales lo detectarían.
- **Sin XSS.** Sonda con `"'><img onerror><svg onload>` en el nombre, la localización, la descripción, las observaciones, el código inicial, el promotor, el municipio, la provincia, el tipo, la fuente, el nombre y el criterio del grupo, y con `javascript:` en la URL. Se recorrieron las 4 páginas en 1360 y 390 px, la ficha y el desplegable de grupo: **0 ejecuciones**. La ficha muestra la etiqueta como texto. `embed_json` escapa `<`, U+2028 y U+2029 (`prep.py:646`), y la página escapa con `esc()` antes de cada `innerHTML`.
- **URL y localStorage defensivos.**
  - `q`, `ids`, `#p=`, `p`, `prom`, `muni`, `ccaa`, `tipo`, `grupo` y `pag` hostiles: ninguna ejecución, y avisos del tipo «Se han ignorado valores no válidos del enlace (…)».
  - `ids` con 5.000 códigos: «el máximo es 80: no se muestra».
  - `q` de 100.000 caracteres y 2.000 parámetros: carga en menos de 1 s.
  - Mi lista con 20.001 entradas hostiles: se descartan con aviso. Con JSON roto: lista vacía, sin error.
- **CSV.** BOM, `;`, comillas y prefijo `'` ante `= + @ tab CR` (falta `-`, ver H8).
- **Sin terceros.** No hay CDN, analítica, cookies ni `fetch`. Las fuentes van incrustadas y conservan copyright y licencia (`fonts.py` con `name_IDs=["*"]`). Los enlaces externos llevan `rel="noopener"`.
- **Lo publicado no contiene datos personales de contacto.**
  - En `data.json` y en el payload no hay NIF/DNI, NIE, CIF, correos, teléfonos ni IBAN (barrido con regex de todos los campos de texto y de los promotores).
  - Las 1.314 celdas de «Datos de contacto» del Excel no salen.
  - En el resto del repo solo hay falsos positivos: coordenadas SVG y NIF de ejemplo en `tests/test_compradores.py:114-116`.
- **Compradores ya tiene barreras.** `compradores.py` tiene `check_public` y pruebas de «ningún NIF en las salidas» y «ningún nombre de persona física». `privado/` está fuera de `dist/` y en `.gitignore`.
- **Grupos.** Solo salen de un fichero revisado. `desarrollado_para` no se publica con el interruptor en `False`: REPSOL no está en `grupos.js`.
- **No se sirve nada interno.** Dan 404: `/data/grupos.csv`, `/grupos.csv`, `/.gitignore`, `/.vercel/project.json`, `/README.md`, `/scripts/prep.py`, el Excel de `/data/raw/`, `/informe_tipos_promotor.md`, `/.git/config` y `/privado/personas_fisicas.csv`.
- **Licencias y atribución.** IGN con la fórmula de obra derivada CC BY 4.0, es-atlas (MIT) y la fuente Archivo (OFL) con su texto. El pie con «Elaboración propia; no es una publicación oficial» sale en las cuatro páginas, en escritorio y en móvil.

## 4. Pruebas ejecutadas

Se ejecutaron en la copia limpia, con el `.venv` y los `node_modules` recién instalados, después de regenerar con `prep.py`.

| Suite | Resultado |
|---|---|
| `pytest` (todas las de `tests/`) | **160 passed** en 49 s, código 0 |
| `npm run test:titulares` (node:test) | 25 pass, 0 fail |
| `npm run check` | Todo correcto |
| `npm run check:ficha` | Todo correcto |
| `npm run check:promotores` | Todo correcto |
| `npm run check:titulares` | Todo correcto |
| `npm run check:concentracion` | Todo correcto |
| `npm run check:paginas` | Todo bien, sin errores de consola |
| `npm run check:tanda12` | Todo bien |

**No falla ninguna.** Pero faltaban pruebas que habrían detectado los hallazgos. No hay un `npm test` único: hay que lanzar a mano las 9 suites, que tardan más de 5 minutos.

### 4.1 Pruebas añadidas después de la revisión (28/11/2026)

Son tres ficheros nuevos y no tocan el código de la aplicación. Cada hallazgo sin arreglar va marcado como pendiente: hoy falla a propósito y no rompe la batería. Cuando se arregle, la prueba pasará y la batería avisará de que hay que quitar la marca (`xfail(strict=True)` en pytest, `todo` en node:test y «ya pasa» en el script de navegador).

| Fichero | Guardas que pasan hoy | Pendientes (fallan por el motivo esperado) |
|---|---|---|
| `tests/test_revision.py` (pytest) | 10 pasan. `dist/` contiene solo `index.html`, `grupos.js` y `data.json`. Ningún NIF/NIE/CIF con dígito de control válido ni correo en esos ficheros. Ninguno de los NIF del listado de movimientos (más de 500). Ningún teléfono de «Datos de contacto» en ningún fichero servido. Las personas físicas de `privado/` solo salen como promotor, nunca en otro campo ni en `grupos.js`. | 5 xfail. **H3**: un DNI, un NIE o un CIF inventados (`12345678Z`, `X1234567L`, `B12345674`) sembrados en una descripción no paran `check_privacy`. **H13**: un `codigoPA` duplicado, con los totales intactos, no para la generación. **H6**: sin `data/compradores.json`, `prep.main` devuelve 0. |
| `tests/test_csv.mjs` (`npm run test:csv`) | 4 pasan. Texto y números tal cual, `;` y comillas, `= + @ tab CR` neutralizados, y los negativos siguen siendo número. | 2 todo (**H8**): `-1+1` y `-2+3+cmd|' /C calc'!A0`, y los signos `＝＋－＠`, salen sin el apóstrofo. |
| `tests/check_revision.mjs` (`npm run check:revision`) | 9 controles pasan: `ccaa`, `prom`, `ces`, `vista`, `orden`, `porden`, `dir` e `y0` con `__proto__`, `constructor` o `toString` se rechazan con aviso. **Tras la tanda A, además 17:** los 16 enlaces de H1 y un caso después de cargar (Mi lista guardada con esos códigos, `location.hash = '#p=__proto__'` y Atrás a `?pag=__proto__`). | Antes de la tanda A, 17 pendientes: los 16 enlaces de H1 (`m`, `tipo`, `muni`, `grupo`, `pag` y `prov` con `__proto__`, `constructor`, `toString`, `valueOf` o `hasOwnProperty`, y `#p=__proto__` / `#p=constructor`) y H12. **Ahora queda 1:** H12, porque sin JS no hay mensaje. |

Resultado con las pruebas nuevas: `pytest` → **170 passed, 5 xfailed**. `test:csv` → 4 pass, 2 todo. `check:revision` → 9 ✓ y 17 pendientes, código 0.

**Hallazgo nuevo de estas pruebas:** `#p=__proto__` y `#p=constructor` también fallan. `BYPA[pa]` devuelve `Object.prototype`, la ficha intenta abrirse y salta «Cannot read properties of undefined (reading 'length')» sin aviso. Se suma a H1 y lo arregla la misma tanda A.

**Dato para la pregunta 2:** 5 de las 19 personas físicas del listado de movimientos son también promotores con nombre en el registro del MITECO. Solo aparecen en ese campo.

**Siguen sin prueba:** las cabeceras y la CSP en vivo (H4). Necesitan red y el despliegue, así que van en la tanda D como comprobación posterior al despliegue.

### 4.2 Tanda A hecha (28/11/2026, sin desplegar)

`web/app.js` tiene una función nueva, `own(o, k)`, que llama a `Object.prototype.hasOwnProperty.call(o, k)`. Ahora todas las búsquedas que reciben un valor del enlace o de localStorage la usan:

- `prov` (`provWithData`), `muni` (`MUNI`/`GROUPS`), `prom` (`PROM_BY_KEY`), `tipo` (`TIPO_N`), `m` (`MET`), `grupo` (`GRP.byId`) y `pag` (`PAGES`);
- `ids` y `#p=` / `p` (`BYPA`), tanto al leer el enlace como en `onHash`;
- los códigos de Mi lista (`BYPA`);
- `setPag` y el `popstate` (`PAGES`).

Los valores válidos se comportan igual que antes. Batería completa después del cambio: `pytest` 170 passed y 5 xfailed (H3, H6, H13); `test:titulares` 25/25; `test:csv` 4 pass y 2 todo (H8); `check`, `check:ficha`, `check:promotores`, `check:titulares`, `check:concentracion`, `check:paginas` y `check:tanda12`, todo correcto; `check:revision`, 26 controles y 1 pendiente (H12). Todas terminan con código 0.

### 4.3 Tanda B hecha (28/11/2026)

- **Repositorio git local** en la rama `main`, sin remoto. 71 ficheros versionados. Se versiona también lo generado (`dist/`, `data/geo/`, `data/*.json` e informes), para que la CI compruebe que se regenera igual.
- **Fuera del repositorio** (`.gitignore`): `privado/`; `data/raw/listadomovimientos_*.xlsx`, que trae el NIF de cada titular (es el único fichero de la carpeta con NIF, según un barrido de los 614 NIF del listado sobre todos los ficheros de texto); `.vercel/`; `.env*`; las capturas. Comprobado con `git ls-files`: no entra ninguno.
- **Las pruebas funcionan sin ese Excel.** Sin él, `tests/test_compradores.py` se salta entero (`pytest.skip` a nivel de módulo) y `prep.py` usa `data/compradores.json`, versionado y sin NIF ni nombres de personas físicas (lo garantizan sus pruebas).
- **`.gitattributes`** (`* text=auto`): LF en el repositorio, para que la comparación no dependa de Windows o Linux.
- **CI** (`.github/workflows/ci.yml`, Ubuntu, en cada push o PR, sin desplegar):
  1. ningún fichero privado versionado;
  2. `prep.py` y `git diff --exit-code`, sin ficheros nuevos sin versionar;
  3. pytest, `test:titulares` y `test:csv`;
  4. `check:tanda12` y `check:revision` en Chrome.
- **Simulación en un clon limpio** (`git clone`, venv nuevo con Python 3.14.6, `pip install -r requirements.txt` y `npm ci`):
  - lo regenerado es idéntico por contenido;
  - pytest: 124 passed, 5 skipped (lo que necesita el listado de movimientos o `privado/`) y 5 xfailed;
  - `test:titulares` 25/25, `test:csv` 4 pass y 2 todo, `check:tanda12` y `check:revision` en verde.
  - *No verificado en GitHub Actions*: no hay remoto. Ubuntu y Chrome de Linux pueden diferir en algo de la maquetación.
- **Hallazgo nuevo (bajo):** `compradores.py` escribe `data/revision_nombres.csv` (para revisar a mano) junto a los datos versionados. Hoy su columna `nif` no contiene NIF sino señales de texto (0 de los 614 NIF aparecen), pero por su nombre es el sitio donde un cambio podría colarlos. Conviene moverlo a `privado/` o añadir una prueba que lo vigile.
- **Pendiente de ti:** crear el repositorio privado en GitHub y subir la rama (pregunta 3). Después, desplegar solo desde la CI (pregunta 6, tanda C).

### 4.4 Segunda revisión del código (28/11/2026)

Repasé a mano `scripts/prep.py`, `scripts/geocode.py`, `scripts/compradores.py` (lectura, validación, entidades y agregados) y `web/app.js` (datos, filtros, URL, Mi lista, municipio, CSV y promotores). Pasé además `pyflakes` (Python) y ESLint con reglas de errores (JS), los dos instalados solo en el directorio temporal y no como dependencia del proyecto.

**Fallos nuevos, comprobados antes de arreglarlos:**

| ID | Sev. | Evidencia | Arreglo | Prueba |
|---|---|---|---|---|
| H19 | media | Escribir «constructor» o «__proto__» en el campo «Municipio» daba «key.slice is not a function» dos veces en la consola. `muniIndex()[t]` encontraba lo heredado de `Object.prototype` (como H1, pero desde lo tecleado). | `own()` en `resolveMuni` y en el `input` del campo. | `check:revision` (b3): se marca como no válido, 1.377 proyectos y consola limpia. |
| H20 | media | Un CSV revisado a mano con una coma sin comillas en un texto libre (criterio, descripción, motivo) hacía caer `prep.py` y `compradores.py` con `AttributeError: 'NoneType' object has no attribute 'strip'` y una traza. Comprobado en `read_tipos`, `read_groups` y `compradores._read_csv`. | `prep.csv_row()`: «<fichero>, línea N: tiene más campos que columnas (¿una coma sin comillas…?)». | 3 casos en `tests/test_revision.py`. |
| H21 | baja | `prep.py` acepta enlaces «HTTP://…» sin distinguir mayúsculas, pero la página comprobaba `^https?://` distinguiéndolas y les anteponía el prefijo del MITECO, con lo que el enlace quedaba roto. Hoy no afecta a ninguno: las 953 URL son relativas. | Bandera `i` en `app.js`. | — |
| H22 | baja | pyflakes: un f-string sin variables (`compradores.py`) y un `import re` sin usar (`tests/test_compradores.py`). ESLint: nada más que `Titulares`, global de `titulares.js`, y avisos de orden de declaración sin efecto, porque todo se usa después de `readURL()`. | Corregidos. | — |

**H13 estaba mal planteado.** Un `codigoPA` duplicado sí paraba la generación: `geocode.check` exige un `codigoPA` distinto por fila. Pero lo hacía tarde y con «La geocodificación tiene que dar exactamente una fila por proyecto», sin decir cuál. La prueba original solo llamaba a `build_data`, que no lo comprobaba. Ahora `build_data` para con «codigoPA repetido en N caso(s): […]» y también con un `codigoPA` vacío.

**De paso, arreglados con sus pruebas ya escritas:**
- **H6:** sin `data/compradores.json`, `prep.py` para con código 1 y explica cómo generarlo, salvo con `--sin-movimientos`.
- **H8:** `csvCell` neutraliza también `-` y `＝＋－＠`, y deja los negativos como número.
- **H12:** la página sin JavaScript muestra un `<noscript>`.

**Sin cambios, a propósito:**
- `promKey` usa `\p{L}`. Sustituirlo cambiaría la clave de los promotores con letras no latinas respecto a `prep.py`.
- El CSV exporta la «Localización» del registro en la columna «municipio», como dice el README.

### 4.5 Mantenimiento del 28/11/2026: despliegues seguros y tandas D y F

Cada tarea en su commit, desplegada primero en preview (comprobado en un navegador con sesión de Vercel, porque los preview están protegidos) y después promocionada a producción y comprobada en el dominio.

- **H1 ya estaba en producción** desde la tanda A (`dpl_9pokbTs6bJjCZJnwKCJeei58qrsi`). `check:revision` sobre el dominio: todos los controles de H1 pasan, y los totales sin filtros son 1.377 proyectos, 11.315.923 t previstas, 448.440 retiradas y 1.609.011 disponibles.
- **Tarea 2** (commit 671f360, `dpl_DBNBde5sSTrpdDgXwTQs8EBxEdxA`): H12 (aviso si el arranque falla), H15 (fuente, fecha y «Elaboración propia» al final del CSV) y H16 (la meta del visor de artifacts solo con `--artifact`). H8 y H13 venían de la segunda revisión. En el dominio, `index.html`, `data.json` y `grupos.js` son idénticos byte a byte a `dist/`.
- **Tarea 3** (commit 6d68a6a, `dpl_4ws8qD8ch56tsGkrXKAZNhnM59Sr`): `dist/vercel.json` con las cabeceras. Dos cambios respecto a 2.1:
  - `frame-ancestors 'none'` va en una `Content-Security-Policy` aparte y se aplica, porque en Report-Only el navegador la ignora.
  - La CSP completa va en `Content-Security-Policy-Report-Only`, con `style-src 'unsafe-inline'`: los `style=` no se han pasado a CSSOM, porque eso habría sido refactorizar.
- **Comprobación de la CSP** (`check:cabeceras`, en el dominio): cero avisos en las 4 páginas × móvil/escritorio × claro/oscuro, con la ficha abierta y el CSV descargado. El control negativo (un hash cambiado) sí da avisos.
- **Sigue en Report-Only, a propósito.** Solo se ha probado en Chrome, no en Safari ni en Firefox. Además, sin un endpoint de informes (no se quiere seguimiento) no se verían avisos de usuarios reales. En los preview, los únicos avisos son los de la barra `vercel.live` de Vercel, que no está en producción.
- **Incidencia:** al regenerar `dist/` desde cero se borró el enlace `dist/.vercel/`. Se rehízo con `vercel link` al mismo proyecto (`prj_XibqmtDMFsCdY0i97Bxd9r4ugk0R`), sin tocar su configuración. `vercel link` dejó un `dist/.env.local` con un token: se borró antes de desplegar, y `test_dist_sin_ocultos_salvo_enlace_de_vercel` falla si vuelve a aparecer.

Batería después de la tarea 3: `pytest` 186 passed y 3 xfailed (H3); las 10 suites de npm, en verde; `check:revision` y `check:cabeceras` sobre el dominio, sin fallos.

**Pendientes, sin prisa** (fuera de este mantenimiento): Compradores, la agregación por grupos ampliada, el modelo de datos, el diseño y el rendimiento (H7). También pasar la CSP a bloqueante y quitar `'unsafe-inline'` de `style-src`.

## 5. Plan de arreglos (tandas pequeñas)

| Tanda | Contenido | Hallazgos | Pruebas | Esf. |
|---|---|---|---|---|
| A ✔ | Tablas de consulta seguras (**hecha**, ver 4.2): `hasOwnProperty` o `Object.create(null)` en `MET`, `PAGES`, `TIPO_N`, `MUNI`, `GROUPS`, `provWithData`, `PROV` y `GRP.byId` y `BYPA` (`#p=`). También en el `popstate` (`PAGES[p]`). | H1 | Ya escrita: `npm run check:revision`. Los 16 pendientes de H1 deben pasar a «ya pasa» y moverse a controles. | S |
| B ✔ (en parte) | Git local, `.gitignore`, `.gitattributes`, primer commit y CI en `.github/workflows/ci.yml` (**hecha**, ver 4.3). Falta crear el remoto privado. | H2 | CI simulada en un clon limpio: regeneración idéntica y pruebas en verde. | M |
| C | Puerta de despliegue: `npm run deploy` = build en un directorio nuevo, lista blanca (`index.html`, `grupos.js`, `vercel.json` y `data.json` si se decide), escáner de privacidad sobre todo lo que se sube, `vercel deploy` y `cmp` en vivo. | H3, H9, H10 | Ya escritas en `tests/test_revision.py`: los 3 NIF sembrados (xfail H3, quitar la marca) y la lista de ficheros de `dist/` (pasa). Falta la prueba del script de despliegue. | M |
| D ✔ (Report-Only) | Cabeceras: `prep.py` escribe `vercel.json` con el hash. Los 5 `style=` pasan a CSSOM para quitar `'unsafe-inline'`. | H4 | `curl -I` en el post-deploy. Playwright sin violaciones de CSP (`securitypolicyviolation`) en las 4 páginas. | S |
| E | Reproducibilidad: `requirements.lock` con `fonttools` y `.python-version`. `prep.py` para si falta `compradores.json` (o lo regenera). Comprobación de `codigoPA` único. | H5, H6, H13 | Ya escritas en `tests/test_revision.py` (xfail H6, H13): quitar la marca al arreglarlo. Build limpio idéntico. | S |
| F ✔ | Pequeños de cliente: `-` y ancho completo en `csvCell`; atribución en el CSV; `<noscript>` y aviso si el arranque falla. | H8, H12, H15 | Ya escritas: `npm run test:csv` (quitar los `todo` de H8) y el caso sin JS de `check:revision` (H12). | S |
| G | Rendimiento: aplazar los paneles no visibles, medir el INP al filtrar y, opcionalmente, el payload con hash y caché inmutable. | H7 | `npm run inp` y `bench` antes y después. Objetivo: TBT < 300 ms con CPU ×4. | M |
| H | Mantenimiento: `npm test` que lo lance todo; capturas fuera del repo; README dividido en manual y `CHANGELOG.md`. | H17, H18 | Que `npm test` pase. | M |

### 5.1 Antes de añadir «Compradores» y los grupos ampliados

Lo que debe cambiar en la canalización y el despliegue actuales:

1. **Separación física público/privado.** `prep.py` solo escribe en un directorio de salida nuevo. Lo privado (`privado/`, NIF, nombres de personas físicas) nunca se pasa a las funciones que generan la salida: solo al escáner.
2. **Esquema cerrado del JSON público.** Se publican solo las claves declaradas en `meta.claves` (`i, n, r, tc, tk, …`), con una prueba que falle ante cualquier clave nueva. Así un `nif` añadido por descuido no sale.
3. **Escáner único y final sobre todo lo que se sube** (tanda C). NIF/NIE/CIF con dígito de control, correo, teléfono, todos los NIF leídos del Excel de movimientos y todos los nombres de `privado/personas_fisicas.csv`, con la misma lógica que `check_public` de `compradores.py`, reutilizada. Hoy `prep.py` no la usa.
4. **Celdas pequeñas.** Un «Persona física» agregado que en un proyecto o un año corresponda a una sola persona se puede reidentificar cruzándolo con el Excel del MITECO. Conviene suprimir o agrupar las celdas con menos de N personas (N = 3, por ejemplo).
5. **Grupos ampliados.** Seguir con fichero revisado y relación explícita. La salida incluye solo las relaciones visibles (como hoy `MOSTRAR_DESARROLLADOS_PARA`), con una prueba de que una relación oculta no aparece en ningún fichero servido.
6. **Proceso.** Rama con PR, CI con el escáner, despliegue solo desde CI y comparación de la lista de ficheros servidos con el despliegue anterior. Que se pare si aparece un fichero nuevo no previsto.

## 6. Preguntas abiertas (decisión tuya)

1. **`data.json` en el dominio**: ¿lo quieres como descarga de datos abiertos, documentada y con atribución, o lo quito de lo que se sirve? La página no lo usa.
2. **Personas físicas como promotores**: el MITECO las publica con nombre. ¿Las mostramos igual, las agregamos como «Persona física» (como en Compradores) o mantenemos el nombre pero sin la marca de t/ha atípica?
3. **Git**:
   - ¿Creo un repositorio privado en GitHub o lo dejo en local?
   - ¿Se versionan los Excel de `data/raw/` (públicos, 1,1 MB) y `dist/`?
4. **CSP**:
   - ¿Pasamos los 5 `style=` a CSSOM para no necesitar `'unsafe-inline'`?
   - ¿Hay algún sitio que vaya a incrustar el visor en un iframe? `frame-ancestors 'none'` lo impediría.
5. **Provincias**: ¿sustituimos `spain-provinces.geojson` (licencia sin verificar) por las provincias de es-atlas/IGN, ya atribuidas?
6. **Despliegue**: ¿desde la CI o seguimos desde el portátil, con la puerta de la tanda C?
7. **Rendimiento**: ¿es prioritario bajar la tarea larga inicial (unos 700 ms en móvil de gama media) o puede esperar a después de Compradores?
