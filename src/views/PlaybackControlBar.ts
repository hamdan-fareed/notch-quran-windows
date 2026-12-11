import type { ActiveSelectorDropdown } from "../models/quran";
import type { QuranDataStore } from "../services/dataStore";
import { playClickSound } from "../services/soundEffects";
import type { AppStateSnapshot } from "../state/appState";

const CHEVRON_DOWN = `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg>`;
const WAVEFORM_ICON = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 6v4M5 4v8M8 2v12M11 4v8M14 6v4"/></svg>`;
const PLAY_ICON = `<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 3.2l8.5 4.8-8.5 4.8V3.2z"/></svg>`;
const PAUSE_ICON = `<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="3" width="3" height="10" rx="0.8"/><rect x="9.5" y="3" width="3" height="10" rx="0.8"/></svg>`;
const SEARCH_ICON = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>`;

export interface PlaybackBarCallbacks {
  onToggleDropdown: (target: ActiveSelectorDropdown) => void;
  onTogglePlayPause: () => void;
  onSelectSurah: (surahId: number) => void;
  onSelectAyah: (ayah: number) => void;
  onSelectReciter: (reciterId: string) => void;
}

export class LeftControlColumn {
  readonly el: HTMLElement;
  private surahBtn: HTMLButtonElement;
  private surahLabelEl: HTMLElement;
  private surahNameEl: HTMLElement;
  private versesCountEl: HTMLElement;
  private reciterBtn: HTMLButtonElement;
  private reciterNameEl: HTMLElement;
  private playBtn: HTMLButtonElement;
  private playIconEl: HTMLElement;
  private playLabelEl: HTMLElement;
  private ayahBtn: HTMLButtonElement;
  private ayahNumEl: HTMLElement;
  private progressFill: HTMLElement;
  private currentTimeEl: HTMLElement;
  private totalTimeEl: HTMLElement;

  private latestSnap: AppStateSnapshot | null = null;
  private lastSurahId: number | null = null;
  private lastReciterId: string | null = null;
  private lastIsPlaying: boolean | null = null;
  private lastAyah: number | null = null;

  constructor(private dataStore: QuranDataStore, private cb: PlaybackBarCallbacks) {
    this.el = document.createElement("div");
    this.el.className = "left-column";

    // Hero Storm Green Surah Card
    this.surahBtn = document.createElement("button");
    this.surahBtn.type = "button";
    this.surahBtn.className = "surah-hero-card tactile-btn";

    const motif = document.createElement("div");
    motif.className = "hero-motif";
    motif.innerHTML = `<div class="hero-motif-square"></div><div class="hero-motif-square rotated"></div>`;

    const content = document.createElement("div");
    content.className = "hero-content";

    this.surahLabelEl = document.createElement("div");
    this.surahLabelEl.className = "hero-surah-label";

    const titleRow = document.createElement("div");
    titleRow.className = "hero-surah-title-row";
    this.surahNameEl = document.createElement("span");
    this.surahNameEl.className = "hero-surah-title";
    const chev = document.createElement("span");
    chev.innerHTML = CHEVRON_DOWN;
    titleRow.append(this.surahNameEl, chev);

    const divider = document.createElement("div");
    divider.className = "hero-divider";

    this.versesCountEl = document.createElement("div");
    this.versesCountEl.className = "hero-verses-count";

    content.append(this.surahLabelEl, titleRow, divider, this.versesCountEl);
    this.surahBtn.append(motif, content);

    // Inline Reciter Selector
    this.reciterBtn = document.createElement("button");
    this.reciterBtn.type = "button";
    this.reciterBtn.className = "reciter-selector-btn";
    this.reciterNameEl = document.createElement("span");
    this.reciterNameEl.className = "reciter-selector-name";
    this.reciterBtn.innerHTML = WAVEFORM_ICON;
    this.reciterBtn.appendChild(this.reciterNameEl);
    const recChev = document.createElement("span");
    recChev.innerHTML = CHEVRON_DOWN;
    this.reciterBtn.appendChild(recChev);

    // Play/Pause + Ayah Row (stable inner nodes so 50ms updates never drop clicks)
    const row = document.createElement("div");
    row.className = "play-ayah-row";

    this.playBtn = document.createElement("button");
    this.playBtn.type = "button";
    this.playBtn.className = "play-pill-btn tactile-btn";
    this.playIconEl = document.createElement("span");
    this.playIconEl.style.display = "inline-flex";
    this.playIconEl.style.alignItems = "center";
    this.playLabelEl = document.createElement("span");
    this.playBtn.append(this.playIconEl, this.playLabelEl);

    this.ayahBtn = document.createElement("button");
    this.ayahBtn.type = "button";
    this.ayahBtn.className = "ayah-pill-btn tactile-btn";
    this.ayahBtn.title = "Jump to Ayah";
    this.ayahNumEl = document.createElement("span");
    const ayahChev = document.createElement("span");
    ayahChev.innerHTML = CHEVRON_DOWN;
    this.ayahBtn.append(this.ayahNumEl, ayahChev);

    row.append(this.playBtn, this.ayahBtn);

    // Progress bar
    const progressBlock = document.createElement("div");
    progressBlock.className = "progress-block";
    const track = document.createElement("div");
    track.className = "progress-track";
    this.progressFill = document.createElement("div");
    this.progressFill.className = "progress-fill";
    track.appendChild(this.progressFill);

    const times = document.createElement("div");
    times.className = "progress-times";
    this.currentTimeEl = document.createElement("span");
    this.totalTimeEl = document.createElement("span");
    times.append(this.currentTimeEl, this.totalTimeEl);
    progressBlock.append(track, times);

    this.el.append(this.surahBtn, this.reciterBtn, row, progressBlock);

    // Attach listeners ONCE
    this.surahBtn.addEventListener("click", () => {
      if (!this.latestSnap) return;
      playClickSound(this.latestSnap.soundEffectsEnabled);
      this.cb.onToggleDropdown(
        this.latestSnap.activeDropdown === "surah" ? "none" : "surah"
      );
    });
    this.reciterBtn.addEventListener("click", () => {
      if (!this.latestSnap) return;
      playClickSound(this.latestSnap.soundEffectsEnabled);
      this.cb.onToggleDropdown(
        this.latestSnap.activeDropdown === "reciter" ? "none" : "reciter"
      );
    });
    this.ayahBtn.addEventListener("click", () => {
      if (!this.latestSnap) return;
      playClickSound(this.latestSnap.soundEffectsEnabled);
      this.cb.onToggleDropdown(
        this.latestSnap.activeDropdown === "ayah" ? "none" : "ayah"
      );
    });
    this.playBtn.addEventListener("click", () => {
      if (!this.latestSnap) return;
      playClickSound(this.latestSnap.soundEffectsEnabled);
      this.cb.onTogglePlayPause();
    });
  }

  update(snap: AppStateSnapshot): void {
    this.latestSnap = snap;

    if (this.lastSurahId !== snap.currentSurahId) {
      this.lastSurahId = snap.currentSurahId;
      const chapter = this.dataStore.chapter(snap.currentSurahId);
      this.surahLabelEl.textContent = `SURAH ${String(snap.currentSurahId).padStart(2, "0")}`;
      this.surahNameEl.textContent = chapter?.name_simple ?? "Al-Fatihah";
      this.versesCountEl.textContent = `${chapter?.verses_count ?? 7} verses`;
    }
    this.surahBtn.classList.toggle("active", snap.activeDropdown === "surah");

    const reciterName =
      this.dataStore.reciter(snap.currentReciterId)?.name ?? "Abu Bakr al-Shatri";
    if (
      this.lastReciterId !== snap.currentReciterId ||
      this.reciterNameEl.textContent !== reciterName
    ) {
      this.lastReciterId = snap.currentReciterId;
      this.reciterNameEl.textContent = reciterName;
    }
    this.reciterBtn.classList.toggle("active", snap.activeDropdown === "reciter");

    if (this.lastIsPlaying !== snap.isPlaying) {
      this.lastIsPlaying = snap.isPlaying;
      this.playIconEl.innerHTML = snap.isPlaying ? PAUSE_ICON : PLAY_ICON;
      this.playLabelEl.textContent = snap.isPlaying ? "Pause" : "Play";
      this.playBtn.title = snap.isPlaying ? "Pause" : "Play";
    }

    if (this.lastAyah !== snap.currentAyah) {
      this.lastAyah = snap.currentAyah;
      this.ayahNumEl.textContent = String(snap.currentAyah);
    }
    this.ayahBtn.classList.toggle("active", snap.activeDropdown === "ayah");

    this.progressFill.style.width = `${Math.max(2, snap.playbackProgress * 100)}%`;
    if (this.currentTimeEl.textContent !== snap.currentTimeFormatted) {
      this.currentTimeEl.textContent = snap.currentTimeFormatted;
    }
    if (this.totalTimeEl.textContent !== snap.totalTimeFormatted) {
      this.totalTimeEl.textContent = snap.totalTimeFormatted;
    }
  }
}

const CHECK_ICON = `<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>`;

export function createDropdownOverlay(params: {
  snap: AppStateSnapshot;
  dataStore: QuranDataStore;
  isExpandedWindow: boolean;
  onClose: () => void;
  onSelectSurah: (id: number) => void;
  onSelectAyah: (ayah: number) => void;
  onSelectReciter: (id: string) => void;
}): HTMLElement {
  const { snap, dataStore, isExpandedWindow, onClose, onSelectSurah, onSelectAyah, onSelectReciter } = params;

  const container = document.createElement("div");
  const backdrop = document.createElement("div");
  backdrop.className = "dropdown-backdrop";
  backdrop.onclick = onClose;

  const panel = document.createElement("div");
  panel.className = `selector-dropdown dropdown-${snap.activeDropdown}`;

  // Match LanternQuranView.swift exact leading & top offsets
  const outerPadding = isExpandedWindow ? 24 : 20;
  const leftColumnWidth = isExpandedWindow ? 216 : 184;
  const leading = outerPadding + leftColumnWidth + 12;
  const baseTop = isExpandedWindow ? 56 : 48;

  panel.style.left = `${leading}px`;
  if (snap.activeDropdown === "surah") {
    panel.style.top = `${baseTop + 4}px`;
  } else if (snap.activeDropdown === "reciter") {
    panel.style.top = `${baseTop + (isExpandedWindow ? 120 : 90)}px`;
  } else if (snap.activeDropdown === "ayah") {
    panel.style.top = `${baseTop + (isExpandedWindow ? 130 : 100)}px`;
  }

  let searchQuery = "";
  const list = document.createElement("div");
  list.className = "dropdown-list";

  const renderList = () => {
    list.innerHTML = "";
    const q = searchQuery.trim().toLowerCase();

    if (snap.activeDropdown === "surah") {
      const items = dataStore.chapters.filter((c) => {
        if (!q) return true;
        return (
          String(c.id).includes(q) ||
          c.name_simple.toLowerCase().includes(q) ||
          c.translated_name.toLowerCase().includes(q)
        );
      });

      for (const c of items) {
        const isSelected = c.id === snap.currentSurahId;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = isSelected ? "dropdown-item selected" : "dropdown-item";
        btn.innerHTML = `
          <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
            <span style="width:24px;text-align:right;font-size:11.5px;font-weight:600;color:${
              isSelected ? "var(--text-primary)" : "var(--text-secondary)"
            };flex-shrink:0">${c.id}</span>
            <div style="display:flex;flex-direction:column;gap:1px;min-width:0">
              <span style="font-size:12.5px;font-weight:500;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${
                c.name_simple
              }</span>
              ${
                c.translated_name
                  ? `<span style="font-size:10.5px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.translated_name}</span>`
                  : ""
              }
            </div>
          </div>
          <span class="dropdown-item-meta">${c.verses_count}</span>`;
        btn.onclick = () => {
          playClickSound(snap.soundEffectsEnabled);
          onSelectSurah(c.id);
          onClose();
        };
        list.appendChild(btn);
      }
    } else if (snap.activeDropdown === "ayah") {
      const total = dataStore.chapter(snap.currentSurahId)?.verses_count ?? 7;
      for (let a = 1; a <= total; a++) {
        if (q && !String(a).includes(q)) continue;
        const isSelected = a === snap.currentAyah;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = isSelected
          ? "dropdown-item ayah-item selected"
          : "dropdown-item ayah-item";
        btn.innerHTML = `<span>${a}</span>${isSelected ? CHECK_ICON : ""}`;
        btn.onclick = () => {
          playClickSound(snap.soundEffectsEnabled);
          onSelectAyah(a);
          onClose();
        };
        list.appendChild(btn);
      }
    } else if (snap.activeDropdown === "reciter") {
      for (const r of dataStore.reciters) {
        const isSelected = r.id === snap.currentReciterId;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = isSelected ? "dropdown-item selected" : "dropdown-item";
        btn.innerHTML = `<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${
          r.name
        }</span>${isSelected ? CHECK_ICON : ""}`;
        btn.onclick = () => {
          playClickSound(snap.soundEffectsEnabled);
          onSelectReciter(r.id);
          onClose();
        };
        list.appendChild(btn);
      }
    }
  };

  if (snap.activeDropdown === "surah" || snap.activeDropdown === "ayah") {
    const searchRow = document.createElement("div");
    searchRow.className = "dropdown-search-row";
    searchRow.innerHTML =
      snap.activeDropdown === "surah"
        ? SEARCH_ICON
        : `<span style="font-size:11px;font-weight:600;color:var(--text-secondary)">Ayah</span>`;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "dropdown-search-input";
    input.placeholder =
      snap.activeDropdown === "surah" ? "Search 18 or Kahf..." : "#";
    input.addEventListener("input", () => {
      searchQuery = input.value;
      renderList();
    });

    searchRow.appendChild(input);
    panel.appendChild(searchRow);
    window.setTimeout(() => input.focus(), 10);
  }

  renderList();
  panel.appendChild(list);
  container.append(backdrop, panel);
  return container;
}
