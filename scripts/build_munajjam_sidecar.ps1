$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$BuildDir = Join-Path $Root "build"
$EngineDir = Join-Path $Root "MunajjamEngine"
$ModelDir = Join-Path $EngineDir "model"
$TempDir = Join-Path $BuildDir "munajjam-venv"
$MunajjamSrc = Join-Path $BuildDir "Munajjam-src"

New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null
New-Item -ItemType Directory -Force -Path $EngineDir | Out-Null
New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null

Write-Host "==> [1/5] Setting up Python build venv..."
python -m venv $TempDir
$Py = Join-Path $TempDir "Scripts\python.exe"
$Pip = Join-Path $TempDir "Scripts\pip.exe"

& $Py -m pip install --upgrade pip

Write-Host "==> [2/5] Cloning Itqan-community/Munajjam & installing dependencies..."
if (-not (Test-Path (Join-Path $MunajjamSrc "munajjam"))) {
  if (Test-Path $MunajjamSrc) { Remove-Item -Recurse -Force $MunajjamSrc }
  git clone --depth 1 https://github.com/Itqan-community/Munajjam.git $MunajjamSrc
}

& $Pip install --no-deps -e (Join-Path $MunajjamSrc "munajjam")
& $Pip install `
  "pydantic>=2.0.0" `
  "pydantic-settings>=2.0.0" `
  "numpy>=1.24.0,<2.0.0" `
  "scipy>=1.10.0" `
  "librosa>=0.10.0" `
  "pydub>=0.25.1" `
  "rapidfuzz>=3.0.0" `
  "soundfile>=0.12.0" `
  "faster-whisper>=1.0.0" `
  "ctranslate2>=4.0.0" `
  "huggingface_hub>=0.20.0" `
  "pyinstaller>=6.0.0" `
  "imageio-ffmpeg>=0.5.0" `
  "transformers>=4.36.0" `
  "torch>=2.1.0"

Write-Host "==> [3/5] Exporting quantized CTranslate2 Quran Whisper model..."
$Ct2Converter = Join-Path $TempDir "Scripts\ct2-transformers-converter.exe"
$ModelBin = Join-Path $ModelDir "model.bin"
if (-not (Test-Path $ModelBin)) {
  try {
    & $Ct2Converter `
      --model "tarteel-ai/whisper-base-ar-quran" `
      --output_dir $ModelDir `
      --quantization int8 `
      --force `
      --copy_files preprocessor_config.json tokenizer_config.json special_tokens_map.json added_tokens.json normalizer.json vocab.json merges.txt
  } catch {
    Write-Host "ct2-transformers-converter failed, falling back to OdyAsh/faster-whisper-base-ar-quran..."
    & $Py -c "from huggingface_hub import snapshot_download; snapshot_download('OdyAsh/faster-whisper-base-ar-quran', local_dir=r'$ModelDir')"
  }
}

$TokenizerJson = Join-Path $ModelDir "tokenizer.json"
if (-not (Test-Path $TokenizerJson)) {
  Write-Host "==> Generating offline tokenizer.json for faster-whisper..."
  & $Py -c "from transformers import WhisperTokenizerFast; tok = WhisperTokenizerFast.from_pretrained('tarteel-ai/whisper-base-ar-quran'); tok.save_pretrained(r'$ModelDir')"
}

Write-Host "==> [4/5] Freezing munajjam-cli.exe..."
$PyInstaller = Join-Path $TempDir "Scripts\pyinstaller.exe"
& $PyInstaller `
  --noconfirm `
  --clean `
  --onefile `
  --name munajjam-cli `
  --distpath $EngineDir `
  --workpath (Join-Path $BuildDir "pyinstaller-work") `
  --specpath (Join-Path $BuildDir "pyinstaller-spec") `
  --collect-data munajjam `
  --collect-data faster_whisper `
  --collect-all ctranslate2 `
  --exclude-module torch `
  --exclude-module torchvision `
  --exclude-module torchaudio `
  --exclude-module transformers `
  --exclude-module sherpa_onnx `
  --exclude-module matplotlib `
  --exclude-module tkinter `
  --exclude-module PyQt5 `
  --exclude-module PySide6 `
  --exclude-module IPython `
  --exclude-module pandas `
  --exclude-module onnxruntime `
  --exclude-module sklearn `
  --exclude-module hf_xet `
  (Join-Path $PSScriptRoot "munajjam_cli_entry.py")

Write-Host "==> [5/5] Copying static Windows ffmpeg.exe..."
$FfmpegSrc = (& $Py -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())").Trim()
Copy-Item $FfmpegSrc (Join-Path $EngineDir "ffmpeg.exe") -Force

Write-Host "==> MunajjamEngine ready at $EngineDir"
