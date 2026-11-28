# Datos de compradores: informe

Generado por `scripts/compradores.py` con `listadomovimientos_16.xlsx` (movimientos a 2026-11-05) y `listadoproyectosdeabsorcion_10.xlsx` (proyectos con corte 2026-09-30). Todas las cifras salen del script.

## Resumen

- **Cabeceras**: las cifras de las tres hojas y la bolsa cuadran exactamente con el fichero; si no cuadrasen, el script para.
- **Cruce**: compensaciones 97,5 % de las t, cancelaciones 91,5 %, traspasos 91,8 %.
- **Titulares**: 904 públicos (más un agregado «Persona física» con 19 titulares), con 6 alias aprobados ya aplicados.
- **Conciliación**: con la definición del enunciado (retiradas = compensaciones + cancelaciones) cuadran 1.177 de 1.377 proyectos. Si se suman los traspasos vigentes, se respeta la fecha de corte y se descuentan anulaciones (hipótesis H6), cuadran 1.364.
- **Lo que queda abierto** (proyectos no localizados, residuos de la conciliación, alias pendientes): sección 7.

## 1. Cifras de cabecera

| Hoja | Fila de cabecera | t | movimientos | proyectos | fechas | ¿cuadra? |
|---|---|---|---|---|---|---|
| compensaciones | 10 | 238.754 | 1.681 | 362 | 2015-12-18 a 2026-11-05 | sí |
| cancelaciones | 9 | 46.461 | 122 | 39 | 2020-12-03 a 2026-10-02 | sí |
| traspasos | 10 | 191.899 | 449 | 212 | 2019-10-31 a 2026-11-05 | sí |

Bolsa de garantía: 214.588 t (empleada 1.403, remanente 213.185). Anulaciones: 80 filas, 1.403 t respaldadas por la bolsa y 3.312 t sin respaldo (cancelación 44 t, compensación 3.209 t, traspaso 1.462 t); cuadran con la cabecera.

La bolsa del fichero de movimientos (214.588 t, a 2026-11-05) no es la del listado de proyectos que usa el visor (205.714 t, a 2026-09-30): son fechas distintas y el visor no se ha tocado.

- **compensaciones**: 363 códigos distintos tal como vienen, 362 sin distinguir mayúsculas, que es la cifra de la cabecera. El registro cuenta «2025-B207» como el proyecto en minúsculas.
- **traspasos**: 213 códigos distintos tal como vienen, 212 sin distinguir mayúsculas, que es la cifra de la cabecera. El registro cuenta «2022-B242» como el proyecto en minúsculas.
- **t ≠ rango de unidades** en 2 filas (las t declaradas no coinciden con el rango del código de unidades): compensaciones fila 363, `2023-b069-d0001417-c0001417/00001-01102`: 1103 t, rango de 1102; traspasos fila 448, `2020-b029-d0000303/00002-00016`: 16 t, rango de 15. Se usan las t declaradas.

## 2. Cruce con el listado de proyectos

Por código de proyecto (`CÓDIGO PROYECTO` = `codigoPA`). Un código que solo difiere en mayúsculas se une y se marca («otro formato»). La hoja BAJAS no tiene columna `codigoPA`: su código se toma del prefijo de «Cód. t disponibles al inicio». Lo que no cruza se conserva como «proyecto no localizado» (clave `p` de `compradores.json`).

| Hoja | % filas | % t | % proyectos | activo | otro formato | en BAJAS | no localizado |
|---|---|---|---|---|---|---|---|
| compensaciones | 92,4 % | 97,5 % | 93,9 % | 340 proy. · 232.850 t | 1 proy. · 24 t | 3 proy. · 192 t | 19 proy. · 5.688 t |
| cancelaciones | 96,7 % | 91,5 % | 89,7 % | 35 proy. · 42.509 t | — | — | 4 proy. · 3.952 t |
| traspasos | 98,0 % | 91,8 % | 96,7 % | 205 proy. · 176.117 t | 1 proy. · 25 t | — | 7 proy. · 15.757 t |

En BAJAS: `2016-b005`, `2017-b011`, `2019-b006`.

No localizados (26). Ninguno coincide por nombre exacto de proyecto con un activo o una baja; no se ha probado nada más (sin parecidos). Último movimiento posterior al corte del listado de proyectos = posible proyecto inscrito después del corte:

| código | t comp. | t canc. | t trasp. | último movimiento | ¿posterior al corte? | nombre en movimientos |
|---|---|---|---|---|---|---|
| `2022-b046` | — | — | 7.904 | 2022-11-24 | no | REBORDELO A |
| `2024-b164` | 250 | — | 6.233 | 2025-11-25 | no | RESTABLECIMIENTO FORESTAL DEL ÁREA AFECTADA POR INCENDIO FORESTAL EN L |
| `2024-b076` | — | 3.889 | — | 2026-10-02 | sí | REPOBLACIÓN FORESTAL DE 98,67 Ha EN CEREZO DE RÍO TIRÓN |
| `2015-b001` | 1.211 | — | — | 2024-03-22 | no | REPOBLACIÓN FORESTAL EN EL MUP Nº 134 "ORZADUERO". T.M. SAN MARTÍN DEL |
| `2022-b133` | 800 | — | — | 2025-09-17 | no | TELLADO E VIÑA |
| `2024-b001` | 21 | — | 746 | 2024-08-20 | no | BOSQUE CO2GESTIÓN TIERRAS DEL BURGO |
| `2022-b145` | 649 | — | — | 2025-03-05 | no | BOSQUE ORANGE TERUEL 4 |
| `2022-b124` | 552 | — | — | 2024-10-04 | no | GALICIA REXENERA: A COSTA DA SERRA (PAZOS DE BORBÉN) |
| `2016-b008` | 506 | — | — | 2018-09-10 | no | SERVICIO MÓVIL. PLATAFORMA LOGÍSTICA DE GALICIA |
| `2017-b007` | 425 | — | — | 2023-06-22 | no | BOSQUE DE LOS SUEÑOS |
| `2024-b071` | — | — | 406 | 2024-12-30 | no | GALICIA REXENERA: PÁRAMOS (TUI) |
| `2024-b117` | 222 | 17 | 115 | 2025-11-25 | no | GORMAZ CARBON2NATURE |
| `2023-b233` | — | — | 281 | 2024-05-21 | no | GALICIA REXENERA: FOXO DO LOBO (SALCEDA DE CASELAS) |
| `2022-b146` | 250 | — | — | 2024-03-22 | no | BOSQUE INSTITUTO DE EMPRESA EN EJULVE (TERUEL) |
| `2019-b003` | 223 | — | — | 2021-05-18 | no | BOSQUE EUROFRED EN ARTANA (CASTELLÓN) |
| `2020-b011` | 206 | — | — | 2022-02-01 | no | BOSQUE FERROVIAL TORREMOCHA DE JARAMA (MADRID) |
| `2019-b004` | 109 | — | — | 2022-04-21 | no | BOSQUE EUROFRED EN EJULVE (TERUEL) |
| `2018-b005` | 103 | — | — | 2024-12-26 | no | BOSQUE CAIXABANK MONTSERRAT |
| `2019-b005` | 78 | — | — | 2024-12-26 | no | BOSQUE CAIXABANK EN EJULVE (TERUEL) |
| `2025-b269` | — | — | 72 | 2026-10-13 | sí | Establecimiento de masa forestal mixta en la Finca de El Bostal - Cabe |
| `2024-b075` | — | 44 | — | 2026-10-02 | sí | REPOBLACIÓN FORESTAL DE 94,21 Ha EN CEREZO DE RÍO TIRÓN |
| `2017-b010` | 38 | — | — | 2018-01-10 | no | BOSQUE CHIRUCA II |
| `2022-b151` | 32 | — | — | 2025-01-13 | no | BOSQUE REPSOL IMPACTO SOCIAL EN CAMINOMORISCO I (CÁCERES) |
| `2020-b009` | 7 | — | — | 2020-10-16 | no | BOSQUE SATORISAN |
| `2018-b007` | 6 | — | — | 2019-01-29 | no | BOSQUE AQUAE VALDERREY |
| `2022-b205` | — | 2 | — | 2022-11-22 | no | REPOBLACIÓN FORESTAL "TENORIO II" PARA CREACIÓN DE SUMIDERO DE CARBONO |

## 3. Nombres de titulares

- 951 grafías distintas → 928 claves normalizadas → 922 titulares.
- Clave: minúsculas, sin tildes ni signos, siglas con puntos unidas («S.A.U.» → «sau»), formas jurídicas finales quitadas (S.A., S.L., S.L.U., S.A.U., S.L.P., Sociedad Limitada, INC, GmbH, CORP…), espacios colapsados.
- Unidos por NIF con claves distintas: 0. Claves con más de un NIF (unidas por la regla de clave exacta, a revisar): «cosuenda energia 2» (2 NIF).
- Alias (`data/alias_compradores.csv`): 6 aprobados y aplicados, 16 pendientes, 10 rechazados.
  - aplicado: «abadia de retuerta» → «abadia retuerta» (misma bodega; «de» de más; solo una grafía trae NIF)
  - aplicado: «banco de sabadell» → «banco sabadell» (mismo banco; «de» de más; ninguna trae NIF)
  - aplicado: «ignis energy holdings» → «ignis energy holding» (plural de más; solo una grafía trae NIF)
  - aplicado: «metodos y tecnologia de sistemas y procesos» → «metodo y tecnologia de sistemas y procesos» (plural de más; solo una grafía trae NIF)
  - aplicado: «viva aqua service spain» → «viva aquaservice spain» (solo cambia un espacio; solo una grafía trae NIF)
  - aplicado: «corporacion publica empresarial de navarra» → «corporacion publica empresarial de navarra cpen» (misma empresa pública; la sigla CPEN entre paréntesis)
- `data/revision_nombres.csv`: 26 pares candidatos (0 sin revisar). Se descartan sin listar 33 pares que solo se parecen por texto y casi seguro son distintos (sociedades numeradas, comunidades de montes de otro lugar). Ningún par se aplica sin pasar a «aprobado» en el fichero de alias.
- Grupos (`data/grupos_compradores.csv`): 0 titulares con grupo. El fichero está vacío a propósito: el grupo solo se rellena desde una fuente revisada (p. ej. Air France y Transavia, ambas del grupo Air France-KLM, o las filiales de CaixaBank o EULEN).

## 4. Privacidad

- El NIF no sale en ningún JSON ni en este informe: el script busca cada NIF del Excel en el texto antes de escribir y para si encuentra uno.
- 19 titulares se publican agregados como «Persona física» (1.988 t en 28 apariciones): sin forma jurídica ni marcador de entidad (17), NIF de persona física (DNI/NIE) (2). La lista nominal está solo en `privado/personas_fisicas.csv`.
- Regla: entidad si el NIF es de persona jurídica, si el nombre lleva forma jurídica o un marcador de entidad (fundación, asociación, club, ayuntamiento, comunidad de montes, universidad…) o si está en `data/titulares_revisados.csv`; persona física en otro caso. Se aplica en las tres hojas, no solo en CANCELACIONES: dos compensaciones llevan un DNI y en TRASPASOS hay nombres de personas.
- `data/titulares_revisados.csv`: 22 nombres sin forma jurídica que he marcado como entidad por ser marcas o empresas reconocibles (Air France, Transavia, ASISA, Ferrovial…), propuestos en la tanda 8 y confirmados por el usuario el 2026-11-18. Si se quita una fila, ese titular pasa a «Persona física».
- Una fila de TRASPASOS tiene el cedente vacío; se publica como «(sin nombre en el registro)».

## 5. Roles

Regla (la promotora de un proyecto se identifica por clave de nombre igual al promotor del listado):

- **comprador**: compensa o cancela (con unidades de sus propios proyectos, de otros o de ambos) y no cede unidades de proyectos ajenos.
- **intermediario**: cede por traspaso unidades de proyectos que no promueve y no compensa ni cancela.
- **ambos**: compensa o cancela y además cede unidades de proyectos ajenos.
- **promotor**: solo cede unidades de sus propios proyectos (origen, no intermediario).
- **cedente**: solo cede unidades de proyectos que no están en el listado activo, así que no se sabe si es promotor o intermediario.
- **receptor**: solo recibe por traspaso y aún no ha retirado nada.

Recuento: ambos 1, cedente 1, comprador 659, intermediario 9, promotor 91, receptor 143.

**Compensan con sus propios proyectos.** 45 titulares compensan o cancelan con unidades de proyectos que ellos mismos promueven (9.926 t); 16 de ellos también con unidades de proyectos de otros (20.219 t). Propio = el promotor del proyecto tiene la misma clave de nombre que el titular: una filial con otro nombre cuenta como ajena (se juntarían solo desde un fichero de grupos revisado). Los 10 con más toneladas:

| Titular | Rol | t de proyectos propios | t de otros proyectos |
|---|---|---|---|
| ABANCA CORPORACIÓN BANCARIA, S.A. | comprador | 324 | 13.683 |
| ORANGE ESPAGNE, S.A.U. | comprador | 1.952 | 649 |
| CRUZ ROJA ESPAÑOLA | comprador | 1.147 | 788 |
| DISFRIMUR S.L, | comprador | 17 | 1.833 |
| PARADORES DE TURISMO DE ESPAÑA, S.M.E., S.A. | comprador | 128 | 928 |
| EUROFRED SA | comprador | 408 | 498 |
| CALZADOS HERGAR, S.A. | comprador | 685 | 0 |
| FERROVIAL CORPORACION, S.A. | comprador | 121 | 554 |
| CANON ESPAÑA, S.A.U. | comprador | 646 | 0 |
| MUTUALIDAD GENERAL DE LA ABOGACÍA | comprador | 250 | 359 |

Limitación: TRASPASOS solo lista lo que el receptor aún conserva («las unidades traspasadas que ya han sido compensadas, canceladas o anuladas no aparecerán en este listado»). Un intermediario cuyas unidades ya se usaron puede no aparecer como cedente: el rol se basa en lo vigente.

Casos dudosos (9), por motivo:

- **Cede unidades de proyectos que no están en el listado activo: no se puede saber si es su promotor o un intermediario** (5):
  - CLIMATETRADE, S.L. (ambos, 7.904 t, 2022-b046)
  - CARBON2NATURE S.A.U. (promotor, 6.420 t, 2024-b117, 2024-b164, 2025-b269)
  - GESTION FORESTAL Y DEL MEDIO AGRICOLA, S.L. (comprador, 746 t, 2024-b001)
  - CMVMC DE PÁRAMOS (cedente, 406 t, 2024-b071)
  - CMVMC DE PICOÑA (promotor, 281 t, 2023-b233)
- **Cede unidades de proyectos que no promueve (según el nombre del promotor) y no consta como receptor de ellos: intermediario cuyas unidades de entrada ya se usaron, o promotor con otra grafía** (4):
  - CLIMATETRADE, S.L. (ambos, 1.391 t, 2022-b192)
  - (sin nombre en el registro) (intermediario, 625 t, 2022-b213)
  - AITHER GROUP AG (intermediario, 527 t, 2024-b130)
  - CMVMC DE BIDUEDO E FIAIS (intermediario, 190 t, 2023-b157)

## 6. Conciliación: retiradas del listado vs. movimientos

Proyectos activos (1.377): retiradas 448.440 t; compensaciones + cancelaciones de esos proyectos 275.383 t; en todo el fichero 285.215 t, de las que 9.832 t son de proyectos que no están en el listado activo. Traspasos vigentes de proyectos activos: 176.142 t. BAJAS tiene 681 t retiradas.

Con la definición del enunciado (retiradas = compensaciones + cancelaciones): cuadran 1.177; con diferencia 200 (196 con más retiradas, 174.365 t; 4 con menos, −1.308 t). Con retiradas y sin ninguna compensación ni cancelación: 106. Con movimientos y 0 retiradas: 3.

| Diferencia (t) | Proyectos |
|---|---|
| < −1.000 | 1 |
| −1.000 a −101 | 1 |
| −100 a −1 | 2 |
| 0 | 1.177 |
| 1 a 100 | 57 |
| 101 a 1.000 | 102 |
| 1.001 a 10.000 | 35 |
| > 10.000 | 2 |

Hipótesis contrastadas, de una en una, sobre los mismos proyectos:

| | Hipótesis | Cuadran | No cuadran | Dif. neta restante (t) | Dif. absoluta restante (t) |
|---|---|---|---|---|---|
| H0 | retiradas = compensaciones + cancelaciones | 1.177 | 200 | 173.057 | 175.673 |
| H1 | H0 con solo movimientos de fecha ≤ corte del listado de proyectos | 1.176 | 201 | 174.092 | 176.626 |
| H2 | H0 + bolsa de garantía del proyecto | 1 | 1.376 | −32.657 | 320.753 |
| H3 | H0 + traspasos vigentes | 1.353 | 24 | −3.085 | 3.175 |
| H4 | H3 con solo movimientos de fecha ≤ corte | 1.361 | 16 | 249 | 3.013 |
| H5 | H4 − compensaciones y cancelaciones anuladas con fecha ≤ corte | 1.363 | 14 | 1.482 | 1.824 |
| H6 | H5 − compensaciones sin lote de retirada (código sin segmento «d») | 1.364 | 13 | 1.618 | 1.688 |

Lectura:

- **«Retiradas» incluye los traspasos.** Sumar los traspasos vigentes pasa de 1.177 a 1.353 proyectos que cuadran. En el registro, «retirar» es sacar unidades de la cuenta del proyecto, y eso ocurre al compensar, al cancelar y al traspasar. Los traspasos que acaban en compensación ya están en la hoja de compensaciones (el fichero los quita de la de traspasos), así que no hay doble cuenta.
- **El desfase de fechas importa poco por sí solo** (H1: 1.176 frente a 1.177), pero combinado con los traspasos sí (H4: 1.361).
- **La bolsa de garantía no explica nada** (H2: 1 proyecto). Descartada.
- **Anulaciones**: las compensaciones anuladas siguen en la hoja de compensaciones, pero no en las retiradas (H5: 1.363).
- **Compensación sin lote de retirada**: una compensación cuyo código no tiene segmento «d» no cuenta en las retiradas (H6: 1.364).

Residuos de la mejor hipótesis (H6), uno a uno. «Cuadraría si» indica qué cantidad observable explica el residuo exactamente; es una coincidencia aritmética, no una prueba:

| codigoPA | retiradas | modelo | residuo | cuadraría si | otras señales |
|---|---|---|---|---|---|
| 2023-b143 | 527 | 1 | 526 | + compensaciones posteriores al corte + traspasos posteriores al corte | compensaciones posteriores al corte, traspasos posteriores al corte |
| 2022-b092 | 2.407 | 2.007 | 400 | + compensaciones posteriores al corte | compensaciones posteriores al corte |
| 2022-b254 | 1.051 | 758 | 293 | + compensaciones posteriores al corte | compensaciones posteriores al corte, traspasos posteriores al corte |
| 2022-b181 | 2.622 | 2.472 | 150 | **sin explicación** | traspasos posteriores al corte |
| 2023-b226 | 1.863 | 1.788 | 75 | + compensaciones posteriores al corte | compensaciones posteriores al corte |
| 2024-b110 | 150 | 75 | 75 | + compensaciones posteriores al corte | compensaciones posteriores al corte |
| 2021-b206 | 1.790 | 1.727 | 63 | **sin explicación** | compensaciones posteriores al corte |
| 2024-b440 | 506 | 464 | 42 | + compensaciones posteriores al corte | compensaciones posteriores al corte |
| 2025-b154 | 34 | 68 | −34 | **sin explicación** |  |
| 2021-b003 | 135 | 113 | 22 | + compensaciones o cancelaciones anuladas (todas las fechas) | compensaciones o cancelaciones anuladas (todas las fechas) |
| 2021-b111 | 2.723 | 2.718 | 5 | + compensaciones posteriores al corte | compensaciones posteriores al corte, traspasos posteriores al corte |
| 2024-b420 | 271 | 269 | 2 | + compensaciones posteriores al corte | compensaciones posteriores al corte |
| 2020-b029 | 16 | 17 | −1 | − t declaradas ≠ unidades del rango del código | t declaradas ≠ unidades del rango del código |

Los 20 proyectos con mayor diferencia según la definición del enunciado:

| codigoPA | retiradas | compensadas | canceladas | diferencia | traspasos vigentes | de ellos ≤ corte | comp. tras el corte | anuladas | bolsa |
|---|---|---|---|---|---|---|---|---|---|
| 2024-b161 | 24.866 | 0 | 0 | 24.866 | 24.866 | 24.866 | 0 | 0 | 2.487 |
| 2024-b263 | 14.085 | 0 | 277 | 13.808 | 13.808 | 13.808 | 0 | 0 | 1.409 |
| 2021-b075 | 10.000 | 0 | 0 | 10.000 | 10.000 | 10.000 | 0 | 0 | 1.258 |
| 2022-b108 | 14.366 | 5.273 | 3.201 | 5.892 | 5.892 | 5.892 | 0 | 0 | 1.452 |
| 2024-b409 | 5.320 | 0 | 0 | 5.320 | 5.320 | 5.320 | 0 | 0 | 532 |
| 2024-b130 | 7.172 | 2.095 | 306 | 4.771 | 4.980 | 4.771 | 0 | 0 | 2.743 |
| 2025-b039 | 4.583 | 0 | 0 | 4.583 | 4.583 | 4.583 | 0 | 0 | 458 |
| 2024-b330 | 3.408 | 0 | 0 | 3.408 | 3.408 | 3.408 | 0 | 0 | 341 |
| 2022-b070 | 3.395 | 0 | 4 | 3.391 | 3.391 | 3.391 | 0 | 0 | 679 |
| 2023-b053 | 3.119 | 148 | 0 | 2.971 | 2.971 | 2.971 | 0 | 0 | 312 |
| 2024-b328 | 2.905 | 0 | 0 | 2.905 | 2.905 | 2.905 | 0 | 0 | 290 |
| 2024-b416 | 2.759 | 0 | 0 | 2.759 | 2.759 | 2.759 | 0 | 0 | 276 |
| 2024-b415 | 2.521 | 0 | 0 | 2.521 | 2.521 | 2.521 | 0 | 0 | 252 |
| 2022-b187 | 6.993 | 4.522 | 39 | 2.432 | 2.432 | 2.432 | 0 | 0 | 700 |
| 2024-b404 | 2.068 | 0 | 0 | 2.068 | 2.068 | 2.068 | 0 | 0 | 207 |
| 2025-b116 | 2.032 | 0 | 0 | 2.032 | 2.032 | 2.032 | 0 | 0 | 203 |
| 2025-b128 | 1.855 | 0 | 0 | 1.855 | 1.855 | 1.855 | 0 | 0 | 185 |
| 2025-b175 | 2.915 | 1.095 | 0 | 1.820 | 1.820 | 1.820 | 0 | 0 | 291 |
| 2023-b309 | 1.768 | 37 | 0 | 1.731 | 1.731 | 1.731 | 0 | 0 | 177 |
| 2024-b024 | 2.905 | 1.193 | 0 | 1.712 | 1.712 | 1.712 | 0 | 0 | 264 |

## 7. Lo que no he podido resolver

- **26 códigos de proyecto no localizados** (25.397 t en movimientos). 3 tienen movimientos posteriores al corte; el resto, no. Sin un listado de proyectos posterior, o una tabla de recodificaciones, no sé a qué proyecto pertenecen. Quedan como «no localizado».
- **13 proyectos no cuadran** con la mejor hipótesis; 3 sin ninguna explicación aritmética: 2021-b206, 2022-b181, 2025-b154. No he forzado el cuadre.
- **Los traspasos consumidos no se ven.** Se sabe que existieron (la retirada los cuenta), pero no quién los cedió; por eso la red cedente → receptor y los roles se basan solo en lo vigente.
- **Alias y grupos**: 16 alias pendientes de tu decisión, 1 clave con dos NIF (cosuenda energia 2) y el fichero de grupos vacío. Los totales por titular cambiarán cuando se revisen.
