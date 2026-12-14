# Material propio

Dejá tus archivos en estas carpetas con estos nombres y volvé a armar el juego (`python3 desarrollo/build.py`).
Lo que no esté, se reemplaza con lo de siempre: los dibujos actuales, los sonidos sintetizados y la voz del navegador.

## ilustraciones/  (.webp, .png o .jpg)
| archivo | dónde se ve |
|---|---|
| `paso-1` | inicio, tarjeta 1 «Mostrá» (mano levantada con las cartas) |
| `paso-2` | inicio, tarjeta 2 «Agarrá» (pellizco sobre una carta) |
| `paso-3` | inicio, tarjeta 3 «Tirá» (mano empujando hacia la mesa) |
| `rival` | retrato del rival cuando jugás contra la computadora (ocupa el lugar del video, proporción 16:9) |

Las de los pasos se muestran a 72 px de alto (a 46 px en pantallas bajas): conviene un fondo transparente, unos 300 px de alto.

## sonidos/  (.mp3, .ogg, .wav o .m4a)
| archivo | cuándo suena |
|---|---|
| `carta` | una carta cae sobre el paño (se ajusta el volumen según la fuerza del tiro) |
| `levantar` | agarrás una carta o pasás el dedo por una |
| `mezcla` | se mezcla el mazo (suena tres veces) |
| `lapiz` | se anotan puntos en la hoja |

Sonidos cortos y secos (menos de medio segundo; la mezcla, hasta 1 s), sin silencio al principio.

## voz/  (.mp3, .ogg, .wav o .m4a) — la voz del rival
| archivo | frase |
|---|---|
| `truco` | ¡Truco! |
| `retruco` | ¡Quiero retruco! |
| `vale4` | ¡Quiero vale cuatro! |
| `envido` | Envido |
| `real` | Real envido |
| `falta` | ¡Falta envido! |
| `quiero` | ¡Quiero! |
| `noquiero` | No quiero |
| `mazo` | Me voy al mazo |
| `buenas` | Son buenas |
| `flor` | ¡Flor! |

Si hay grabación de un canto, se usa siempre esa; las frases con números («Tengo veintisiete») las sigue diciendo la voz del navegador.
