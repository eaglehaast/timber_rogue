"""Бесшовный рисунок для ветки: плоскости коры, отслоения и чечевички."""
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw

rng = Random(271)
size = 512
tile = Image.new("L", (size, size), 132)
draw = ImageDraw.Draw(tile)


def stroke(points, tone):
    for dx in (-size, 0, size):
        for dy in (-size, 0, size):
            draw.polygon([(x + dx, y + dy) for x, y in points], fill=tone)


# Косой излом края прерывает длинные волокна.
for count, widths, lengths, tones in [
    (150, (5, 21), (40, 160), (94, 159)),
    (90, (2, 8), (16, 65), (70, 124)),
]:
    for _ in range(count):
        x, y = rng.randrange(size), rng.randrange(size)
        w, h = rng.randint(*widths), rng.randint(*lengths)
        tip = rng.randint(-w, w)
        stroke([(x, y), (x+w, y+h*.18), (x+w*.65, y+h*.52),
                (x+w+tip, y+h), (x+tip, y+h*.75), (x-2, y+h*.38)],
               rng.randint(*tones))
for _ in range(100):
    x, y = rng.randrange(size), rng.randrange(size)
    w, h = rng.randint(4, 17), rng.randint(2, 5)
    stroke([(x, y), (x+w, y-2), (x+w*.65, y+h), (x+2, y+h+1)], 88)
    stroke([(x, y), (x+w, y-2), (x+w*.55, y+1), (x+1, y+2)], 194)
folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
tile.save(folder / "twig-paper.png", optimize=True)
