"""Make web-sized WebP copies of the site's PNG artwork.

Originals are never modified: each PNG gets a sibling .webp, which is what
the site loads. Re-run after adding or replacing artwork:

    .venv\\Scripts\\python.exe tools\\optimize_images.py

Rules (longest side, in pixels):
  pins            1200   (shown at a few hundred px; 1200 stays sharp on 2x/3x screens)
  collector cards 1600   (shown large in the zoom carousel)
  card backers    1400   (background art behind story pins)
  logos           kept full size, lossless (no quality change at all)
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
QUALITY = 90  # visually identical to the PNG for flat-colour illustration

# Nudges (in output pixels) that put a drawing's visual centre in the middle
# of its image, so pins sit centred on their cards.
SHIFTS = {}

# Pins re-cut onto a square canvas the drawing fills (with a small margin),
# centred on its visual weight, so they show as large as the square pins.
SQUARE = {"assets/pins/POWNCE001.png"}
SQUARE_MARGIN = 0.04


def square_fit(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    alpha = im.getchannel("A")
    box = alpha.point(lambda v: 255 if v > 16 else 0).getbbox()
    small = alpha.resize((max(1, im.width // 4), max(1, im.height // 4)))
    px = small.load()
    tot = sx = sy = 0
    for y in range(small.height):
        for x in range(small.width):
            v = px[x, y]
            if v > 16:
                tot += v
                sx += v * x
                sy += v * y
    cx, cy = sx / tot * 4, sy / tot * 4
    half = max(cx - box[0], box[2] - cx, cy - box[1], box[3] - cy)
    side = int(round(2 * half * (1 + SQUARE_MARGIN)))
    out = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    out.paste(im, (int(round(side / 2 - cx)), int(round(side / 2 - cy))), im)
    return out

JOBS = [
    # (file, max longest side or None to keep size, lossless)
    ("assets/pins/POWNCE001.png", 1200, False),
    ("assets/pins/apple.png", 1200, False),
    ("assets/pins/orange.png", 1200, False),
    ("assets/pins/orchard.png", 1200, False),
    ("assets/pins/salem.png", 1200, False),
    ("assets/pins/cards/AppleCharacterCardFront.png", 1600, False),
    ("assets/pins/cards/AppleCharacterCardBack.png", 1600, False),
    ("assets/pins/cards/RanklessStoryCardFront.png", 1600, False),
    ("assets/pins/cards/RanklessStoryCardBack.png", 1600, False),
    ("assets/StoryBacker2.png", 1400, False),
    ("assets/CharacterBacker2.png", 1400, False),
    ("assets/pins/Logo.png", None, True),
    ("assets/pins/Logo_White.png", None, True),
]


def convert(rel: str, max_side: int | None, lossless: bool) -> tuple[int, int, tuple, tuple]:
    src = ROOT / rel
    dst = src.with_suffix(".webp")
    with Image.open(src) as im:
        im.load()
        before_size = im.size
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA")
        if rel in SQUARE:
            im = square_fit(im)
        if max_side and max(im.size) > max_side:
            scale = max_side / max(im.size)
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        dx, dy = SHIFTS.get(rel, (0, 0))
        if dx or dy:
            im = im.convert("RGBA")
            moved = Image.new("RGBA", im.size, (0, 0, 0, 0))
            moved.paste(im, (dx, dy), im)
            im = moved
        if lossless:
            im.save(dst, "WEBP", lossless=True, quality=100, method=6)
        else:
            # exact=True keeps colours under transparent pixels, avoiding fringes on edges
            im.save(dst, "WEBP", quality=QUALITY, method=6, exact=True)
        after_size = im.size
    return src.stat().st_size, dst.stat().st_size, before_size, after_size


def main() -> None:
    total_before = total_after = 0
    for rel, max_side, lossless in JOBS:
        before, after, dims_before, dims_after = convert(rel, max_side, lossless)
        total_before += before
        total_after += after
        print(
            f"{rel:<48} {dims_before[0]}x{dims_before[1]} -> {dims_after[0]}x{dims_after[1]}"
            f"  {before / 1024:7.0f} KB -> {after / 1024:5.0f} KB  (-{100 - after * 100 / before:.0f}%)"
        )
    print(f"\nTotal: {total_before / 1048576:.1f} MB -> {total_after / 1048576:.2f} MB "
          f"(-{100 - total_after * 100 / total_before:.0f}%)")


if __name__ == "__main__":
    main()
