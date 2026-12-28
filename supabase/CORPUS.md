# Corpus del buscador

Para que el buscador entienda cómo se pregunta en educación municipal.

## Qué hay
1. Dictámenes: Contraloría y Dirección del Trabajo, con sus materias. Normas: Ley Chile.
2. Equivalencias (`equivalencias`): palabra escrita y lo que además se busca.
3. Búsquedas (`busquedas`): texto, veces y resultados por día, sin persona. Se borran al año.

## Ciclo de mejora (una vez al mes)
1. En Estado del sistema, mirar "Sin resultados" y "Más buscadas".
2. Proponer equivalencias para lo que no encuentra.
3. Medir antes de agregar: cuántos dictámenes da la palabra sola y con la equivalencia.
4. Agregar: `insert into public.equivalencias (palabra, expresion) values ('x', 'x | y');`

## Medición inicial (28 dic 2026, palabra sola y con equivalencia)
| Palabra | Sola | Con equivalencia |
|---|---|---|
| suplencia | 325 | 2.811 |
| reemplazo | 2.624 | 2.811 |
| perfeccionamiento | 1.101 | 2.070 |
| enfermedad | 843 | 2.307 |
| extra | 181 | 2.358 |
| daem | 132 | 513 |
| paradocente | 67 | 544 |
| párvulo | 208 | 611 |

Descartadas por traer ruido: jubilación con retiro, traslado con destinación.

## Lo que sigue
- Juntar un mes de búsquedas reales antes de agregar más.
- Con esas búsquedas, pedir a Claude (dentro del tope) propuestas de equivalencias para revisar a mano.
- Preguntas frecuentes del DAEM con sus dictámenes recomendados.
- Vigilar el espacio: la base está en 416 de 500 MB.
