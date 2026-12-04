#!/usr/bin/env python3
"""Generate every icon the app carries, from the one picture in assets/icon.

The launcher icon, the installable app's icons and the Adaptive icon all come
from the same artwork, so changing the picture changes them all. The Android
workflow runs this before it stages the web app; run it by hand after the artwork
changes and the local server serves the new icons too.

    python3 tools/make-icons.py        (needs Pillow: pip install pillow)

The artwork is a finished rounded tile with transparent corners, so:

  * the web icons keep that shape, because the browser and the phone mask them;
  * a maskable icon and the Apple touch icon sit on the artwork's own colours,
    softened, so a round or square crop never cuts the tile's corners;
  * the Android launcher PNGs are filled the same way, so an older launcher that
    does not mask shows a square icon with no transparent gaps;
  * the Adaptive icon uses that same colour as its background layer and the
    artwork at the full 108dp as its foreground, so whatever shape the launcher
    crops to, the picture is behind it.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'assets' / 'icon' / 'regionview.png'
WEB = ROOT / 'public' / 'icons'
RES = ROOT / 'android' / 'app' / 'src' / 'main' / 'res'

# Each density as (launcher icon in px, adaptive foreground in px): 48dp and
# 108dp at 1x, 1.5x, 2x, 3x and 4x.
DENSITIES = {
    'mdpi': (48, 108),
    'hdpi': (72, 162),
    'xhdpi': (96, 216),
    'xxhdpi': (144, 324),
    'xxxhdpi': (192, 432),
}

ART = Image.open(SOURCE).convert('RGBA')


def background_colour(img):
    """The blue the artwork settles on at its edges.

    Taken from the middle of each edge, which is inside the tile wherever it is
    rounded, so the Adaptive icon's background layer matches the artwork it sits
    behind.
    """
    w, h = img.size
    samples = []
    for x in range(int(w * 0.32), int(w * 0.68), 6):
        for y in (int(h * 0.05), int(h * 0.95)):
            p = img.getpixel((x, y))
            if p[3] > 250:
                samples.append(p)
    for y in range(int(h * 0.32), int(h * 0.68), 6):
        for x in (int(w * 0.05), int(w * 0.95)):
            p = img.getpixel((x, y))
            if p[3] > 250:
                samples.append(p)
    if not samples:
        return (11, 79, 134, 255)
    return tuple(sum(c[i] for c in samples) // len(samples) for i in range(3)) + (255,)


BG = background_colour(ART)


def scaled(size):
    return ART.resize((size, size), Image.LANCZOS)


def bleed(size):
    """The artwork filling the square, blurred: what sits behind the tile.

    A flat colour behind a rounded tile shows as a border, because the tile's own
    corners are darker than its edges. The picture's own colours, softened, match
    at every point of the seam, so the square reads as one picture.
    """
    return ART.resize((size, size), Image.LANCZOS).filter(ImageFilter.GaussianBlur(size * 0.06))


def on_background(size, inset=1.0):
    """The artwork filling a square, at `inset` of it, over its own bleed."""
    canvas = bleed(size)
    inner = max(1, int(round(size * inset)))
    canvas.alpha_composite(scaled(inner), ((size - inner) // 2, (size - inner) // 2))
    return canvas


def round_icon(img):
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, img.size[0] - 1, img.size[1] - 1), fill=255)
    out = img.copy()
    out.putalpha(mask)
    return out


def write_png(path, img):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, 'PNG', optimize=True)
    return path


def write_text(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')
    return path


ADAPTIVE = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""


def main():
    written = []

    # The installable web app. These keep the artwork's own transparent corners.
    written.append(write_png(WEB / 'icon-192.png', scaled(192)))
    written.append(write_png(WEB / 'icon-512.png', scaled(512)))
    written.append(write_png(WEB / 'icon-maskable-512.png', on_background(512, 0.8)))
    written.append(write_png(WEB / 'apple-touch-icon.png', on_background(180, 0.88)))

    for name, (launcher, foreground) in DENSITIES.items():
        folder = RES / f'mipmap-{name}'
        square = on_background(launcher)
        written.append(write_png(folder / 'ic_launcher.png', square))
        written.append(write_png(folder / 'ic_launcher_round.png', round_icon(square)))
        written.append(write_png(folder / 'ic_launcher_foreground.png', scaled(foreground)))

    for name in ('ic_launcher.xml', 'ic_launcher_round.xml'):
        written.append(write_text(RES / 'mipmap-anydpi-v26' / name, ADAPTIVE))

    hexed = '#%02X%02X%02X' % BG[:3]
    written.append(
        write_text(
            RES / 'values' / 'colors.xml',
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<resources>\n'
            f'    <color name="ic_launcher_background">{hexed}</color>\n'
            '</resources>\n',
        )
    )

    for path in written:
        print(f'{path.relative_to(ROOT)}  {path.stat().st_size} bytes')


if __name__ == '__main__':
    main()
