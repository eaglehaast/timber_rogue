"""Собрать малополигональный побег по внешнему alpha-силуэту."""
import argparse
import json
import struct
import subprocess
import tempfile
import zlib
from pathlib import Path


def clip(polygon, nx, ny, limit):
    result = []
    for i, current in enumerate(polygon):
        previous = polygon[i-1]
        a = nx*previous[0]+ny*previous[1]-limit
        b = nx*current[0]+ny*current[1]-limit
        if (a < 0) != (b < 0):
            t = a/(a-b)
            result.append((previous[0]+t*(current[0]-previous[0]),
                           previous[1]+t*(current[1]-previous[1])))
        if b >= 0:
            result.append(current)
    return result


def polygon_area(polygon):
    return abs(sum(polygon[i-1][0]*p[1]-p[0]*polygon[i-1][1]
                   for i, p in enumerate(polygon)))/2


def paeth(a, b, c):
    p = a+b-c
    pa, pb, pc = abs(p-a), abs(p-b), abs(p-c)
    return a if pa <= pb and pa <= pc else b if pb <= pc else c


def read_png(path):
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("sips не создал PNG")
    pos = 8
    width = height = None
    compressed = []
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos+4])[0]
        kind = data[pos+4:pos+8]
        body = data[pos+8:pos+8+length]
        pos += 12+length
        if kind == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if depth != 8 or color != 6 or interlace != 0:
                raise ValueError("Ожидался 8-bit RGBA PNG без interlace")
        elif kind == b"IDAT":
            compressed.append(body)
        elif kind == b"IEND":
            break
    if not width or not height:
        raise ValueError("PNG не содержит IHDR")
    raw = zlib.decompress(b"".join(compressed))
    stride = width*4
    pixels = bytearray(height*stride)
    previous = bytearray(stride)
    offset = 0
    for y in range(height):
        filter_type = raw[offset]
        offset += 1
        scan = raw[offset:offset+stride]
        offset += stride
        row = bytearray(stride)
        for i, value in enumerate(scan):
            left = row[i-4] if i >= 4 else 0
            above = previous[i]
            upper_left = previous[i-4] if i >= 4 else 0
            if filter_type == 0:
                result = value
            elif filter_type == 1:
                result = value+left
            elif filter_type == 2:
                result = value+above
            elif filter_type == 3:
                result = value+(left+above)//2
            elif filter_type == 4:
                result = value+paeth(left, above, upper_left)
            else:
                raise ValueError("Неизвестный PNG filter")
            row[i] = result & 255
        pixels[y*stride:(y+1)*stride] = row
        previous = row
    return width, height, pixels


def source_normals(model):
    vertices = [model["positions"][i:i+3] for i in range(0, len(model["positions"]), 3)]
    normals = [[0.0, 0.0, 0.0] for _ in vertices]
    for i in range(0, len(model["index"]), 3):
        a, b, c = model["index"][i:i+3]
        ab = [vertices[b][j]-vertices[a][j] for j in range(3)]
        ac = [vertices[c][j]-vertices[a][j] for j in range(3)]
        n = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2],
             ab[0]*ac[1]-ab[1]*ac[0]]
        for vertex in (a, b, c):
            normals[vertex] = [normals[vertex][j]+n[j] for j in range(3)]
    for normal in normals:
        length = sum(value*value for value in normal)**.5
        if not length:
            raise ValueError("В исходной складке вырожденная нормаль")
        normal[:] = [value/length for value in normal]
    return vertices, normals


def interpolate_source(model, vertices, normals, u, v):
    uv = model["uv"]
    for i in range(0, len(model["index"]), 3):
        ids = model["index"][i:i+3]
        a, b, c = [(uv[2*j], uv[2*j+1]) for j in ids]
        denominator = (b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
        wa = ((b[1]-c[1])*(u-c[0])+(c[0]-b[0])*(v-c[1]))/denominator
        wb = ((c[1]-a[1])*(u-c[0])+(a[0]-c[0])*(v-c[1]))/denominator
        weights = (wa, wb, 1-wa-wb)
        if min(weights) >= -1e-8:
            return [[sum(weights[k]*values[ids[k]][j] for k in range(3))
                     for j in range(3)] for values in (vertices, normals)]
    raise ValueError("Вершина вне исходной складки: "+str((u, v)))


def main():
    parser = argparse.ArgumentParser(description="Построить 10-треугольный contour по alpha")
    parser.add_argument("--palette", default="folded-dust.webp")
    args = parser.parse_args()

    folder = Path(__file__).resolve().parents[1] / "assets/crown-study"
    palette = folder / args.palette
    if not palette.is_file():
        raise FileNotFoundError("Не найдена palette texture: "+str(palette))

    with tempfile.TemporaryDirectory() as temp:
        png = Path(temp)/"atlas.png"
        subprocess.run(["sips","-s","format","png",str(palette),"--out",str(png)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        width, height, pixels = read_png(png)
    if width != height or width % 2:
        raise ValueError("Palette atlas должен быть квадратом с двумя колонками")
    folded = json.loads((folder/"folded.json").read_text())
    models, coverage = [], []
    for i, card_model in enumerate(folded):
        uv = card_model["uv"]
        x0, x1 = min(uv[::2])*width, max(uv[::2])*width
        y0, y1 = (1-max(uv[1::2]))*height, (1-min(uv[1::2]))*height
        seam = uv[4]*width
        opaque = [(x+.5, y+.5) for y in range(int(y0), int(y1)+1)
                  for x in range(int(x0), int(x1)+1)
                  if x0 <= x+.5 <= x1 and y0 <= y+.5 <= y1
                  and pixels[(y*width+x)*4+3] > 0]
        if not opaque:
            raise ValueError("Нет рисунка в форме "+str(i))
        cuts = [(nx, ny, min(nx*x+ny*y for x, y in opaque)-2)
                for nx, ny in ((1, 1), (-1, 1), (1, -1), (-1, -1))]
        polygon = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        for nx, ny, limit in cuts:
            polygon = clip(polygon, nx, ny, limit)
        halves = [clip(polygon, -1, 0, -seam), clip(polygon, 1, 0, seam)]
        vertices, normals = source_normals(card_model)
        model = {"positions": [], "uv": [], "normal": [], "index": []}
        for half in halves:
            if len(half) < 3:
                raise ValueError("Пустая половина складки "+str(i))
            half.reverse()
            start = len(model["positions"])//3
            for x, y in half:
                u, v = x/width, 1-y/height
                position, normal = interpolate_source(card_model, vertices, normals, u, v)
                model["positions"].extend(position)
                model["normal"].extend(normal)
                model["uv"].extend((u, v))
            for k in range(1, len(half)-1):
                model["index"].extend((start, start+k, start+k+1))
        triangles = len(model["index"])//3
        if not 8 <= triangles <= 12:
            raise ValueError("Форма "+str(i)+": "+str(triangles)+" треугольников, допустимо 8–12")
        for j in range(0, len(model["index"]), 3):
            xs = [model["uv"][2*model["index"][j+k]]*width for k in range(3)]
            if min(xs) < seam-1e-6 and max(xs) > seam+1e-6:
                raise ValueError("Треугольник пересекает складку формы "+str(i))
        counts = {name: {"grouped": 0, "corner": 0, "removed": 0}
                  for name in ("transparent", "partial", "visible")}
        areas = {name: {"grouped": 0.0, "corner": 0.0, "removed": 0.0}
                 for name in counts}
        for y in range(int(y0), int(y1)+1):
            for x in range(int(x0), int(x1)+1):
                px, py = x+.5, y+.5
                if not (x0 <= px <= x1 and y0 <= py <= y1):
                    continue
                alpha = pixels[(y*width+x)*4+3]
                category = "transparent" if alpha == 0 else "partial" if alpha < 92 else "visible"
                kept = all(nx*px+ny*py >= limit-1e-8 for nx, ny, limit in cuts)
                counts[category]["grouped"] += 1
                counts[category]["corner" if kept else "removed"] += 1
                left, right = max(x, x0), min(x+1, x1)
                top, bottom = max(y, y0), min(y+1, y1)
                full_area = (right-left)*(bottom-top)
                cell = [(left, top), (right, top), (right, bottom), (left, bottom)]
                for nx, ny, limit in cuts:
                    cell = clip(cell, nx, ny, limit)
                    if not cell:
                        break
                kept_area = polygon_area(cell)
                areas[category]["grouped"] += full_area
                areas[category]["corner"] += kept_area
                areas[category]["removed"] += full_area-kept_area
        if counts["partial"]["removed"] or counts["visible"]["removed"]:
            raise ValueError("Потерян рисунок формы "+str(i))
        if areas["partial"]["removed"] > 1e-6 or areas["visible"]["removed"] > 1e-6:
            raise ValueError("Потеряна площадь рисунка формы "+str(i))
        models.append(model)
        coverage.append({"form": i, "triangles": triangles, "counts": counts, "areas": areas})
    area_report = {
        "atlas": [width, height],
        "method": "pixel centres and exact polygon intersection with pixel squares; alpha 0, 1-91, 92-255",
        "marginPixelsAlongDiagonal": 2,
        "forms": coverage,
    }
    output = folder/"corner.json"
    output.write_text(json.dumps(models, separators=(",", ":")))
    (folder/"corner-area.json").write_text(json.dumps(area_report, separators=(",", ":")))
    print(output)
    print("models=", len(models),
          "triangles_per_model=", len(models[0]["index"])//3,
          "total_triangles_across_forms=", sum(len(model["index"])//3 for model in models))


if __name__ == "__main__":
    main()
