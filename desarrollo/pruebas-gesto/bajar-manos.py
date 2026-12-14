import asyncio, json, sys
from playwright.async_api import async_playwright
OVER = sys.argv[1] if len(sys.argv) > 1 else '{}'
TRIALS = int(sys.argv[2]) if len(sys.argv) > 2 else 120
CARDS = int(sys.argv[3]) if len(sys.argv) > 3 else 3
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1000,'height':640})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/test-local.html'); await pg.wait_for_timeout(1500)
        E=pg.evaluate
        await E("window.__truco.settings.rivalVoice=false; window.__truco.settings.turnSeconds=600; Object.assign(window.__truco.settings, JSON.parse('"+OVER+"')); window.__truco.intro()")
        for i in range(40):
            await pg.wait_for_timeout(500)
            if await E("window.__truco.rig.cards.every(c=>c.mode==='mano'||c.mode==='mesa') && !window.__truco.Shuffle.anim"): break
            await E("(()=>{const S=window.__truco.Shuffle; if(S.anim&&S.anim.phase==='espera') S.cutNow(); })()")
        await pg.wait_for_timeout(500)
        res = await E("""async([TRIALS, CARDS])=>{
          const T=window.__truco, D=await (await fetch('/lm-video.json')).json();
          // cuadros reales con las dos manos: la que sostiene (Right) y la que juega (Left)
          const two = D.frames.filter(f=>f.landmarks.length===2 && f.hand[0][0]!==f.hand[1][0]);
          const pick = (f, lab) => { const i=f.hand.findIndex(h=>h[0]===lab); return { lm:f.landmarks[i], wl:f.worldLandmarks[i], lab, sc:f.hand[i][1] }; };
          const pr = (lm) => Math.hypot(lm[4].x-lm[8].x, lm[4].y-lm[8].y) / Math.hypot(lm[0].x-lm[9].x, lm[0].y-lm[9].y);
          const H = two.map(f=>pick(f,'Right')), P = two.map(f=>pick(f,'Left'));
          const Pclosed = P.filter(h=>pr(h.lm)<0.35), Popen = P.filter(h=>pr(h.lm)>0.7);
          let seed=7; const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647);
          const choose=(a)=>a[Math.floor(rnd()*a.length)];
          const plays=[]; let t=0, trial=-1, kind='';
          T.game.canPlay=()=>true;
          T.Director.tryPlay=(id,v,mode)=>{ plays.push({trial, kind, mode, t}); const c=T.rig.cards.find(c=>c.id===id); if(c) c.mode='mano'; T.rig.heldId=null; };
          const setCards=()=>{ T.rig.cards.forEach((c,i)=>{ if(i<CARDS){ if(c.mode!=='mano'&&c.mode!=='mesa') c.mode='mesa'; c.root.visible=true; } else { c.mode='jugada'; c.root.visible=false; } }); };
          const shift=(h, dy, dx, jit)=>({ lm:h.lm.map(p=>({x:p.x+dx+(rnd()-0.5)*jit, y:p.y+dy+(rnd()-0.5)*jit, z:p.z})), wl:h.wl, lab:h.lab, sc:h.sc });
          const feed=(hands)=>{ t+=33.3;
            const vis = hands.filter(h=>h.lm[0].y < 1.02);   // MediaPipe solo detecta la mano cuando la muñeca entra en cuadro
            T.Controller.onFrame({landmarks:vis.map(h=>h.lm), worldLandmarks:vis.map(h=>h.wl), handedness:vis.map(h=>[{categoryName:h.lab, score:h.sc}])}, t, 1620/1080); };
          const flip=(h)=>({...h, lab: h.lab==='Right'?'Left':'Right'});
          const kinds = {};
          for (trial=0; trial<TRIALS; trial++) {
            for (let k=0;k<45;k++) feed([]);
            setCards();
            const hb = choose(H), pb = rnd()<0.5 ? choose(Pclosed.length?Pclosed:P) : choose(Popen.length?Popen:P);
            const variant = Math.floor(rnd()*4); kind=['bajar-rapido','sacudida-y-bajar','bajar-con-confusion','bajar-solo-sostiene'][variant];
            kinds[kind]=(kinds[kind]||0)+1;
            const jit = 0.004 + rnd()*0.006;
            // 1) manos quietas con las cartas (2,5 s): acá no debería pasar nada salvo lo que haga el jugador a propósito
            for (let f=0; f<75; f++) feed([shift(hb,0,0,jit), shift(pb,0,0,jit)]);
            const before = plays.length; tStart = t;
            // 2) sacudida brusca (en algunas variantes)
            if (variant===1) for (let f=0; f<8; f++) { const a=(rnd()-0.5)*0.12, c=(rnd()-0.5)*0.12; feed([shift(hb,a,c,jit), shift(pb,(rnd()-0.5)*0.12,(rnd()-0.5)*0.12,jit)]); }
            // 3) bajar rápido hasta salir de cuadro (0,15 a 0,5 s), con temblor fuerte y, a veces, la cámara confundida
            const dur = 5 + Math.floor(rnd()*11), drop = 0.6;
            for (let f=0; f<=dur+3; f++) {
              const e = Math.min(1, f/dur), off = drop*e*e;
              let hs = shift(hb, off, 0, jit*3), ps = shift(pb, off*(0.8+rnd()*0.4), 0, jit*3);
              if (variant===2 && rnd()<0.5) { hs={...hs, lab: hs.lab==='Right'?'Left':'Right'}; ps={...ps, lab: ps.lab==='Right'?'Left':'Right'}; }
              if (variant===2 && rnd()<0.25) ps = shift(ps, (rnd()-0.5)*0.3, (rnd()-0.5)*0.3, 0);   // salto del punto (glitch)
              feed(variant===3 ? [hs, ps].slice(0, 1).concat(f < 2 ? [ps] : []) : [hs, ps]);
            }
            for (let k=0;k<30;k++) feed([]);
            for (let i=before;i<plays.length;i++) plays[i].kind = kind;
          }
          const by={}; for (const p of plays) by[p.kind]=(by[p.kind]||0)+1;
          return { trials: TRIALS, plays: plays.length, quietas: plays.filter(p=>p.t<0).length, porTipo: by, intentosPorTipo: kinds, modos: plays.reduce((a,p)=>(a[p.mode]=(a[p.mode]||0)+1,a),{}) };
        }""", [TRIALS, CARDS])
        print(json.dumps(res, ensure_ascii=False))
        print('errores', errs[:3]); await b.close()
asyncio.run(main())
