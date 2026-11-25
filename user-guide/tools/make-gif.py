# Called by capture.mjs: assembles the frames of one GIF demo. Needs Pillow (py -m pip install pillow).
# Usage: py -I make-gif.py gif.json   with {"output": "...gif", "frames": [{"file": "...png", "ms": 900}, ...]}
import json
import sys

from PIL import Image

spec = json.load(open(sys.argv[1], encoding="utf-8"))
frames = [Image.open(f["file"]).convert("RGB") for f in spec["frames"]]
# One palette per frame, no dithering: UI text stays sharp. Pillow stores only what changed between frames.
paletted = [f.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for f in frames]
paletted[0].save(
    spec["output"],
    save_all=True,
    append_images=paletted[1:],
    duration=[f["ms"] for f in spec["frames"]],
    loop=0,
    optimize=True,
    disposal=1,
)
