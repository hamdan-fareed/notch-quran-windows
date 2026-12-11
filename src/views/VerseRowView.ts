import type { Verse } from "../models/quran";
import { bridge } from "../services/bridge";
import { playClickSound } from "../services/soundEffects";

const COPY_SVG = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>`;
const CHECK_SVG = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-6.5"/></svg>`;

export function createVerseRow(params: {
  verse: Verse;
  surahId: number;
  surahName: string;
  isActive: boolean;
  isSoundEnabled: () => boolean;
  onSelect: (ayah: number) => void;
}): HTMLElement {
  const { verse, surahId, surahName, isActive, isSoundEnabled, onSelect } = params;

  const row = document.createElement("div");
  row.className = isActive ? "verse-row active" : "verse-row";
  row.dataset.ayah = String(verse.ayah);

  const num = document.createElement("span");
  num.className = "verse-num";
  num.textContent = String(verse.ayah);

  const text = document.createElement("span");
  text.className = "verse-text";
  text.textContent = verse.text;

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "verse-copy-btn";
  copyBtn.title = "Copy verse";
  copyBtn.innerHTML = COPY_SVG;

  copyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    playClickSound(isSoundEnabled());
    const formatted = `"${verse.text}" — ${surahName} ${surahId}:${verse.ayah}`;
    void bridge.copyText(formatted);
    copyBtn.innerHTML = CHECK_SVG;
    copyBtn.classList.add("copied");
    window.setTimeout(() => {
      copyBtn.innerHTML = COPY_SVG;
      copyBtn.classList.remove("copied");
    }, 1400);
  });

  row.addEventListener("click", () => {
    playClickSound(isSoundEnabled());
    onSelect(verse.ayah);
  });

  row.appendChild(num);
  row.appendChild(text);
  row.appendChild(copyBtn);
  return row;
}
