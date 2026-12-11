# Notch Quran (Windows 10/11)

A 100% offline, ultra-lightweight **Windows 10/11** Quran player living in a top-center floating "notch" pill—with an expandable desktop reader window—built with **Tauri v2** (TypeScript + Rust).

## Features

- **System Tray Utility**: Runs quietly in the Windows System Tray without cluttering your taskbar.
- **Top-Center Floating Pill**:
  - **Idle / Paused**: Subtle translucent pill centered at the top edge of your primary monitor.
  - **Playing**: Symmetrical wings—animated waveform bars on the left, current Surah name on the right.
  - **Hover vs. Global Shortcut**: Hover (~200ms) to peek and auto-collapse (~400ms), or press **`Alt + Q`** (customizable in Settings) to pin the drawer open until pressing **`Alt + Q`** again or **`Esc`**.
- **Expandable Desktop Window (`⤢`)**: Pop out a resizable standalone reader window while keeping playback running seamlessly in the top pill when closed.
- **100% Offline English Reader & Audio**:
  - Full Hilali & Khan English translation (6,236 verses across all 114 surahs).
  - Real-time `#113333` Storm Green active verse highlight, smooth auto-scroll, click-to-jump, and hover copy (`"<text>" — Surah X:Y`).
  - 3 built-in offline reciters (**Abu Bakr al-Shatri**, **Maher al-Muaiqly**, **Yasser al-Dosari**) + offline custom reciter alignment via embedded **MunajjamEngine** (`munajjam-cli.exe` + quantized Quran Whisper + `ffmpeg.exe`) or `.zip` reciter packs.

---

## Installation (Windows 10/11)

1. Download **`Notch-Quran_1.0.0_x64-setup.exe`** (or the portable `.zip`) from [**Releases**](../../releases).
2. Run the installer. If Windows SmartScreen appears, click **More info → Run anyway**.
3. Look at the top-center of your screen for the pill, or press **`Alt + Q`** to open the drawer.

---

## Building from Source

### Prerequisites
- **Node.js 20+**
- **Rust (stable)**
- **Python 3.11+** (only needed on Windows if building `MunajjamEngine`)

### Local Development Preview (macOS / Windows)
```bash
npm install
npm run tauri dev
```

### Build Windows Installer (via GitHub Actions)
Push to `main` or trigger the **Build Windows Installer** workflow in `.github/workflows/build-windows.yml` to freeze `MunajjamEngine` and produce the NSIS `.exe` installer and portable `.zip`.
