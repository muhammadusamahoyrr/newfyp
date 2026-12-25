"""Tile out/idea-st/*.png into one contact sheet: python idea-sheet.py OUT [COLS]"""
import sys, glob
from PIL import Image
files = sorted(glob.glob("out/idea-st/*.png")); cols = int(sys.argv[2]) if len(sys.argv) > 2 else 3
ims = [Image.open(f).convert("RGB") for f in files]; w, h = ims[0].size
rows = -(-len(ims) // cols); s = Image.new("RGB", (cols * (w + 6), rows * (h + 6)), "#888")
for i, im in enumerate(ims): s.paste(im, (i % cols * (w + 6), i // cols * (h + 6)))
s.save(sys.argv[1], quality=90)
