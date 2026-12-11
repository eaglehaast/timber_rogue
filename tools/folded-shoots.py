"""Запечь рисунок выбранного побега на две соединённые вдоль черешка плоскости."""
import json
from pathlib import Path

import numpy as np
from PIL import Image

folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
ink = np.asarray(Image.open(folder / "deep-fold.webp").convert("RGBA"))
models = json.loads((folder / "painted-light.json").read_text())
size = 512
atlas = Image.new("RGBA", (2 * size, 2 * size))
cards = []
for number, model in enumerate(models):
    points = np.array(model["positions"]).reshape(-1, 3)
    uv = np.array(model["paintUv"]).reshape(-1, 2)
    lo, hi = points.min(axis=0), points.max(axis=0)
    screen = 4 + (points[:, :2] - lo[:2]) / (hi[:2] - lo[:2]) * (size - 9)
    screen[:, 1] = size - 1 - screen[:, 1]
    canvas = np.zeros((size, size, 4), dtype=np.uint8)
    depth = np.full((size, size), -np.inf)
    for ids in np.array(model["index"]).reshape(-1, 3):
        a, b, c = screen[ids]
        x0, y0 = np.floor(np.minimum.reduce([a, b, c])).astype(int)
        x1, y1 = np.ceil(np.maximum.reduce([a, b, c])).astype(int)
        y, x = np.mgrid[y0:y1+1, x0:x1+1]
        ab, ac = b-a, c-a
        det = ab[0]*ac[1] - ab[1]*ac[0]
        if abs(det) < 1e-8:
            continue
        u = ((x-a[0])*ac[1] - (y-a[1])*ac[0]) / det
        v = (ab[0]*(y-a[1]) - ab[1]*(x-a[0])) / det
        weights = np.stack([1-u-v, u, v], axis=-1)
        z = weights @ points[ids, 2]
        coords = np.clip(weights @ uv[ids], 0, 1)
        colors = ink[((1-coords[:,:,1])*(ink.shape[0]-1)).astype(int),
                     (coords[:,:,0]*(ink.shape[1]-1)).astype(int)].copy()
        if model["twigSide"][int(ids[0])] < 1.5:
            colors[:] = (137, 130, 106, 255)
        visible = (weights.min(axis=-1) >= 0) & (colors[:,:,3] >= 92) & (z > depth[y,x])
        canvas[y[visible], x[visible]] = colors[visible]
        depth[y[visible], x[visible]] = z[visible]
    col, row = number % 2, number // 2
    atlas.paste(Image.fromarray(canvas), (col*size, row*size))
    pos, tex = [], []
    for x in [lo[0], 0, hi[0]]:
        # Наклон каждой половины следует исходным листьям.
        half = points[points[:,0]*x > 0] if x else points
        slope = np.linalg.lstsq(half[:,[0]], half[:,2] + .24*half[:,1], rcond=None)[0][0]
        for y in [lo[1], hi[1]]:
            pos.extend([x, y, slope*x - .24*y])
            s, t = 4.5 + (np.array([x,y])-lo[:2])/(hi[:2]-lo[:2])*(size-9)
            tex.extend([(col+s/size)/2, (1-row+t/size)/2])
    cards.append(dict(positions=pos, uv=tex, index=[0,2,1,1,2,3,2,4,3,3,4,5]))
atlas.save(folder / "folded.webp", lossless=True)
(folder / "folded.json").write_text(json.dumps(cards, separators=(",", ":")))
