#!/usr/bin/env python3
"""
Offline Munajjam CLI sidecar for Notch Quran.
Uses Itqan-community/Munajjam + faster-whisper (CTranslate2) + automatic drift correction.
Runs strictly offline (HF_HUB_OFFLINE=1) using the bundled model directory and static ffmpeg.
Emits structured JSON progress lines to stdout.
"""

import argparse
import json
import multiprocessing
import os
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import List


def emit(stage: str, surah: int, progress: float, message: str) -> None:
    payload = {
        "stage": stage,
        "surah": surah,
        "progress": round(min(max(progress, 0.0), 1.0), 4),
        "message": message,
    }
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def resolve_ffmpeg(explicit_path: str | None) -> str:
    if explicit_path and Path(explicit_path).is_file():
        return explicit_path
    exe_dir = Path(sys.executable).resolve().parent
    for name in ("ffmpeg.exe", "ffmpeg"):
        sibling = exe_dir / name
        if sibling.is_file():
            return str(sibling)
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise RuntimeError("Bundled ffmpeg binary not found.")


def convert_to_wav_16k(ffmpeg_bin: str, input_audio: Path, wav_out: Path) -> float:
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-loglevel",
            "error",
            "-err_detect",
            "ignore_err",
            "-i",
            str(input_audio),
            "-vn",
            "-sn",
            "-dn",
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(wav_out),
        ],
        check=True,
    )
    with wave.open(str(wav_out), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def transcode_to_m4a(
    ffmpeg_bin: str,
    input_audio: Path,
    m4a_out: Path,
    wav_fallback: Path | None = None,
) -> None:
    m4a_out.parent.mkdir(parents=True, exist_ok=True)
    errors: List[str] = []

    attempts: List[List[str]] = [
        [
            ffmpeg_bin, "-y", "-loglevel", "error", "-err_detect", "ignore_err",
            "-i", str(input_audio),
            "-vn", "-sn", "-dn", "-map", "0:a:0", "-map_metadata", "-1",
            "-c:a", "aac_at", "-b:a", "32k", "-ac", "1", "-ar", "44100",
            "-movflags", "+faststart", str(m4a_out),
        ],
        [
            ffmpeg_bin, "-y", "-loglevel", "error", "-err_detect", "ignore_err",
            "-i", str(input_audio),
            "-vn", "-sn", "-dn", "-map", "0:a:0", "-map_metadata", "-1",
            "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-ar", "44100",
            "-movflags", "+faststart", str(m4a_out),
        ],
    ]

    if wav_fallback and wav_fallback.is_file():
        attempts.append([
            ffmpeg_bin, "-y", "-loglevel", "error",
            "-i", str(wav_fallback),
            "-c:a", "aac", "-b:a", "48k", "-ac", "1", "-ar", "44100",
            "-movflags", "+faststart", str(m4a_out),
        ])
        if Path("/usr/bin/afconvert").is_file():
            attempts.append([
                "/usr/bin/afconvert", "-f", "m4af", "-d", "aac",
                "-b", "48000", "-c", "1", str(wav_fallback), str(m4a_out),
            ])

    for cmd in attempts:
        proc = subprocess.run(cmd, capture_output=True, text=True)
        if proc.returncode == 0 and m4a_out.is_file() and m4a_out.stat().st_size > 0:
            return
        err_msg = (proc.stderr or proc.stdout or f"exit {proc.returncode}").strip()
        errors.append(err_msg)

    raise RuntimeError(f"Failed to transcode audio to {m4a_out}: {' | '.join(errors)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Notch Quran Offline Munajjam CLI")
    parser.add_argument("--audio", required=True, type=Path, help="Input .mp3/.m4a/.wav file")
    parser.add_argument("--surah", required=True, type=int, help="Surah number (1-114)")
    parser.add_argument("--model-dir", required=True, type=Path, help="Bundled CTranslate2 Whisper model directory")
    parser.add_argument("--out-audio", required=True, type=Path, help="Output .m4a path")
    parser.add_argument("--out-timestamps", required=True, type=Path, help="Output ayah timestamps JSON path")
    parser.add_argument("--ffmpeg", required=False, default=None, help="Path to bundled static ffmpeg")
    args = parser.parse_args()

    # Enforce strict offline operation
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_DATASETS_OFFLINE"] = "1"

    ffmpeg_bin = resolve_ffmpeg(args.ffmpeg)
    os.environ["PATH"] = f"{Path(ffmpeg_bin).parent}{os.pathsep}{os.environ.get('PATH', '')}"

    from pydub import AudioSegment
    AudioSegment.converter = ffmpeg_bin

    from faster_whisper import WhisperModel
    from munajjam.core import Aligner
    from munajjam.core.arabic import detect_segment_type
    from munajjam.data import load_surah_ayahs
    from munajjam.models import Segment
    from munajjam.transcription.silence import detect_silences

    surah_id = args.surah
    if not (1 <= surah_id <= 114):
        raise ValueError(f"Invalid surah number: {surah_id}")

    emit("decoding", surah_id, 0.05, f"Preparing Surah {surah_id} audio...")

    with tempfile.TemporaryDirectory() as tmpdir:
        wav_path = Path(tmpdir) / f"{surah_id:03d}.wav"
        duration_sec = max(1.0, convert_to_wav_16k(ffmpeg_bin, args.audio, wav_path))

        emit("transcribing", surah_id, 0.12, f"Loading offline model for Surah {surah_id}...")
        model = WhisperModel(
            str(args.model_dir),
            device="cpu",
            compute_type="int8",
            local_files_only=True,
        )

        raw_segments, _ = model.transcribe(
            str(wav_path),
            beam_size=5,
            language="ar",
            word_timestamps=True,
        )

        segments: List[Segment] = []
        for s in raw_segments:
            text = s.text.strip()
            seg_type, seg_id = detect_segment_type(text)
            segments.append(
                Segment(
                    id=seg_id,
                    surah_id=surah_id,
                    start=round(s.start, 2),
                    end=round(s.end, 2),
                    text=text,
                    type=seg_type,
                )
            )
            frac = min(1.0, max(0.0, s.end / duration_sec))
            emit(
                "transcribing",
                surah_id,
                0.15 + frac * 0.50,
                f"Transcribing Surah {surah_id} ({int(frac * 100)}%)...",
            )

        emit("aligning", surah_id, 0.70, f"Detecting pauses & aligning Surah {surah_id}...")
        silences = detect_silences(wav_path)
        ayahs = load_surah_ayahs(surah_id)

        aligner = Aligner(
            audio_path=str(wav_path),
            strategy="auto",
            fix_drift=True,
            fix_overlaps=True,
            energy_snap=True,
        )
        results = aligner.align(segments, ayahs, silences_ms=silences)

        emit("transcoding", surah_id, 0.88, f"Packaging offline audio for Surah {surah_id}...")
        transcode_to_m4a(ffmpeg_bin, args.audio, args.out_audio, wav_fallback=wav_path)

        # Build sorted monotonic millisecond timestamps
        by_ayah = {}
        for r in results:
            num = r.ayah.ayah_number
            start_ms = max(0, int(round(r.start_time * 1000.0)))
            end_ms = max(start_ms + 100, int(round(r.end_time * 1000.0)))
            by_ayah[num] = {"ayah": num, "start_ms": start_ms, "end_ms": end_ms}

        total_ms = int(round(duration_sec * 1000.0))
        ordered: List[dict] = []
        cursor_ms = 0
        for ayah in ayahs:
            num = ayah.ayah_number
            if num in by_ayah:
                entry = by_ayah[num]
                start_ms = max(cursor_ms, entry["start_ms"])
                end_ms = max(start_ms + 50, entry["end_ms"])
            else:
                start_ms = cursor_ms
                end_ms = min(total_ms, start_ms + 1000)
            ordered.append({"ayah": num, "start_ms": start_ms, "end_ms": end_ms})
            cursor_ms = end_ms

        args.out_timestamps.parent.mkdir(parents=True, exist_ok=True)
        args.out_timestamps.write_text(json.dumps(ordered, ensure_ascii=False), encoding="utf-8")

        emit("done", surah_id, 1.0, f"Aligned Surah {surah_id} ({len(ordered)} ayahs)")


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
