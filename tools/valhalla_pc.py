"""Fabrique valhalla/pc/index.html (version PC de démonstration, pour le portfolio) à partir de valhalla/index.html.
Même code que l'appli : on retire seulement la connexion au compte, on active la version PC et la démo,
et on pointe les icônes vers le dossier parent. À relancer après chaque modification de l'appli :
    python3 tools/valhalla_pc.py
"""
import json, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent / 'valhalla'
h = (root / 'index.html').read_text(encoding='utf-8')
h = re.sub(r'<script>window\.VALHALLA_SB = .*?</script>\n', '', h)
h = re.sub(r'<link rel="apple-touch-startup-image"[^>]*>\n', '', h)
h = h.replace('<title>Valhalla</title>', '<title>Valhalla · version PC</title>\n<script>window.VALHALLA_PC = { demo: 1 };</script>', 1)
h = h.replace('href="icon-192.png"', 'href="../icon-192.png"').replace('href="apple-touch-icon.png"', 'href="../apple-touch-icon.png"')
assert 'window.VALHALLA_PC' in h and 'VALHALLA_SB = {' not in h
(root / 'pc').mkdir(exist_ok=True)
(root / 'pc' / 'index.html').write_text(h, encoding='utf-8')
man = {
    'name': 'Valhalla', 'short_name': 'Valhalla', 'start_url': './', 'scope': './', 'display': 'standalone',
    'background_color': '#070606', 'theme_color': '#070606', 'lang': 'fr',
    'icons': [{'src': '../icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
              {'src': '../icon-512.png', 'sizes': '512x512', 'type': 'image/png'}]
}
(root / 'pc' / 'manifest.webmanifest').write_text(json.dumps(man, ensure_ascii=False, indent=1), encoding='utf-8')
print('valhalla/pc/index.html prêt')
