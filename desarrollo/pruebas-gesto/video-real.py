import asyncio, json, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/test-local.html'); await pg.wait_for_timeout(1500)
        E=pg.evaluate
        await E("var sys_over='"+sys.argv[1]+"'; window.__truco.settings.rivalVoice=false; window.__truco.settings.turnSeconds=600; window.__truco.settings.holderLabel=null; Object.assign(window.__truco.settings, JSON.parse(sys_over)); window.__truco.intro()")
        for i in range(40):
            await pg.wait_for_timeout(500)
            if await E("window.__truco.rig.cards.every(c=>c.mode==='mano'||c.mode==='mesa') && !window.__truco.Shuffle.anim"): break
            await E("(()=>{const S=window.__truco.Shuffle; if(S.anim&&S.anim.phase==='espera') S.cutNow(); })()")
        await pg.wait_for_timeout(800)
        res = await E("""async()=>{ const T=window.__truco, D=await (await fetch('/lm-video.json')).json(); const M=T.machine; const orig=M.update.bind(M); const log=[];
          let cur=0; M.update=(inp,q)=>{ const ev=orig(inp,q); for(const e of ev) if(e.type!=='hover') log.push([ (cur/1000).toFixed(2), e.type, e.mode||e.reason||'', M.lastDecision]); return ev; };
          // siempre es mi turno y la mano no se acaba: solo medimos el gesto
          T.game.canPlay=()=>true; T.Director.tryPlay=(id,v,mode)=>{ const c=T.rig.cards.find(c=>c.id===id); if(c){ c.mode='mano'; } T.rig.heldId=null; log.push([(cur/1000).toFixed(2),'JUGADA',mode,'']); };
          const t0=performance.now(); const roles=[]; const trace=[]; let hov=0;
          for (const f of D.frames) { cur=f.t; T.Controller.onFrame({landmarks:f.landmarks, worldLandmarks:f.worldLandmarks, handedness:f.hand.map(h=>[{categoryName:h[0],score:h[1]}])}, t0+f.t, 1620/1080);
            if (T.rig.cards.some(c=>c.sel)) hov++; const H=T.runtime.hands, R=T.runtime.roles; trace.push({am:T.machine.aheadMax, gz:T.machine.grabPos&&T.machine.grabPos.z, t:f.t, pos:T.machine.lastPos, piv:{...T.rig.fan.pivot}, sel:T.rig.cards.findIndex(c=>c.sel), r:T.runtime.pinchRatio, st:T.machine.state, open:T.rig.fan.openTarget, hu:R.holder>=0?H[R.holder].palm.u:null, pu:R.player>=0?H[R.player].palm.u:null, n:H.length});
            roles.push(T.runtime.roles.holder+','+T.runtime.roles.player); if (f.t%2000<34) await new Promise(r=>setTimeout(r,0)); }
          const cnt={}; for(const r of roles) cnt[r]=(cnt[r]||0)+1;
          return {log, roles:cnt, hoverFrames:hov, n:D.frames.length, trace}; }""")
        print('roles (holder,player):', res['roles'], '| cuadros con carta elegida:', res['hoverFrames'], '/', res['n'])
        for l in res['log']: print(*l)
        json.dump(res['trace'], open('/tmp/vid/trace.json','w'))
        print('errores', errs[:3]); await b.close()
asyncio.run(main())
