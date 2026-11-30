"""Три локальных изменения исходного листа «Зелень с охрой»."""
from pathlib import Path

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
paper = np.asarray(Image.open(folder / "green.webp").convert("RGB"), dtype=float)
height, width = paper.shape[:2]
y, x = np.mgrid[0:height, 0:width]
x = (x + .5) / width
y = (y + .5) / height
warmth = np.clip((paper[..., 0] - paper[..., 1] + 14) / 46, 0, 1)
# Ограничиваем изменение частью листа. Остальная бумага сохраняет исходную краску.
tip = np.clip((.73-y)/.55, 0, 1) * (.2 + .8*warmth)
shade = np.clip((y-.18)/.70, 0, 1) * (1-warmth)
edge = np.clip((abs(x-.5)-.12)/.28, 0, 1) * (.35+.65*warmth)
for name, mask, offset in [
    ("ochre-tip", tip, [22, 12, -4]),
    ("deep-fold", shade, [-16, -13, -4]),
    ("straw-edge", edge, [25, 23, 12]),
]:
    result = paper + mask[..., None] * offset
    Image.fromarray(result.clip(0,255).astype("uint8")).save(folder / f"{name}.webp", quality=94)
