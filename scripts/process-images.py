"""
Enhance, edit, clean transparency, and compress all user-supplied AWKUM & CS images
for fast loading across Next.js App Router (WebP + transparent PNG crests).
"""

import os
import shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
import pillow_heif

pillow_heif.register_heif_opener()

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_BRAND = ROOT / "public" / "images" / "brand"
PUBLIC_CAMPUS = ROOT / "public" / "images" / "campus"
DESIGN_DIR = ROOT / "design"
RAW_ARCHIVE = ROOT / "assets" / "raw"

for d in (PUBLIC_BRAND, PUBLIC_CAMPUS, DESIGN_DIR, RAW_ARCHIVE):
    d.mkdir(parents=True, exist_ok=True)


def archive_original(src: Path):
    if src.exists():
        dst = RAW_ARCHIVE / src.name
        if not dst.exists():
            shutil.move(str(src), str(dst))
        else:
            src.unlink()


def clean_white_bg_crest(img: Image.Image, threshold: int = 236, softness: int = 24) -> Image.Image:
    """
    Removes near-white studio background from scanned/exported crests while
    preserving interior white highlights inside closed shapes via flood-fill from borders.
    """
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape

    # Compute luminance & saturation to detect outer white canvas cleanly
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    lum = (r * 299 + g * 587 + b * 114) // 1000
    chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)

    # Candidate background pixels: bright and low-chroma
    bg_candidate = (lum >= threshold) & (chroma <= 26)

    # Flood-fill from all 4 image edges so interior white (e.g., inside shield/letters) is kept opaque
    visited = np.zeros((h, w), dtype=bool)
    stack = []
    for x in range(w):
        if bg_candidate[0, x]:
            stack.append((0, x))
        if bg_candidate[h - 1, x]:
            stack.append((h - 1, x))
    for y in range(h):
        if bg_candidate[y, 0]:
            stack.append((y, 0))
        if bg_candidate[y, w - 1]:
            stack.append((y, w - 1))

    while stack:
        cy, cx = stack.pop()
        if cy < 0 or cy >= h or cx < 0 or cx >= w or visited[cy, cx]:
            continue
        if not bg_candidate[cy, cx]:
            continue
        visited[cy, cx] = True
        stack.extend(((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)))

    # Feather the transition zone right next to visited background
    alpha = arr[:, :, 3].copy()
    alpha[visited] = 0

    # Anti-aliased halo cleanup on 1px border around transparent pixels
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    near_bg = (
        padded[:-2, 1:-1]
        | padded[2:, 1:-1]
        | padded[1:-1, :-2]
        | padded[1:-1, 2:]
    ) & (~visited)
    border_lum = lum[near_bg]
    border_alpha = np.clip(255 - ((border_lum - (threshold - softness)) * (255 // max(1, softness))), 0, 255)
    alpha[near_bg] = np.minimum(alpha[near_bg], border_alpha.astype(np.uint8))

    arr[:, :, 3] = alpha
    out = Image.fromarray(arr, mode="RGBA")
    bbox = out.getbbox()
    if bbox:
        out = out.crop(bbox)
    return out


def enhance_photo(img: Image.Image, max_long_edge: int, contrast: float = 1.12, color: float = 1.10, sharpness: float = 1.18, cool_navy_grade: bool = True) -> Image.Image:
    """
    Applies crisp editorial color & micro-contrast enhancement tailored for a
    deep-navy (#0a0f1c) and emerald (#10b981) UI without crushing shadows.
    """
    rgb = ImageOps.exif_transpose(img).convert("RGB")
    w, h = rgb.size
    if max(w, h) > max_long_edge:
        scale = max_long_edge / max(w, h)
        rgb = rgb.resize((int(round(w * scale)), int(round(h * scale))), Image.Resampling.LANCZOS)

    # Gentle autocontrast with 0.5% clipping to restore dynamic range
    rgb = ImageOps.autocontrast(rgb, cutoff=0.5)
    rgb = ImageEnhance.Contrast(rgb).enhance(contrast)
    rgb = ImageEnhance.Color(rgb).enhance(color)
    rgb = ImageEnhance.Sharpness(rgb).enhance(sharpness)

    if cool_navy_grade:
        arr = np.array(rgb, dtype=np.float32)
        # Subtle emerald-navy split tone in deep shadows, clean warm highlights
        lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
        shadow_w = np.clip(1.0 - lum * 1.8, 0.0, 1.0)[:, :, None]
        arr[:, :, 0] = np.clip(arr[:, :, 0] - shadow_w[:, :, 0] * 4.0, 0, 255)
        arr[:, :, 1] = np.clip(arr[:, :, 1] + shadow_w[:, :, 0] * 3.0, 0, 255)
        arr[:, :, 2] = np.clip(arr[:, :, 2] + shadow_w[:, :, 0] * 8.0, 0, 255)
        rgb = Image.fromarray(arr.astype(np.uint8), mode="RGB")

    # Subtle unsharp mask for crisp retina clarity after resize
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.1, percent=65, threshold=3))
    return rgb


def report(name: str, src_bytes: int, dst: Path):
    dst_bytes = dst.stat().st_size
    pct = 100.0 * (1.0 - dst_bytes / max(1, src_bytes))
    print(f"  -> {dst.relative_to(ROOT)} ({dst_bytes // 1024} KB, {pct:+.1f}% vs raw {src_bytes // 1024} KB)")


def main():
    print("Processing AWKUM CS assets...")

    # 1. Pass design template -> design/Pass_CS-2026-001.png
    pass_src = ROOT / "Pass_CS-2026-001.png"
    if pass_src.exists():
        shutil.copy2(pass_src, DESIGN_DIR / "Pass_CS-2026-001.png")
        archive_original(pass_src)
        print(f"  -> design/Pass_CS-2026-001.png preserved ({(DESIGN_DIR / 'Pass_CS-2026-001.png').stat().st_size // 1024} KB)")

    # 2. AWKUM University Crest -> clean transparent PNG & WebP
    awkum_src = ROOT / "Abdul-Wali-Khan-University-Logo.png"
    if awkum_src.exists():
        raw_sz = awkum_src.stat().st_size
        im = Image.open(awkum_src)
        cleaned = clean_white_bg_crest(im, threshold=242, softness=20)
        cleaned = ImageEnhance.Color(cleaned).enhance(1.12)
        cleaned = ImageEnhance.Sharpness(cleaned).enhance(1.15)
        cleaned.thumbnail((512, 512), Image.Resampling.LANCZOS)
        png_out = PUBLIC_BRAND / "awkum-crest.png"
        webp_out = PUBLIC_BRAND / "awkum-crest.webp"
        cleaned.save(png_out, optimize=True)
        cleaned.save(webp_out, format="WEBP", quality=88, method=6)
        report("awkum-crest", raw_sz, png_out)
        report("awkum-crest", raw_sz, webp_out)
        archive_original(awkum_src)

    # 3. CS AWKUM Badge -> remove white background/halo, crisp edge & color boost
    cs_src = ROOT / "CS AWKUM LOGO.png"
    if cs_src.exists():
        raw_sz = cs_src.stat().st_size
        im = Image.open(cs_src)
        cleaned = clean_white_bg_crest(im, threshold=232, softness=28)
        cleaned = ImageEnhance.Contrast(cleaned).enhance(1.08)
        cleaned = ImageEnhance.Color(cleaned).enhance(1.12)
        cleaned = ImageEnhance.Sharpness(cleaned).enhance(1.20)
        cleaned.thumbnail((512, 512), Image.Resampling.LANCZOS)
        png_out = PUBLIC_BRAND / "cs-awkum-badge.png"
        webp_out = PUBLIC_BRAND / "cs-awkum-badge.webp"
        cleaned.save(png_out, optimize=True)
        cleaned.save(webp_out, format="WEBP", quality=88, method=6)
        report("cs-awkum-badge", raw_sz, png_out)
        report("cs-awkum-badge", raw_sz, webp_out)
        archive_original(cs_src)

    # 4. HEIC Group Welcome Photo (5712x4284 -> enhanced 1920w desktop + 960w mobile WebP)
    heic_src = ROOT / "2026_10_23_10_49_39_IMG_0084.HEIC"
    if heic_src.exists():
        raw_sz = heic_src.stat().st_size
        im = Image.open(heic_src)
        desktop = enhance_photo(im, max_long_edge=1920, contrast=1.10, color=1.12, sharpness=1.15)
        mobile = enhance_photo(im, max_long_edge=960, contrast=1.10, color=1.12, sharpness=1.18)
        d_out = PUBLIC_CAMPUS / "cs-courtyard-welcome.webp"
        m_out = PUBLIC_CAMPUS / "cs-courtyard-welcome-mobile.webp"
        desktop.save(d_out, format="WEBP", quality=82, method=6)
        mobile.save(m_out, format="WEBP", quality=80, method=6)
        report("cs-courtyard-welcome", raw_sz, d_out)
        report("cs-courtyard-welcome-mobile", raw_sz, m_out)
        archive_original(heic_src)

    # 5. CS Department Red-Brick Building WebP
    cs_bld_src = next(ROOT.glob("AWKUM Computer Science Department*.webp"), None)
    if cs_bld_src and cs_bld_src.exists():
        raw_sz = cs_bld_src.stat().st_size
        im = Image.open(cs_bld_src)
        enhanced = enhance_photo(im, max_long_edge=1600, contrast=1.08, color=1.06, sharpness=1.15)
        out = PUBLIC_CAMPUS / "cs-department-building.webp"
        enhanced.save(out, format="WEBP", quality=82, method=6)
        report("cs-department-building", raw_sz, out)
        archive_original(cs_bld_src)

    # 6. AWKUM Administration Building (01.jpg) -> enhanced 1920w hero-ready WebP
    admin_src = ROOT / "01.jpg"
    if admin_src.exists():
        raw_sz = admin_src.stat().st_size
        im = Image.open(admin_src)
        enhanced = enhance_photo(im, max_long_edge=1920, contrast=1.14, color=1.14, sharpness=1.22)
        out = PUBLIC_CAMPUS / "awkum-admin-campus.webp"
        enhanced.save(out, format="WEBP", quality=84, method=6)
        report("awkum-admin-campus", raw_sz, out)
        archive_original(admin_src)

    print("Image enhancement & compression complete!")


if __name__ == "__main__":
    main()
