/* ==========================================================================
   MODO CELULAR — la misma página, cuando se abre desde un teléfono (o con ?celular en el link).
   Sin gestos: tus 3 cartas grandes abajo, se tiran tocándolas. La cámara es solo para verse con tu amigo
   (no se carga el reconocimiento de manos) y el micrófono sirve para hablar y para cantar en voz alta.
   ========================================================================== */
const Phone = {
  on: IS_PHONE, ids: '', playable: null, flying: null, stream: null,
  init() {
    if (!this.on) return;
    document.body.classList.add('phone');
    // textos del inicio pensados para el teléfono
    $('lead').textContent = INVITE ? 'Te invitaron a una partida de truco. Activá la cámara y el micrófono para verse y hablar.'
      : 'Tocá tus cartas para tirarlas y cantá con los botones o en voz alta. Con un amigo, se ven y se escuchan.';
    $('eyebrow').textContent = 'Truco argentino · en el celular';
    const pv = document.querySelector('.privacy span');
    if (pv) pv.textContent = 'Con un amigo, tu video y tu voz van directo a su teléfono o compu, sin pasar por ningún servidor. Para cantar en voz alta se usa el reconocimiento de voz del navegador.';
    $('startLabel').textContent = INVITE ? 'Unirme a la partida' : +settings.jugadores === 4 ? 'De a 4 con la compu' : 'Contra la computadora';
    $('startBtn').onclick = () => this.begin(INVITE ? 'guest' : 'bot');
    $('friendBtn').onclick = () => this.begin('host');
    // tu mano: tres cartas grandes
    const hand = document.createElement('div'); hand.id = 'phoneHand'; hand.setAttribute('aria-label', 'Tus cartas');
    document.body.appendChild(hand); this.hand = hand;
    const bar = document.createElement('div'); bar.id = 'phoneTime'; bar.innerHTML = '<i></i>'; document.body.appendChild(bar);
    const score = document.createElement('div'); score.id = 'phoneScore'; document.body.appendChild(score); this.score = score;
    const turnRow = document.createElement('div'); turnRow.id = 'phoneTurn';
    turnRow.innerHTML = '<b></b><span class="r"><span class="tag" hidden>Sos mano</span><span class="t"></span><button aria-label="Pausar"><svg viewBox="0 0 10 10"><rect x="1.6" y="0.8" width="2.2" height="8.4" rx="0.8"/><rect x="6.2" y="0.8" width="2.2" height="8.4" rx="0.8"/></svg></button></span>';
    turnRow.querySelector('button').onclick = () => $('pauseBtn').click();
    document.body.appendChild(turnRow); this.turnRow = turnRow;
    const remote = document.createElement('video'); remote.id = 'phoneRemote'; remote.muted = true; remote.playsInline = true; remote.setAttribute('playsinline', ''); document.body.appendChild(remote); this.remote = remote;
    const self = document.createElement('video'); self.id = 'selfView'; self.muted = true; self.playsInline = true; self.setAttribute('playsinline', ''); document.body.appendChild(self); this.self = self;
    const turn = document.createElement('div'); turn.id = 'phoneRotate'; turn.className = 'overlay';
    turn.innerHTML = '<div class="box"><h2>Poné el teléfono vertical</h2><p>En el celular el truco se juega con el teléfono parado.</p></div>';
    document.body.appendChild(turn);
    // invitar: en el teléfono, el botón abre el menú de compartir (WhatsApp, etc.)
    if (navigator.share) {
      const lc = $('lobbyCopy'); lc.textContent = 'Compartir';
      lc.onclick = async () => { try { await navigator.share({ title: 'Truco', text: '¿Jugamos un truco? Entrá a este link:', url: $('lobbyLink').value }); } catch {} };
    }
    hand.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) this.tap(b.dataset.id, b); });
    window.addEventListener('resize', () => View.layout());
  },
  // empezar sin reconocimiento de manos: cámara solo para tu amigo, micrófono para hablar y cantar
  async begin(mode) {
    const status = $('introStatus'), btns = ['startBtn', 'friendBtn'].map($); btns.forEach((b) => (b.disabled = true)); status.className = '';
    Sound.init(); Sound.ctx?.resume();
    if ((mode === 'host' || mode === 'guest') && !video.srcObject && navigator.mediaDevices?.getUserMedia) {
      status.textContent = 'Pidiendo permiso para la cámara…';
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
        video.srcObject = this.stream; await video.play().catch(() => {});
        this.self.srcObject = this.stream; this.self.play().catch(() => {}); document.body.classList.add('withSelf');
      } catch (e) { console.warn(e); UI.hint('Sin cámara: tu amigo no te va a ver, pero se pueden escuchar.', 4500); }
    }
    status.textContent = '';
    btns.forEach((b) => (b.disabled = false));
    UI.started = true; $('intro').classList.add('hidden'); document.body.classList.add('started');
    Mouse.last = performance.now();
    if (settings.voiceAuto && !Voice.on) Voice.start();
    this.keepAwake();
    proceed(mode);
    this.render(true);
  },
  // que la pantalla no se apague en medio de la partida
  async keepAwake() {
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch {}
    if (!this.awakeHooked) { this.awakeHooked = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && UI.started) this.keepAwake(); }); }
  },
  tap(id, btn) {
    if (this.flying) return;
    if (Director.paused) { UI.hint('La partida está en pausa.', 1600); return; }
    if (!this.canPlay()) {
      btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope');
      const g = game, why = g.declare ? 'Ahora se dicen los tantos.' : g.pending.length ? 'Primero hay que responder el canto.' : g.handOver ? 'La mano ya terminó.' : 'Esperá tu turno.';
      UI.hint(why, 1600); return;
    }
    // la carta sube y se va a la mesa (la de 3D sale desde tu mano, abajo)
    this.flying = id; btn.classList.add('go');
    setTimeout(() => {
      Director.tryPlay(id, { x: 0, z: -0.9 }, 'lanzamiento');
      this.flying = null; this.render(true);
    }, 170);
  },
  canPlay() { return UI.started && !Director.paused && !Director.rivalBusy && !(Mesa4.on && Mesa4.busy) && game.canPlay('yo') && !Shuffle.anim && !Turn.dealing(); },
  // tus cartas: se redibujan cuando cambian; se apagan si no es tu turno
  render(force = false) {
    if (!this.on || !UI.started) return;
    const inHand = rig.cards.filter((c) => ['mano', 'mesa'].includes(c.mode) && game.hands.yo.some((h) => h.id === c.id));
    const defs = game.hands.yo.filter((h) => inHand.some((c) => c.id === h.id) || this.flying === h.id);
    const key = defs.map((d) => d.id).join(',');
    if (force || key !== this.ids) {
      this.ids = key;
      this.hand.innerHTML = defs.map((d, i) => `<button data-id="${d.id}" style="--i:${i};--n:${defs.length}" aria-label="${cardName(d)}"><img src="${cardURL(d)}" alt="${cardName(d)}" draggable="false"></button>`).join('');
    }
    const can = this.canPlay();
    if (can !== this.playable) { this.playable = can; this.hand.classList.toggle('wait', !can); }
    // barra del tiempo de turno
    const tb = $('phoneTime'); const mine = Turn.who === 'yo';
    tb.classList.toggle('on', !!Turn.who); tb.classList.toggle('mine', mine); tb.classList.toggle('low', mine && Turn.left <= 10);
    tb.firstChild.style.width = `${Math.max(0, Math.min(1, Turn.left / (settings.turnSeconds || 60))) * 100}%`;
    // de quién es el turno (el mismo texto que el reloj de la compu) y los puntos
    const tr = this.turnRow, who = $('turnWho').textContent, time = Turn.who ? $('turnTime').textContent : '';
    if (tr._w !== who + time + Turn.who + game.mano) {
      tr._w = who + time + Turn.who + game.mano;
      tr.querySelector('b').textContent = who; tr.querySelector('.t').textContent = time; tr.classList.toggle('mine', mine);
      const tag = tr.querySelector('.tag'); tag.hidden = game.mano !== 'yo' || !!game.bazas?.length; 
    }
    const sc = `${game.scores.yo}-${game.scores.rival}`;
    if (this.score._s !== sc) { this.score._s = sc; this.score.innerHTML = `Nos <b>${game.scores.yo}</b><span class="sep"></span>Ellos <b>${game.scores.rival}</b>`; }
  },
  tick() {
    if (!this.on) return;
    // tus cartas se ven abajo (en grande): las de 3D solo aparecen cuando vuelan a la mesa
    for (const c of rig.cards) {
      if (c.mode === 'mano' || c.mode === 'mesa') c.root.visible = false;
      else if (c.mode === 'vuelo' || c.mode === 'jugada' || c.mode === 'espera') c.root.visible = true;
    }
    const net = !!Net.role;
    if (net !== PHONE_MODE.net || Mesa4.on !== PHONE_MODE.four) { PHONE_MODE.net = net; PHONE_MODE.four = Mesa4.on; document.body.classList.toggle('net', net); View.layout(); }
    // el video de tu amigo, arriba (el sonido sale por el video original, este va en silencio)
    const src = Net.remoteVideo?.srcObject || null;
    if (this.remote.srcObject !== src) { this.remote.srcObject = src; if (src) this.remote.play().catch(() => {}); }
    document.body.classList.toggle('hasRemote', !!src);
    this.render();
  },
};
