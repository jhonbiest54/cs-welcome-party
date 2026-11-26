"""
Generate PWA icons (192x192, 512x512, maskable 512x512, apple-touch-icon 180x180)
and 1200x630 Open Graph social card in Warm White & AWKUM CS Orange.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "public" / "icons"
ICONS_DIR.mkdir(parents=True, exist_ok=True)

CS_BADGE = ROOT / "public" / "images" / "brand" / "cs-awkum-badge.png"
AWKUM_CREST = ROOT / "public" / "images" / "brand" / "awkum-crest.png"
CAMPUS_BG = ROOT / "public" / "images" / "campus" / "awkum-admin-campus.webp"
FONT_BOLD = ROOT / "assets" / "fonts" / "PlusJakartaSans-Bold.ttf"
FONT_REG = ROOT / "assets" / "fonts" / "PlusJakartaSans-Regular.ttf"
FONT_MONO = ROOT / "assets" / "fonts" / "JetBrainsMono-Bold.ttf"


def make_square_icon(size: int, padding_ratio: float = 0.16) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (250, 248, 245, 255))
    draw = ImageDraw.Draw(canvas)

    margin = int(size * 0.06)
    draw.rounded_rectangle(
        [margin, margin, size - margin, size - margin],
        radius=int(size * 0.22),
        fill=(255, 255, 255, 255),
        outline=(234, 88, 12, 225),
        width=max(2, size // 56),
    )

    badge = Image.open(CS_BADGE).convert("RGBA")
    inner_box = int(size * (1 - padding_ratio * 2))
    badge.thumbnail((inner_box, inner_box), Image.Resampling.LANCZOS)
    bx = (size - badge.width) // 2
    by = (size - badge.height) // 2
    canvas.alpha_composite(badge, (bx, by))
    return canvas


def make_og_card():
    W, H = 1200, 630
    base = Image.new("RGBA", (W, H), (250, 248, 245, 255))

    if CAMPUS_BG.exists():
        bg = Image.open(CAMPUS_BG).convert("RGBA")
        scale = max(W / bg.width, H / bg.height)
        bg = bg.resize((int(bg.width * scale), int(bg.height * scale)), Image.Resampling.LANCZOS)
        left = (bg.width - W) // 2
        top = (bg.height - H) // 2
        bg = bg.crop((left, top, left + W, top + H))
        veil = Image.new("RGBA", (W, H), (250, 248, 245, 228))
        base = Image.alpha_composite(bg, veil)

    draw = ImageDraw.Draw(base)

    # Subtle warm orange dot grid
    for y in range(28, H, 28):
        for x in range(28, W, 28):
            draw.ellipse([x - 1, y - 1, x + 1, y + 1], fill=(234, 88, 12, 38))

    # Crisp orange frame
    draw.rounded_rectangle(
        [28, 28, W - 28, H - 28],
        radius=30,
        outline=(234, 88, 12, 165),
        width=3,
    )

    crest_size = 92
    for idx, path in enumerate((AWKUM_CREST, CS_BADGE)):
        if path.exists():
            cx = 76 + idx * 112
            cy = 72
            draw.rounded_rectangle(
                [cx, cy, cx + crest_size, cy + crest_size],
                radius=22,
                fill=(255, 255, 255, 255),
                outline=(231, 223, 212, 255),
                width=2,
            )
            im = Image.open(path).convert("RGBA")
            im.thumbnail((crest_size - 16, crest_size - 16), Image.Resampling.LANCZOS)
            base.alpha_composite(
                im, (cx + (crest_size - im.width) // 2, cy + (crest_size - im.height) // 2)
            )

    f_eyebrow = ImageFont.truetype(str(FONT_MONO), 20) if FONT_MONO.exists() else ImageFont.load_default()
    f_title = ImageFont.truetype(str(FONT_BOLD), 60) if FONT_BOLD.exists() else ImageFont.load_default()
    f_sub = ImageFont.truetype(str(FONT_REG), 28) if FONT_REG.exists() else ImageFont.load_default()
    f_pill = ImageFont.truetype(str(FONT_MONO), 22) if FONT_MONO.exists() else ImageFont.load_default()

    draw.text((76, 206), "DEPARTMENT OF COMPUTER SCIENCE · AWKUM", font=f_eyebrow, fill=(194, 65, 12, 255))
    draw.text((76, 248), "Welcome & Farewell", font=f_title, fill=(15, 23, 42, 255))
    draw.text((76, 320), "Party Registration 2026", font=f_title, fill=(234, 88, 12, 255))
    draw.text((76, 412), "BSCS · BSAI · BSSE · BSCYS  |  Cryptographic QR Entry Pass", font=f_sub, fill=(82, 96, 117, 255))

    pill_overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pill_draw = ImageDraw.Draw(pill_overlay)
    pill_draw.rounded_rectangle([76, 488, 376, 548], radius=16, fill=(234, 88, 12, 255))
    base = Image.alpha_composite(base, pill_overlay)
    draw = ImageDraw.Draw(base)
    draw.text((98, 505), "ENTRY FEE: 2000 PKR", font=f_pill, fill=(255, 255, 255, 255))

    out_path = ROOT / "public" / "og-card.png"
    base.convert("RGB").save(out_path, optimize=True)
    print(f"Generated {out_path.relative_to(ROOT)}")


def main():
    make_square_icon(192, 0.14).save(ICONS_DIR / "icon-192.png", optimize=True)
    make_square_icon(512, 0.14).save(ICONS_DIR / "icon-512.png", optimize=True)
    make_square_icon(512, 0.22).save(ICONS_DIR / "icon-maskable-512.png", optimize=True)
    make_square_icon(180, 0.14).save(ICONS_DIR / "apple-touch-icon.png", optimize=True)
    make_og_card()
    print("Generated all Warm White + Orange PWA icons + OG card cleanly.")


if __name__ == "__main__":
    main()
