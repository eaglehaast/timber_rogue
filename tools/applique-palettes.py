"""Перекрасить бумагу аппликации по трём исходным краскам, сохраняя зерно."""
from pathlib import Path

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
paper = np.asarray(Image.open(folder / "gouache.webp").convert("RGB"), dtype=float)
anchors = np.array([(97, 111, 83), (136, 123, 44), (210, 148, 44)])
palettes = {
    "olive": [(77, 89, 67), (113, 124, 65), (165, 157, 84)],
    "sage": [(68, 87, 84), (106, 132, 117), (166, 178, 145)],
    "green-cool": [(53, 83, 69), (79, 117, 74), (173, 152, 83)],
    "green-muted": [(57, 83, 64), (87, 117, 66), (162, 144, 77)],
    "green-light": [(64, 90, 69), (101, 129, 76), (184, 155, 82)],
    "green": [(57, 83, 64), (87, 117, 66), (182, 152, 78)],
}
# Разность красного и зелёного отличает золотую бумагу от оливковой.
warmth = paper[..., 0] - paper[..., 1]
stops = anchors[:, 0] - anchors[:, 1]
for name, colors in palettes.items():
    offsets = np.asarray(colors) - anchors
    result = paper + np.stack(
        [np.interp(warmth, stops, offset) for offset in offsets.T], axis=-1
    )
    Image.fromarray(result.clip(0, 255).astype("uint8")).save(folder / f"{name}.webp", quality=90)
