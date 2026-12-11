#!/usr/bin/env python3
"""
Convert Resources/AppIcon.png into Tauri Windows & macOS icon assets:
  - src-tauri/icons/icon.ico (multi-resolution Windows icon)
  - src-tauri/icons/32x32.png
  - src-tauri/icons/128x128.png
  - src-tauri/icons/128x128@2x.png
  - src-tauri/icons/icon.png (512x512)
  - src-tauri/icons/tray.png (32x32 system tray icon)
"""

from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC_ICON = ROOT / "Resources" / "AppIcon.png"
OUT_DIR = ROOT / "src-tauri" / "icons"


def main() -> None:
    if not SRC_ICON.is_file():
        raise FileNotFoundError(f"Missing source icon: {SRC_ICON}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC_ICON).convert("RGBA")

    png_targets = {
        "32x32.png": (32, 32),
        "128x128.png": (128, 128),
        "128x128@2x.png": (256, 256),
        "icon.png": (512, 512),
        "tray.png": (32, 32),
    }

    for filename, size in png_targets.items():
        resized = img.resize(size, Image.Resampling.LANCZOS)
        resized.save(OUT_DIR / filename, format="PNG")

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img.save(OUT_DIR / "icon.ico", format="ICO", sizes=ico_sizes)
    print(f"Generated Tauri icons in {OUT_DIR}")


if __name__ == "__main__":
    main()
