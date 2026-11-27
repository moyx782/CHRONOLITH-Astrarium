"""Inline the source and local assets for a separately downloadable preview.

Usage: python tools/build-preview.py [output.html]
No dependencies outside Python's standard library. The bundled HTML is for
browsers; Wallpaper Engine should instead be given the project directory.
"""
from base64 import b64encode
from pathlib import Path
import mimetypes
import re
import sys

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root.parent/'Chronolith-互动预览.html'

def inline(path):
    path = path.resolve()
    if not path.is_relative_to(root):
        raise ValueError(f'Asset outside the project: {path}')
    mime = {'woff2':'font/woff2'}.get(path.suffix[1:], mimetypes.guess_type(path)[0])
    if not mime:
        raise ValueError(f'Unsupported embedded asset: {path}')
    return f'data:{mime};base64,'+b64encode(path.read_bytes()).decode()

css_path = root/'css'/'style.css'
css = css_path.read_text(encoding='utf-8')
css = re.sub(r"url\('([^']+)'\)", lambda m: "url('"+inline(css_path.parent/m[1])+"')", css)
html = (root/'index.html').read_text(encoding='utf-8')
html = html.replace('<link rel="stylesheet" href="css/style.css">','<style>\n'+css+'\n</style>')
html = html.replace('href="assets/sigil.svg"', 'href="'+inline(root/'assets'/'sigil.svg')+'"')
html = re.sub(r'<script src="(js/[^\"]+)"\s*></script>', lambda m:
              '<script>\n'+(root/m[1]).read_text(encoding='utf-8').replace('</script','<\\/script')+'\n</script>', html)
licenses='\n\n'.join(p.read_text(encoding='utf-8') for p in sorted((root/'assets'/'fonts').glob('OFL-*.txt')))
html=html.replace('</html>', '<!-- Local font notices\n'+licenses.replace('-->','—>')+'\n-->\n</html>')
assert not re.search(r'<(?:script|link)[^>]+(?:src|href)="(?!data:)',html)
out.write_text(html,encoding='utf-8')
print(f'{out.name}: {out.stat().st_size / 1024 / 1024:.2f} MiB, no external assets')
