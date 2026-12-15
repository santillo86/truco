/* ==========================================================================
   MODO CELULAR — la misma página, cuando se abre desde un teléfono (o con ?celular en el link).
   Sin gestos: la mesa ocupa toda la pantalla; arriba, el lugar del rival (su cámara o la compu);
   abajo, sobre el paño, qué te toca, tus 3 cartas (se tiran tocándolas) y los cantos.
   La cámara es solo para verse con tu amigo y el micrófono sirve para hablar y para cantar en voz alta.
   ========================================================================== */
const PAUSE_SVG = '<svg viewBox="0 0 10 10"><rect x="1.6" y="0.8" width="2.2" height="8.4" rx="0.8"/><rect x="6.2" y="0.8" width="2.2" height="8.4" rx="0.8"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 10 10"><path d="M2.5 1.2 L8.6 5 L2.5 8.8 Z"/></svg>';
const Phone = {
  on: IS_PHONE, ids: '', playable: null, flying: null, stream: null, cls: '', vt: undefined,
  init() {
    if (!this.on) return;
    document.body.classList.add('phone');
    this.insets();
    // textos del inicio pensados para el teléfono
    $('lead').textContent = INVITE ? 'Te invitaron a una partida de truco. Activá la cámara y el micrófono para verse y hablar.'
      : 'Tocá tus cartas para tirarlas y cantá con los botones o en voz alta. Con un amigo, se ven y se escuchan.';
    $('eyebrow').textContent = 'Truco argentino · en el celular';
    const pv = document.querySelector('.privacy span');
    if (pv) pv.textContent = 'Con un amigo, tu video y tu voz van directo a su teléfono o compu, sin pasar por ningún servidor. Para cantar en voz alta se usa el reconocimiento de voz del navegador.';
    $('startLabel').textContent = INVITE ? 'Unirme a la partida' : +settings.jugadores === 4 ? 'De a 4 con la compu' : 'Contra la computadora';
    $('startBtn').onclick = () => this.begin(INVITE ? 'guest' : 'bot');
    $('friendBtn').onclick = () => this.begin('host');
    // las opciones, plegadas en una línea que dice cómo está todo (así el inicio entra en la pantalla)
    const opts = $('opts'), tg = document.createElement('button');
    tg.id = 'optsToggle'; tg.type = 'button'; tg.setAttribute('aria-expanded', 'false'); tg.setAttribute('aria-controls', 'opts');
    tg.innerHTML = 'Opciones<span></span><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
    opts.before(tg);
    tg.onclick = () => { const o = !opts.classList.contains('open'); opts.classList.toggle('open', o); tg.setAttribute('aria-expanded', String(o)); };
    opts.addEventListener('click', () => setTimeout(() => this.optsSummary(), 0));
    this.optsSummary();
    // el paño sigue hasta abajo de la pantalla
    const ext = document.createElement('img'); ext.id = 'tableExt'; ext.alt = ''; ext.src = window.TRUCO_ASSETS?.mesa || $('tableImg').src; $('world').appendChild(ext);
    // abajo: qué te toca, los cantos y tus cartas
    const ctl = document.createElement('div'); ctl.id = 'phoneCtl';
    ctl.innerHTML = `<div id="phoneStatus" class="m-turn" role="status">
        <div class="turn"><span class="l"><b></b><span class="tag" hidden>Sos mano</span></span><span class="t"></span></div>
        <div class="answer"><button class="no" data-a="noquiero">No quiero</button><button data-a="quiero">Quiero</button></div>
        <div class="tantos"><small></small><button class="say"></button><button class="good">Son buenas</button></div>
        <span class="bar"><i></i></span></div>
      <div id="phoneCantos">${['envido', 'real', 'falta', 'truco', 'flor', 'mazo'].map((k) => `<button data-src="${k}" disabled></button>`).join('')}</div>
      <div id="phoneHand" aria-label="Tus cartas"></div>`;
    document.body.appendChild(ctl);
    this.status = $('phoneStatus'); this.hand = $('phoneHand'); this.cantos = $('phoneCantos');
    // los botones del celular usan los mismos de la compu (que siguen ocultos): así valen las mismas reglas
    const q = (s) => $('cantoBar').querySelector(s);
    this.src = { envido: q('[data-k=envido]'), real: q('[data-k=real]'), falta: q('[data-k=falta]'), truco: $('trucoBtn'), flor: $('florBtn'), mazo: q('[data-k=mazo]'), quiero: q('[data-k=quiero]'), noquiero: q('[data-k=noquiero]') };
    this.cantos.addEventListener('click', (e) => { const b = e.target.closest('button[data-src]'); if (b && !b.disabled) { this.buzz(8); this.src[b.dataset.src].click(); } });
    this.status.querySelector('.answer').addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) { this.buzz(8); this.src[b.dataset.a].click(); } });
    this.status.querySelector('.say').onclick = () => $('tantosSay').click();
    this.status.querySelector('.good').onclick = () => $('tantosGood').click();
    this.hand.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) this.tap(b.dataset.id, b); });
    // arriba: los puntos (y las bazas); el micrófono y la pausa
    const score = document.createElement('div'); score.id = 'phoneScore'; score.innerHTML = '<span class="pts"></span>'; document.body.appendChild(score); this.score = score.firstChild;
    score.appendChild($('bazas'));   // las bazas de esta mano, al lado de los puntos
    const pz = document.createElement('button'); pz.id = 'phonePause'; pz.className = 'ghost'; pz.setAttribute('aria-label', 'Pausar'); pz.innerHTML = PAUSE_SVG;
    pz.onclick = (e) => { e.stopPropagation(); $('pauseBtn').click(); }; $('hudTop').appendChild(pz); this.pause = pz;
    // el lugar del rival: el video de tu amigo; el tuyo, chiquito en la esquina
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
    document.addEventListener('touchstart', () => {}, { passive: true });   // en iPhone, para que el toque se note apenas apoyás el dedo
    window.addEventListener('resize', () => { this.insets(); View.layout(); });
    View.layout();
  },
  // los bordes que ocupan la isla y la barra de inicio del teléfono
  insets() {
    const pr = this.probe || (this.probe = Object.assign(document.createElement('div'), { style: 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)' }));
    if (!pr.isConnected) document.body.appendChild(pr);
    const cs = getComputedStyle(pr); PHONE_MODE.st = parseFloat(cs.paddingTop) || 0; PHONE_MODE.sb = parseFloat(cs.paddingBottom) || 0;
  },
  optsSummary() {
    const sp = $('optsToggle')?.querySelector('span'); if (!sp) return;
    const lab = (k) => $('opts').querySelector(`.seg[data-k="${k}"] button.on`)?.textContent || '';
    const parts = [lab('target') && `a ${lab('target')}`, lab('flor') === 'Con' ? 'con flor' : 'sin flor', lab('jugadores').toLowerCase(), lab('dificultad').toLowerCase()];
    sp.textContent = parts.filter(Boolean).join(' · ');
    $('startLabel').textContent = INVITE ? 'Unirme a la partida' : +settings.jugadores === 4 ? 'De a 4 con la compu' : 'Contra la computadora';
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
    View.layout();
    this.render(true);
  },
  // que la pantalla no se apague en medio de la partida
  async keepAwake() {
    try { this.lock = await navigator.wakeLock?.request('screen'); } catch {}
    if (!this.awakeHooked) { this.awakeHooked = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && UI.started) this.keepAwake(); }); }
  },
  // una vibración cortita (en Android; el iPhone no la deja usar desde la página)
  buzz(p) { try { navigator.vibrate?.(p); } catch {} },
  tap(id, btn) {
    if (this.flying) return;
    if (Director.paused) { UI.hint('La partida está en pausa.', 1600); return; }
    if (!this.canPlay()) {
      btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope');
      const g = game, why = g.declare ? 'Ahora se dicen los tantos.' : g.pending.length ? 'Primero hay que responder el canto.' : g.handOver ? 'La mano ya terminó.' : 'Esperá tu turno.';
      UI.hint(why, 1600); return;
    }
    // la carta sube y se va a la mesa (la de 3D sale desde tu mano, abajo)
    this.flying = id; btn.classList.add('go'); this.buzz(10);
    setTimeout(() => {
      Director.tryPlay(id, { x: 0, z: -0.9 }, 'lanzamiento');
      this.flying = null; this.render(true);
    }, 170);
  },
  canPlay() {
    if (UI.started && !Director.paused && !Mesa4.on && game.muestra?.by === 'yo') return true;   // terminada la mano: tus cartas del tanto, a la mesa
    return UI.started && !Director.paused && !Director.rivalBusy && !(Mesa4.on && Mesa4.busy) && game.canPlay('yo') && !Shuffle.anim && !Turn.dealing();
  },
  render(force = false) {
    if (!this.on || !UI.started) return;
    // tus cartas: se redibujan cuando cambian; se apagan si no es tu turno
    const inHand = rig.cards.filter((c) => ['mano', 'mesa'].includes(c.mode) && game.hands.yo.some((h) => h.id === c.id));
    const defs = game.hands.yo.filter((h) => inHand.some((c) => c.id === h.id) || this.flying === h.id);
    const key = defs.map((d) => d.id).join(',');
    if (force || key !== this.ids) {
      this.ids = key; const n = defs.length;
      this.hand.innerHTML = defs.map((d, i) => { const o = i - (n - 1) / 2; return `<button data-id="${d.id}" style="--r:${o * 4}deg;--y:${Math.abs(o) * 4}px" aria-label="${cardName(d)}"><img src="${cardURL(d)}" alt="${cardName(d)}" draggable="false"></button>`; }).join('');
    }
    const can = this.canPlay();
    if (can !== this.playable) { if (can && this.playable === false) this.buzz(15); this.playable = can; this.hand.classList.toggle('wait', !can); }
    // la fila de arriba de los cantos: tu turno / quiero o no quiero / tus tantos
    const S = this.src, answering = !S.quiero.disabled, tantos = $('tantosBar').classList.contains('on');
    const mode = tantos ? 'm-tantos' : answering ? 'm-answer' : 'm-turn', mine = Turn.who === 'yo';
    if (mode === 'm-answer' && this.mode !== 'm-answer') this.buzz([25, 40, 25]);
    this.mode = mode;
    const cls = [mode, mine ? 'mine' : '', mine && Turn.left <= 10 ? 'low' : '', Turn.who ? 'timed' : ''].filter(Boolean).join(' ');
    if (cls !== this.cls) { this.cls = cls; this.status.className = cls; }
    this.status.querySelector('.bar i').style.width = `${Math.max(0, Math.min(1, Turn.left / (Turn.total || settings.turnSeconds || 60))) * 100}%`;
    const who = $('turnWho').textContent, time = Turn.who ? $('turnTime').textContent : '', manoTag = game.mano !== 'yo' || !!game.bazas?.length;
    const tSig = who + '|' + time + '|' + manoTag;
    if (this.tSig !== tSig) { this.tSig = tSig; const t = this.status.querySelector('.turn'); t.querySelector('b').textContent = who; t.querySelector('.t').textContent = time; t.querySelector('.tag').hidden = manoTag; }
    if (tantos) {
      const sigT = $('tantosLabel').textContent + '|' + $('tantosSay').textContent + '|' + $('tantosSay').style.display + '|' + $('tantosGood').style.display;
      if (this.sigT !== sigT) {
        this.sigT = sigT; const t = this.status.querySelector('.tantos');
        t.querySelector('small').textContent = $('tantosLabel').textContent;
        t.querySelector('.say').textContent = $('tantosSay').textContent; t.querySelector('.say').hidden = $('tantosSay').style.display === 'none';
        t.querySelector('.good').hidden = $('tantosGood').style.display === 'none';
      }
    }
    // los cantos: los mismos que en la compu, en una sola fila que entra en la pantalla
    for (const b of this.cantos.children) {
      const o = S[b.dataset.src], hid = o.style.display === 'none', lab = o.textContent.replace('Vale cuatro', 'Vale 4'), pulse = o.classList.contains('pulse');
      const sig = `${hid}|${lab}|${o.disabled}|${pulse}`;
      if (b._sig !== sig) { b._sig = sig; b.hidden = hid; b.textContent = lab; b.disabled = o.disabled; b.classList.toggle('pulse', pulse); }
    }
    // la pausa y el micrófono
    if (this.pause._p !== Director.paused) { this.pause._p = Director.paused; this.pause.innerHTML = Director.paused ? PLAY_SVG : PAUSE_SVG; this.pause.setAttribute('aria-label', Director.paused ? 'Reanudar' : 'Pausar'); }
    const st = $('voiceLine').dataset.st; if ($('voiceBtn').dataset.st !== st) $('voiceBtn').dataset.st = st;
    const vt = $('voiceText').innerHTML;
    if (vt !== this.vt) { const first = this.vt === undefined; this.vt = vt; if (!first && vt.includes('“')) UI.hint($('voiceText').textContent, 2600); }
    // los puntos
    const sc = `${game.scores.yo}-${game.scores.rival}`;
    if (this.score._s !== sc) { this.score._s = sc; this.score.innerHTML = `Nos <b>${game.scores.yo}</b><span class="sep"></span>Ellos <b>${game.scores.rival}</b>`; }
  },
  tick() {
    if (!this.on) return;
    // tus cartas se ven abajo, sobre el paño: las de 3D solo aparecen cuando vuelan a la mesa
    for (const c of rig.cards) {
      if (c.mode === 'mano' || c.mode === 'mesa') c.root.visible = false;
      else if (c.mode === 'vuelo' || c.mode === 'jugada' || c.mode === 'espera') c.root.visible = true;
    }
    const net = !!Net.role;
    if (net !== PHONE_MODE.net || Mesa4.on !== PHONE_MODE.four) {
      PHONE_MODE.net = net; PHONE_MODE.four = Mesa4.on;
      document.body.classList.toggle('net', net); document.body.classList.toggle('four', Mesa4.on); View.layout();
    }
    // el video de tu amigo, arriba (el sonido sale por el video original; este va en silencio)
    const src = Net.remoteVideo?.srcObject || null;
    if (this.remote.srcObject !== src) { this.remote.srcObject = src; if (src) this.remote.play().catch(() => {}); }
    document.body.classList.toggle('hasRemote', !!src);
    this.render();
  },
};
