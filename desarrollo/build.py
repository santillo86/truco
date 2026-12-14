import re, pathlib
d = pathlib.Path(__file__).parent
t = (d/'app.template.html').read_text()
import base64, json
A = d.parent/'assets'
b64 = lambda f: 'data:image/webp;base64,' + base64.b64encode(f.read_bytes()).decode()
MIME = {'.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4'}
anyb64 = lambda f: f'data:{MIME[f.suffix.lower()]};base64,' + base64.b64encode(f.read_bytes()).decode()
assets = {'mesa': b64(A/'mesa.webp'), 'dorso': b64(A/'dorso.webp'), 'cartas': {f.stem: b64(f) for f in sorted((A/'cartas').glob('*.webp'))}}
# material propio (opcional): ilustraciones, sonidos y voces, si están en assets/
for kind in ['ilustraciones', 'sonidos', 'voz']:
    folder = A/kind
    if folder.is_dir(): assets[kind] = {f.stem: anyb64(f) for f in sorted(folder.iterdir()) if f.suffix.lower() in MIME}
t = t.replace('/*@@ASSETS@@*/', 'window.TRUCO_ASSETS = ' + json.dumps(assets) + ';\ndocument.addEventListener("DOMContentLoaded", () => { document.getElementById("tableImg").src = window.TRUCO_ASSETS.mesa; });')
mod = (d/'app.module.js').read_text()
for inc in re.findall(r'/\*@@INCLUDE:([\w.]+)@@\*/', mod): mod = mod.replace(f'/*@@INCLUDE:{inc}@@*/', (d/inc).read_text())
t = t.replace('/*@@MODULE@@*/', mod).replace('/*@@ENGINE@@*/', (d/'engine.js').read_text() + '\n' + (d/'engine4.js').read_text() + '\n' + (d/'ia.js').read_text()).replace('/*@@CORE@@*/', (d/'core.js').read_text()).replace('/*@@CARDART@@*/', (d/'cardart.js').read_text())
out = d.parent/'index.html'; out.write_text(t)   # en el repositorio, el juego publicado es index.html
# variante local para pruebas en este entorno (sin CDN)
local = t.replace('https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', '/node_modules/peerjs/dist/peerjs.min.js').replace('https://cdn.jsdelivr.net/npm/three@0.187.0/', '/node_modules/three/').replace('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/', '/node_modules/@mediapipe/tasks-vision/')
local = local.replace('<script type="importmap">', '<script>window.__TRUCO_TEST__=1</script>\n<script type="importmap">')
(d.parent/'test-local.html').write_text(local) if (d.parent/'node_modules').is_dir() else None   # solo en el entorno de pruebas
print(out, len(t))
