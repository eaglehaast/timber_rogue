from pathlib import Path
from random import Random
from math import sin, cos, pi
from PIL import Image, ImageDraw, ImageFilter, ImageColor
import numpy as np

out = Path(__file__).resolve().parents[1] / "assets/crown-study"
out.mkdir(exist_ok=True)
rng = Random(271)
size = 512
# У опытов с акварелью общая ветвь: меняем краску и сухость края независимо.
wash_atlases = {name: Image.new("RGBA", (size * 2, size * 2))
                for name in ("wash-green", "wash-dry", "wash-green-dry")}
green_ochre = ["#344838", "#506348", "#657744", "#839350", "#a9aa66", "#b9a364"]

def finish_wash(image, grain, soft):
    if soft:
        image = Image.blend(image, image.filter(ImageFilter.GaussianBlur(3.2)), .58)
    values = np.array(image).astype(float)
    values[:, :, :3] = np.clip(values[:, :, :3] + grain, 0, 255)
    return Image.fromarray(values.astype("uint8"))

for style in ("branch", "wash"):
    atlas = Image.new("RGBA", (size * 2, size * 2))
    for cell in range(4):
        art = Image.new("RGBA", (size, size))
        draw = ImageDraw.Draw(art)
        inks = ["#485d59", "#617858", "#85945e", "#a0ab71", "#bdc28c", "#ced39c"]
        if style == "wash":
            inks = ["#536c73", "#728c79", "#96aa80", "#b9bb83", "#ced09a", "#e3d99b"]
        def spray(x, y, angle, length, depth):
            end = (x + length * cos(angle), y + length * sin(angle))
            draw.line([(x, y), end], fill="#656348", width=max(1, depth))
            nodes = 3 if style == 'branch' else 5
            for node in range(1, nodes + 1):
                at = node / (nodes + 1)
                px, py = x + (end[0]-x)*at, y + (end[1]-y)*at
                for side in (-1, 1):
                    turn = angle + side * rng.uniform(.58, 1.12)
                    if depth > 1:
                        spray(px, py, turn, length*rng.uniform(.31,.53), depth-1)
                    else:
                        radius = rng.uniform(10, 22) if style == "branch" else rng.uniform(16, 31)
                        width = radius*rng.uniform(.3,.57)
                        shade = max(0,min(5,round(3.7-py/200+rng.uniform(-1.7,1.9))))
                        points = []
                        for step in range(18):
                            phase = step*pi/9
                            along = radius*(1+cos(phase))
                            across = width*sin(phase)*(1+.09*sin(phase*7))
                            points.append((px+along*cos(turn)-across*sin(turn), py+along*sin(turn)+across*cos(turn)))
                        draw.polygon(points,fill=inks[shade])
                        if style == "branch" or rng.random()<.15:
                            draw.line([(px,py),(px+radius*1.4*cos(turn),py+radius*1.4*sin(turn))],fill=inks[max(0,shade-1)])
            return end
        spray(248,478,-pi/2+rng.uniform(-.1,.1),315,3)
        if style == "wash":
            grain = np.random.default_rng(cell).normal(0,4,(size,size,1))
            original = np.array(art)
            recolored = original.copy()
            for old, new in zip(inks, green_ochre):
                mask = np.all(original[:, :, :3] == ImageColor.getrgb(old), axis=2)
                recolored[mask, :3] = ImageColor.getrgb(new)
            green = Image.fromarray(recolored)
            for name, image, soft in (("wash-green", green, True), ("wash-dry", art, False),
                                      ("wash-green-dry", green, False)):
                wash_atlases[name].paste(finish_wash(image, grain, soft),
                                         ((cell%2)*size,(cell//2)*size))
            art = finish_wash(art, grain, True)
        atlas.paste(art,((cell%2)*size,(cell//2)*size))
    atlas.save(out/(style+".webp"),quality=92,method=6)

for name, atlas in wash_atlases.items():
    atlas.save(out/(name+".webp"),quality=92,method=6)
