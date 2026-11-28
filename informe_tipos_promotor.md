# Tipo de promotor: recuento y casos dudosos

Generado por `scripts/prep.py` con el listado de proyectos a 30/09/2026 y las reglas de `data/tipos_promotor.csv`. No se publica: es para revisar las reglas.

Cada promotor recibe el tipo de la primera regla que coincide con su nombre (en mayúsculas, sin tildes ni puntuación). Lo que no coincide con ninguna regla va a «Otros»: no se adivina.

## Recuento

| Tipo | Promotores | Proyectos |
|---|---|---|
| Comunidad de montes | 203 | 418 |
| Ayuntamiento | 32 | 43 |
| Empresa | 141 | 732 |
| Fundación o asociación | 17 | 37 |
| Intermediario | 0 | 0 |
| Otros | 67 | 147 |
| **Total** | **460** | **1377** |

## Casos dudosos

**Coinciden con reglas de dos tipos** (0): ninguno.

**Reglas de caso concreto** (un solo nombre, por una errata del registro):
- ATUNTAMIENTO DE EJEA DE LOS CABALLEROS → Ayuntamiento: caso concreto: errata del registro («Atuntamiento»)
- KODAMA SPIRITS.L. → Empresa: caso concreto: en el registro la forma jurídica va pegada al nombre («SPIRITS.L.»)

**Empresas públicas o municipales** (cuentan como «Empresa» por su forma jurídica):
- EMPRESA MUNICIPAL DE AGUA Y SANEAMIENTO DE MURCIA, S.A. (EMUASA)
- NAVANTIA, S.A., S.M.E.
- PARADORES DE TURISMO DE ESPAÑA SME, S.A.

**En «Otros», entidades públicas o sin ánimo de lucro cuyo nombre no lleva una palabra de las reglas** (juntas vecinales, organismos, cajas…). ¿Ayuntamiento, fundación o asociación? Hace falta una regla explícita:
- CAJA RURAL DE ZAMORA
- CONFEDERACIÓN HIDROGRÁFICA DEL DUERO
- CORPORACIÓN PÚBLICA EMPRESARIAL DE NAVARRA (CPEN)
- CRUZ ROJA ESPAÑOLA
- JUNTA GESTORA MONTE BRAÑA DE RELLOSO
- JUNTA GESTORA MONTE BUSTIELLO DE AYONES
- JUNTA VECINAL DE LERMILLA
- JUNTA VECINAL DE MASA
- JUNTA VECINAL DE QUINTANILLA SOBRESIERRA
- JUNTA VECINAL HINOJAL DE RIOPISUERGA
- MUTUALIDAD GENERAL DE LA ABOGACÍA
- SERV. PROVINCIAL DE LEÓN. CONSEJERÍA DE FOMENTO Y MEDIO AMBIENTE. JUNTA DE CASTILLA Y LEÓN

**En «Otros», montes que no son comunidades de montes vecinales por su nombre** (juntas gestoras, comunidades de terrenos…):
- COMUNIDAD DE TERRENOS DE NAVAHORNILLO, POLVOROSO Y CORRAL DE MANANTONA DE NAVACEPEDA DE TORMES
- MONTE DEL MARQUÉS

**Resto de «Otros»** (53): personas físicas y entidades cuyo nombre no lleva forma jurídica (p. ej. una marca sin «S.A.»). Se dejan en «Otros» aunque sean empresas conocidas:
- ADRIÁN GOMEZ DÍAZ
- ALQUIBER
- ÁNGEL HERMIDA LAGE
- ANTONIO MÉNDEZ OUVIAÑA
- ARAGONESA DE SERVICIOS TELEMÁTICOS
- BALENCIAGA
- BANCO SANTANDER
- CARBON PROOF
- CARLOS ÁLVAREZ DÍAZ
- CÉSAR CORCHÓN LÓPEZ
- D. JOSE MANUEL DIAZ FERNANDEZ
- DANIEL COLADO GONZÁLEZ
- EL CORTE INGLÉS
- EMILIO BENITO LÁZARO
- ENCE ENERGÍA Y CELULOSA
- ENRIQUE SIERRA MARTÍN
- GREEN MINE
- ISOLINA GAYO GAYO
- JAVIER HERMIDA LAGE
- JESÚS BARTOLOMÉ VELILLA
- JOSÉ ANDRÉS VIDAL OROL
- JOSÉ ANTONIO CAMPOS GÓMEZ
- JOSE ANTONIO SANCHEZ VIZCAÍNO
- JOSÉ GABRIEL MARTÍNEZ PAÑOS
- JOSÉ LUIS GARCÍA RODRÍGUEZ
- JOSÉ MANUEL MOSCOSO SÁNCHEZ
- JOSÉ MARÍA LAVANDEIRA SANCHEZ
- JOSÉ MONTAÑA PASTUR
- JOSÉ RAMÓN FERNÁNDEZ ÁLVAREZ
- JOSÉ RICARDO FERNÁNDEZ BESTEIRO
- JOSEFA ÁLVAREZ FERNÁNDEZ
- JUAN ANTONIO GARCÍA LÓPEZ
- JUAN BENITO LÁZARO
- JUANA CONCEPCIÓN DE PEDRO LÁZARO
- JUDIT MARÍA CARBALLÉS
- JULIÁN SILVA GOTI
- LUIS EDUARDO MULET SAR
- MANUEL ÁNGEL JOVE LOSADA
- MANUEL FERNANDEZ CARBALLEDO
- MANUEL GAREA GARCÍA-MALVAR
- MANUEL SAAVEDRA LÓPEZ
- MARÍA ADELA RODRÍGUEZ SEIJAS
- MARÍA ÁNGELES PÉREZ DÍAZ
- MARÍA DE LAS MERCEDES ÁBALOS ATIENZA
- MARÍA DEL CARMEN GARCÍA LÓPEZ
- MARÍA JESUSA NODAR SOUTO
- MARTA GARCÍA RODRÍGUEZ
- Mª PURIFICACIÓN ASTONDOA OCHOA DE ECHAGUEN
- OKLIMA
- RAMÓN BERMÚDEZ DE CASTRO OLAVIDE
- SOMOS EXPERIENCIES
- VICENTE CANO FREIJOMIL
- VICENTE MAQUEDA TELLO

**Intermediario.** El nombre no dice si un promotor actúa como intermediario, así que no hay reglas por patrón; solo se asigna con una fila de nombre exacto en `tipos_promotor.csv`. Hoy no hay ninguna.
Candidatos según el listado de movimientos (05/11/2026): titulares con rol «intermediario» o «ambos» cuyo nombre coincide exactamente con un promotor:
- Oklima (rol intermediario: 7334 t recibidas por traspaso que aún conserva, 166 t cedidas). Para marcarlo: `intermediario,^OKLIMA$,revisado a mano`

## Reglas

| Tipo | Patrón | Descripción | Promotores |
|---|---|---|---|
| Comunidad de montes | `\bC ?M ?V ?M ?C\b` | siglas CMVMC, también con puntos (C.M.V.M.C.) | 142 |
| Comunidad de montes | `\bM ?V ?M ?C\b` | siglas MVMC (monte vecinal en mano común) | 1 |
| Comunidad de montes | `\bCOMUNIDADE? D[EO]S? MONTES\b` | «comunidad de montes», «comunidade de montes», «comunidade dos montes» | 56 |
| Comunidad de montes | `\bMONTES? VECINA(L\|IS\|LES)\b` | «monte vecinal», «montes veciñais», «montes vecinales» | 2 |
| Comunidad de montes | `\bMANO? COMUN\b` | «en mano común», «en man común» | 0 |
| Comunidad de montes | `^CMA MONTES ABERTAIS\b\|\bMONTES? ABERTA(L\|IS)\b` | montes abertais (CMA, «monte abertal») | 2 |
| Ayuntamiento | `^(EXCMO \|ILMO )?(AYUNTAMIENTO\|AYTO\|CONCELLO\|AJUNTAMENT\|UDALA)\b` | empieza por «Ayuntamiento», «Ayto.», «Concello», «Ajuntament» o «Udala» | 31 |
| Ayuntamiento | `^ATUNTAMIENTO DE EJEA DE LOS CABALLEROS$` | caso concreto: errata del registro («Atuntamiento») | 1 |
| Fundación o asociación | `\bFUNDACI(ON\|O)\b\|\bFUNDAZIOA\b` | «fundación», «fundació», «fundazioa» | 13 |
| Fundación o asociación | `\bASOCIACI(ON\|O)\b\|\bASSOCIACIO\b` | «asociación», «associació» | 4 |
| Empresa | `\b(SL\|SLU\|SLL\|SLNE\|SA\|SAU\|SAL\|SCOOP\|SCL\|SAT)\b` | forma jurídica abreviada: SL, SLU, SA, SAU, S. Coop., SAT… | 133 |
| Empresa | `\bS (L\|A)( U)?\b` | forma jurídica con espacios: «S. L.», «S. A. U.» | 0 |
| Empresa | `\bS COOP\b\|\bSOCIEDAD (LIMITADA\|ANONIMA\|COOPERATIVA\|COOP)\b` | forma jurídica escrita: «sociedad limitada», «sociedad coop.» | 3 |
| Empresa | `\bCB\b\|\bC B\b\|\bCOMUNIDAD DE BIENES\b` | comunidad de bienes (C.B.) | 3 |
| Empresa | `\bBV\b\|\bGMBH\b\|\bLTD\b\|\bSRL\b\|\bSPA\b\|\bSAS\b` | formas jurídicas extranjeras: B.V., GmbH, Ltd., S.r.l., S.p.A., SAS | 1 |
| Empresa | `^KODAMA SPIRITSL$` | caso concreto: en el registro la forma jurídica va pegada al nombre («SPIRITS.L.») | 1 |
