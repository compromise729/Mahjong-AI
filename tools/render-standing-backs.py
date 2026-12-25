"""Bake the rounded ivory/jade tile bodies used by Table.css.

Run with Python, numpy and Pillow. The originals in public/tiles supply all ink.
Coordinates are in tile widths. Center the *projected* silhouette on each
slot so switching between standing, face up and face down preserves the rail.
"""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / 'ui/public/tiles/bodies'
IVORY = np.array([248., 246., 231.])
JADE = np.array([31., 137., 76.])


def render(name, half, shift, size, material, light, radius=.092):
    half = np.array(half)
    width, height = np.rint(np.array(size) * 200).astype(int)
    x, y = np.meshgrid((np.arange(width)+.5-width/2)/200,
                       (np.arange(height)+.5-height/2)/200)
    ray = np.array([-shift[0], -shift[1], 1.])
    ray /= np.linalg.norm(ray)
    # March from the upper bounding plane toward the rounded box.
    p = np.stack([x-shift[0]*half[2], y-shift[1]*half[2], np.full_like(x, half[2])], axis=-1)
    if name.startswith('standing-top'):
        # Round the lower corners more generously without widening the crown
        # or the body seams. The transition is entirely on the green back.
        foot = np.clip((y-.33)/.32, 0, 1)
        radius = radius + .069 * foot**2 * (3-2*foot)
        core = half-radius[..., None]
    else:
        core = half-radius
    for _ in range(32):
        q = np.maximum(np.abs(p)-core, 0)
        step = np.sqrt(np.sum(q*q, axis=-1))-radius
        p -= np.minimum(step, .15)[..., None]*ray
    hit = (step < .0005) & (p[..., 2] >= -half[2]-.001)
    n = np.maximum(np.abs(p)-core, 0)*np.sign(p)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    seam = .055 if name == 'own' else .075
    green = np.clip((p @ material - seam)/.008, 0, 1)
    light = np.array(light)/np.linalg.norm(light)
    halfway = (light+ray)/np.linalg.norm(light+ray)
    diffuse = np.maximum(n @ light, 0)
    gleam = np.maximum(n @ halfway, 0)**22
    # Slight falloff at the foot and reflected light on the inner green face.
    height_ratio = p[..., 2]/half[2]
    shade = .72 + .26*diffuse + .028*height_ratio - .085*np.maximum(-height_ratio, 0)**5
    if name.startswith('standing-top'):
        # Y is vertical on this plane. Reflected light fades toward the foot.
        vertical = np.clip((p[..., 1]/half[1]+1)*.5, 0, 1)
        shade += .065 - .17*vertical - .095*vertical**6
    color = IVORY+(JADE-IVORY)*green[..., None]
    # Gloss fades into a broad, low-contrast band on the foreground bevel.
    gloss = 8 if name == 'own' else 22
    color = color*shade[..., None] + (gleam*gloss + green*8)[..., None]
    rgba = np.dstack([np.clip(color, 0, 255).astype('uint8'), hit.astype('uint8')*255])
    # Resample with premultiplied alpha for clean edges at fractional zoom.
    image = Image.fromarray(rgba).resize((width//2, height//2), Image.Resampling.LANCZOS)
    image.save(OUT / f'{name}.png', optimize=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for angle in (30, 35):
        slope = np.tan(np.deg2rad(angle))
        standing = (.5, .25, .675)
        # The far hand is an upright row, in a plane facing the viewer.
        # Its green back is +Z and the narrow ivory crown faces -Y.
        render(f'standing-top-{angle}', (.5, .675, .25), (0, .69 if angle == 30 else .63),
               (1, 1.7), [0, 0, 1], [-.28, -.9, .54], radius=.082)
        for seat, sign in [('left', 1), ('right', -1)]:
            render(f'standing-{seat}-{angle}', standing, (-slope, sign*.38), (2, 1.1),
                   [0, -sign, 0], [-.35, -sign*.56, .9])
        # Horizontal and quarter-turn slots share the same world light.
        for suffix, sign in [('face', -1), ('back', 1)]:
            render(f'flat-{suffix}-{angle}', (.5, .675, .25), (0, -slope), (1, 1.7),
                   [0, 0, sign], [-.3, -.14, 1])
            # Local X runs down the rail. A second component exposes the
            # short end facing the table center. CSS mirrors it on the right.
            lateral = .44 if angle == 35 else .36
            render(f'side-{suffix}-{angle}', (.5, .675, .25), (-slope, lateral),
                   (1.4, 1.6), [0, 0, sign], [-.14, .25, 1])
        # Discards are closer to the optical axis than the outer racks.
        render(f'river-side-{angle}', (.5, .675, .25), (-slope, .20),
               (1.4, 1.6), [0, 0, -1], [-.14, .25, 1])
    render('own', (.5, .675, .30), (0, .32), (1, 1.5),
           [0, 0, -1], [-.32, -.38, 1], radius=.09)
