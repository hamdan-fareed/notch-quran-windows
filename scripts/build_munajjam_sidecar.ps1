$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$EngineDir = Join-Path $Root "MunajjamEngine"
$ModelDir = Join-Path $EngineDir "model"
$TempDir = Join-Path $Root "build\munajjam-venv"

New-Item -ItemType Directory -Force -Path $EngineDir | Out-Null
New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null

Write-Host "==> Setting up Python build venv..."
python -m venv $TempDir
$Py = Join-Path $TempDir "Scripts\python.exe"
$Pip = Join-Path $TempDir "Scripts\pip.exe"

& $Py -m pip install --upgrade pip
& $Pip install munajjam faster-whisper ctranslate2 transformers huggingface_hub pyinstaller

Write-Host "==> Exporting quantized CTranslate2 Quran Whisper model..."
& $Py -c @"
from ctranslate2.converters import TransformersConverter
from pathlib import Path
out = Path(r'$ModelDir')
converter = TransformersConverter('tarteel-ai/whisper-base-ar-quran')
converter.convert(str(out), quantization='int8', force=True)
"@

Write-Host "==> Freezing munajjam-cli.exe..."
$PyInstaller = Join-Path $TempDir "Scripts\pyinstaller.exe"
& $PyInstaller `
  --noconfirm `
  --onefile `
  --name munajjam-cli `
  --distpath $EngineDir `
  --workpath (Join-Path $Root "build\pyinstaller-work") `
  --specpath (Join-Path $Root "build\pyinstaller-spec") `
  --hidden-import faster_whisper `
  --hidden-import ctranslate2 `
  --hidden-import munajjam `
  (Join-Path $PSScriptRoot "munajjam_cli_entry.py")

Write-Host "==> Downloading static Windows ffmpeg.exe..."
$FfmpegZip = Join-Path $Root "build\ffmpeg-release-essentials.zip"
$FfmpegExtract = Join-Path $Root "build\ffmpeg-extract"
Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $FfmpegZip
Expand-Archive -Path $FfmpegZip -DestinationPath $FfmpegExtract -Force
$FfmpegBin = Get-ChildItem -Path $FfmpegExtract -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
Copy-Item $FfmpegBin.FullName (Join-Path $EngineDir "ffmpeg.exe") -Force

Write-Host "==> MunajjamEngine ready at $EngineDir"
