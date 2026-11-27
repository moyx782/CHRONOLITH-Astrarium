"""Deterministic, original deep-field plates. Optional offline asset generator.

Requires NumPy, SciPy and Pillow. Output is inlined as a data URI so that both
Chromium file:// restrictions and Wallpaper Engine's offline mode are safe.
RGB channels carry three artist-directed density fields, not display colour.
"""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image

root = Path(__file__).resolve().parent.parent
rng = np.random.default_rng(5619203)
w, h = 2560, 1600
xx, yy = np.meshgrid(np.linspace(-1.76, 1.76, w, dtype=np.float32),
                     np.linspace(1.12, -1.12, h, dtype=np.float32))

def field(x, y, fx, fy, seed):
    grid = np.random.default_rng(seed).random((256, 256), dtype=np.float32)
    # Fast interpolation with a gently stretched, rotated turbulence field.
    return map_coordinates(grid, [y*fy+92.41, x*fx+103.77], order=3, mode='grid-wrap')

def f(x, y, seed):
    out = np.zeros_like(x)
    ws = [.47, .25, .13, .072, .045, .026, .015, .009]
    for i, weight in enumerate(ws):
        out += weight*field(x,y,2.1*1.91**i,2.8*1.91**i,seed+i*67)
        x, y = .93*x-.367*y, .367*x+.93*y
    return out

def sig(a, b, v):
    x=np.clip((v-a)/(b-a),0,1)
    return x*x*(3-2*x)

def gauss(v, s):
    return np.exp(-np.square(v/s))

warp1 = f(xx*.76, yy*.79, 200)
warp2 = f(xx*.88 + .35, yy*.9, -10+300)
x = xx + 1.05*(warp1-.50) + .17*np.sin(4.7*yy)
y = yy + 1.20*(warp2-.51) + .15*np.cos(3.7*xx)
cloud = f(1.35*x, 1.43*y, 405)
threads = f(.92*x+1.4*cloud, 1.9*y, 639)
shelves = f(.79*x, .86*y, 712)
fine = f(2.8*x+1.4*shelves, 3.0*y, 952)
ridges = (1-np.clip(abs(threads-.51)*4.0, 0, 1))**3

# A broken, diagonal interstellar sheet; the instrument occupies the negative space.
main_lane = gauss(yy-.40*xx-.11*np.sin(3.1*xx)+.06, .39)
second_lane = gauss(yy+.52*xx+.30+.09*np.cos(3.7*xx), .25)
left_knot = gauss(xx+.94,.62)*gauss(yy-.04,.56)
right_knot = gauss(xx-.96,.49)*gauss(yy-.41,.52)
dark_vein = sig(.38,.69,threads + .14*(fine-.48))*main_lane
frame = gauss(xx,1.50)*gauss(yy,1.10)
blue = (.05 + .43*sig(.29,.78,cloud)*main_lane + .28*sig(.32,.78,threads)*second_lane
        + .35*left_knot*sig(.32,.71,shelves) + .28*right_knot*sig(.31,.74,cloud))
blue *= (1-.58*dark_vein) * (.73 + .32*fine)
blue += .24*frame*sig(.24,.75,shelves)
blue *= frame * .94

warm = (.28*left_knot + .45*right_knot + .20*second_lane)*sig(.39,.75,cloud+.12*ridges)
warm += .12*main_lane*sig(.43,.81,fine)
warm *= (1-.5*dark_vein)*frame

silver = (.55*main_lane*sig(.37,.76,cloud)*ridges + .31*second_lane*sig(.35,.72,fine))
silver += .12*sig(.45,.82,cloud)*frame
silver *= frame*(1-.50*dark_vein)

arr = np.dstack([warm*1.65, blue*1.36, silver*1.72]); arr = np.clip(arr,0,1)
arr = (np.clip(arr + (rng.random(arr.shape, dtype=np.float32)-.5)*.005,0,1)*255+.5).astype(np.uint8)
f = BytesIO()
Image.fromarray(arr, 'RGB').save(f, 'JPEG', quality=94, optimize=True, subsampling=0)
encoded = b64encode(f.getvalue()).decode('ascii')
(root/'js'/'field-data.js').write_text('// CHRONOLITH · original procedural density plate (tools/make-field.py)\nwindow.ChronolithFieldTexture = "data:image/jpeg;base64,'+encoded+'";\n', encoding='utf-8')
print(f'Density plate: {w}×{h}, {len(f.getvalue())/1024:.0f} KiB JPEG')
