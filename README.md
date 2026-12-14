# Truco con las manos

Truco argentino que se juega con las manos frente a la webcam: con una mano sostenés tus cartas y con la otra las agarrás y las tirás a la mesa. Los cantos (truco, envido, quiero…) se dicen en voz alta.

**Jugar:** https://santillo86.github.io/truco/

Funciona en Chrome o Edge, en computadora. Pide permiso para usar la cámara y el micrófono. La imagen de la cámara se procesa en tu computadora y no se sube a ningún lado.

## Modos
- **Contra la computadora:** con tres niveles (fácil, normal y difícil). A veces miente.
- **Con un amigo:** creás una sala y le mandás el link. Cada uno juega desde su computadora y se ven y se escuchan. Las cartas de cada uno quedan en su navegador.
- **Practicar:** tus cartas y la mesa, sin rival ni reloj, para aprender el gesto.
- **Sin cámara:** también se puede jugar arrastrando las cartas con el mouse o con el dedo.

### Jugar con un amigo
1. Abrí el link del juego, tocá **Con un amigo** y activá la cámara.
2. Tocá **Copiar** y mandale el link de la sala (…/truco/?sala=K7Q2).
3. Tu amigo lo abre en Chrome y toca **Unirme a la partida**. Cuando se conecta, empieza.

Si no se conectan: algunas redes de oficina o de celular bloquean las conexiones directas, así que conviene probar con el wifi de casa. Con auriculares, el micrófono no toma los cantos del otro por los parlantes.

## Proyecto
- `index.html`: el juego completo en un solo archivo (trae la mesa y las cartas adentro).
- `desarrollo/`: el código por partes.
  - `core.js`: el gesto y la voz.
  - `engine.js`: las reglas y el rival.
  - `app.module.js`: la escena 3D y la partida.
  - `net.js`: el multijugador.
  - `extras.js`: práctica, grabación, opciones e historial.
- `assets/`: la mesa, el dorso, las cartas y las carpetas para material propio (ver `assets/LEEME-material.md`).

Para volver a armar `index.html` después de un cambio: `python3 desarrollo/build.py`.
Las pruebas de reglas y gestos se corren con `node --test desarrollo/`.

## Créditos y derechos
Diseño y dirección: Santiago Llorens. Reconocimiento de manos: MediaPipe (Google). 3D: three.js. Conexión entre jugadores: PeerJS.
Las cartas son de la baraja española Heraclio Fournier Nº 1 y se usan para una prueba personal, sin fines comerciales. Las marcas y los diseños son de sus dueños.
