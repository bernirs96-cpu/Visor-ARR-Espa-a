# Candidatas a grupo (solo para revisión; no se publica)

Este archivo no lo lee `prep.py`, no va a `dist/` y no activa ninguna agrupación. Lo único que agrupa el visor es lo que esté en `data/grupos.csv`.

**Cómo se ha hecho.** Se han buscado sociedades del listado de proyectos (corte 30/09/2026) con la misma palabra distintiva en el nombre. Solo se han mirado nombres con forma jurídica (S.L., S.A., fundación…). Quedan fuera las personas físicas, las comunidades de montes y los ayuntamientos. Que dos nombres se parezcan no prueba que sean del mismo grupo: cada caso necesita una fuente antes de pasar a `grupos.csv`.

Cifras: proyectos · t previstas · t cedibles con saldo.

## Candidatas por denominación

| Palabra | Sociedades en el listado | Nota |
|---|---|---|
| ENCE | ENCE TERRA, S.A.U (13 · 95.193 · 11.557)<br>ENCE ENERGÍA Y CELULOSA (2 · 7.151 · 0) | Mismo nombre comercial. «ENCE ENERGÍA Y CELULOSA» figura sin forma jurídica. |
| INTERXION | DIGITAL REALTY - INTERXION ESPAÑA SLU (1 · 9.211 · 1.675)<br>INTERXION ESPAÑA S.L.U. (1 · 570 · 0) | Puede ser la misma sociedad escrita de dos formas. Si es así, no sería un grupo sino un nombre duplicado en el registro. |
| ALQUIBER | ALQUIBER QUALITY, S.A. (2 · 1.109 · 0)<br>ALQUIBER (1 · 2.872 · 0) | «ALQUIBER» figura sin forma jurídica. |
| REPSOL | REPSOL IMPACTO SOCIAL SL (19 · 112.400 · 572)<br>FUNDACIÓN REPSOL (5 · 11.395 · 0) | REPSOL IMPACTO SOCIAL ya está en `grupos.csv`, como «desarrollado_para» de Grupo Sylvestris. FUNDACIÓN REPSOL no se ha añadido, por tu indicación. |

## Coincidencias descartadas

Comparten una palabra genérica, no un nombre comercial:

- BOSQUES: Bosques Sostenibles; Bosques y Movilidad; Bosques y Ríos.
- CO2: CO2 Asturgreen; CO2 Revolution; Sostenible CO2 Balance.
- NATURAL: Crece Conservación del Patrimonio Natural; Forestain Natural Capital; Gas Natural Comercializadora.
- CAPITAL: Forestain Natural Capital; IBS Capital Inversión.
- MEDIO: FCC Medio Ambiente; Gestión Forestal y del Medio Agrícola.
- MADERAS: Maderas Míguez de Burela; Maderas Villapol.

## Sin candidata

- **Smartree**: en el listado solo hay una sociedad, SMARTREE DESARROLLOS 1, S.L.U (56 · 771.300 · 139.988). No hay nada que agrupar.
- **REDEIA**: una sola sociedad, REDEIA CORPORACIÓN, S.A. (9 · 32.712 · 2.109).
- **Naturgy**: NATURGY ENERGY GROUP, S.A. (2 · 1.599 · 0) y GAS NATURAL COMERCIALIZADORA, S.A. (1 · 2.222 · 404). Sus nombres no comparten ninguna palabra, así que no salen como candidatas por denominación. Si pertenecen al mismo grupo, eso habría que acreditarlo con una fuente; el nombre no basta.

## Para activar un grupo

Añade una fila por sociedad a `data/grupos.csv`, con el nombre tal como figura en el MITECO:

`grupo, sociedad_registral, relacion (propia | desarrollado_para), criterio, fuente`

Después regenera con `scripts/prep.py`.
