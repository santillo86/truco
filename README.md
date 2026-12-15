# Truco con las manos

Truco argentino que se juega con las manos frente a la webcam: con una mano sostenés tus cartas y con la otra las agarrás y las tirás a la mesa. Los cantos (truco, envido, quiero…) se dicen en voz alta.

**Jugar:** https://santillo86.github.io/truco/

Funciona en Chrome o Edge, en computadora. Pide permiso para usar la cámara y el micrófono. La imagen de la cámara se procesa en tu computadora y no se sube a ningún lado.

## Modos
- **Contra la computadora:** cinco niveles (principiante a maestro) y seis estilos (conservador, mentiroso, calculador, agresivo, impredecible y adaptativo). Calcula probabilidades, miente cuando le conviene y va aprendiendo cómo jugás. Nunca ve tus cartas. Panel de diagnóstico con Shift + D.
- **Desde el celular:** si abrís el link en un teléfono, se juega sin gestos: tus 3 cartas abajo, tocás una y se tira. Con un amigo se ven y se escuchan (cámara y micrófono), y podés cantar en voz alta.
- **De a 4 con la compu:** vos y tu compañero contra dos computadoras, con señas.
- **Con un amigo:** creás una sala y le mandás el link. Cada uno juega desde su computadora y se ven y se escuchan. Las cartas de cada uno quedan en su navegador.
- **Practicar:** tus cartas y la mesa, sin rival ni reloj, para aprender el gesto.
- **Sin cámara:** también se puede jugar arrastrando las cartas con el mouse o con el dedo.

### Jugar con un amigo
1. Abrí el link del juego, tocá **Con un amigo** y activá la cámara.
2. Tocá **Copiar** y mandale el link de la sala (…/truco/?sala=K7Q2).
3. Tu amigo lo abre en Chrome y toca **Unirme a la partida**. Cuando se conecta, empieza.

Si no se conectan: algunas redes de oficina o de celular bloquean las conexiones directas. El juego prueba entonces un servidor de respaldo público; si igual no anda, conviene probar con el wifi de casa. Con auriculares, el micrófono no toma los cantos del otro por los parlantes.

## Reglas que conviene saber
- **Mostrar el envido:** el que gana el envido lo cobra recién al terminar la mano, mostrando las cartas de su tanto. Las que ya jugó cuentan como mostradas; las que le quedan tiene que tirarlas a la mesa boca arriba en 10 segundos (en el celular, tocándolas). Si no las muestra a tiempo, los puntos van al otro. La compu muestra sola. Si con el envido se gana la partida, la mano termina ahí y se muestra. (De a 4, por ahora, se anota como antes.)
- **Son buenas:** con más tantos que el otro no se puede decir «son buenas»; con menos, solo eso.

## Proyecto
- `index.html`: el juego completo en un solo archivo (trae la mesa y las cartas adentro).
- `desarrollo/`: el código por partes.
  - `core.js`: el gesto y la voz.
  - `engine.js`: las reglas de a 2.
  - `ia.js`: la inteligencia de la compu (probabilidades, apuestas, faroles, perfil del jugador).
  - `engine4.js` y `mesa4.js`: la mesa de a 4.
  - `sim.cjs`: simulador sin interfaz para enfrentar compus (`node desarrollo/sim.cjs 1000 30 experto:calculador avanzado`).
  - `app.module.js`: la escena 3D y la partida.
  - `net.js`: el multijugador.
  - `extras.js`: práctica, grabación, opciones e historial.
- `assets/`: la mesa, el dorso, las cartas y las carpetas para material propio (ver `assets/LEEME-material.md`).

Para volver a armar `index.html` después de un cambio: `python3 desarrollo/build.py`.
Las pruebas de reglas y gestos se corren con `node --test desarrollo/`.

## Créditos y derechos
Diseño y dirección: Santiago Llorens. Reconocimiento de manos: MediaPipe (Google). 3D: three.js. Conexión entre jugadores: PeerJS.
Las cartas son de la baraja española Heraclio Fournier Nº 1 y se usan para una prueba personal, sin fines comerciales. Las marcas y los diseños son de sus dueños.
