"""Подготовить цвета листовой пластинки для двух представлений выбранного побега."""
from pathlib import Path

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
# Каждая шкала задаёт тень, тело, складку и блик. Последний тон выделяет тёплую грань.
palettes = {
    "june":     ("304b37", "507849", "72964e", "93ad63", "b3c781", "94b458"),
    "summer":   ("293d32", "405f3b", "597847", "779158", "99ac76", "809555"),
    "silver":   ("344a47", "536d63", "738d78", "98ac90", "b5c3a9", "8ba68c"),
    "sunlit":   ("2d463b", "476b49", "6b8949", "9ea354", "bec67a", "afa051"),
    "dust":     ("3b4035", "59634c", "778366", "959c79", "b2b596", "999877"),
}

def rgb(hex_color):
    return np.array(list(bytes.fromhex(hex_color)))

for source in ("deep-fold", "folded"):
    original = np.array(Image.open(folder / f"{source}.webp").convert("RGBA"))
    color = original[:, :, :3].astype(float)
    leaf = original[:, :, 3] > 0
    if source == "folded":
        leaf &= ~np.all(color == [137, 130, 106], axis=2)  # Запечённая древесина побега.
    light = color @ [.30, .59, .11]
    warm = np.clip((color[:, :, 0] - color[:, :, 1] + 8) / 45, 0, 1)
    for name, colors in palettes.items():
        tones = np.array([rgb(c) for c in colors])
        base = np.stack([np.interp(light, [38, 72, 101, 140, 199], tones[:5, i])
                         for i in range(3)], axis=-1)
        # Сохраняем рисунок аппликации и разницу тёплой и теневой сторон.
        paint = base + warm[:, :, None] * (tones[5] - tones[2])
        result = original.copy()
        result[leaf, :3] = np.clip(paint[leaf], 0, 255).astype("uint8")
        Image.fromarray(result).save(folder / f"{source}-{name}.webp", lossless=True, method=3)
