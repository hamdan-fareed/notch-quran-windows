import type { ActiveSelectorDropdown } from "../models/quran";
import type { AudioPlayerManager } from "../services/audioPlayer";
import { bridge } from "../services/bridge";
import type { QuranDataStore } from "../services/dataStore";
import { playClickSound } from "../services/soundEffects";
import type { AppStateSnapshot, AppStateStore } from "../state/appState";
import { WavyProgressIndicator } from "./components/WavyProgress";
import { LeftControlColumn, createDropdownOverlay } from "./PlaybackControlBar";
import { SettingsView } from "./SettingsView";
import { createVerseRow } from "./VerseRowView";

const EXPAND_SVG = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9"/></svg>`;
const COLLAPSE_SVG = `<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5L14 2M6.5 9.5L2 14"/></svg>`;
const GEAR_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M13.2 9.8a1.2 1.2 0 0 0 .24 1.32l.04.04a1.45 1.45 0 1 1-2.06 2.06l-.04-.04a1.2 1.2 0 0 0-1.32-.24 1.2 1.2 0 0 0-.72 1.1v.12a1.45 1.45 0 1 1-2.9 0v-.06a1.2 1.2 0 0 0-.78-1.1 1.2 1.2 0 0 0-1.32.24l-.04.04a1.45 1.45 0 1 1-2.06-2.06l.04-.04a1.2 1.2 0 0 0 .24-1.32 1.2 1.2 0 0 0-1.1-.72h-.12a1.45 1.45 0 1 1 0-2.9h.06a1.2 1.2 0 0 0 1.1-.78 1.2 1.2 0 0 0-.24-1.32l-.04-.04a1.45 1.45 0 1 1 2.06-2.06l.04.04a1.2 1.2 0 0 0 1.32.24h.06a1.2 1.2 0 0 0 .72-1.1v-.12a1.45 1.45 0 1 1 2.9 0v.06a1.2 1.2 0 0 0 .72 1.1 1.2 1.2 0 0 0 1.32-.24l.04-.04a1.45 1.45 0 1 1 2.06 2.06l-.04.04a1.2 1.2 0 0 0-.24 1.32v.06a1.2 1.2 0 0 0 1.1.72h.12a1.45 1.45 0 1 1 0 2.9h-.06a1.2 1.2 0 0 0-1.1.72z"/></svg>`;
const BOOK_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.2A1.7 1.7 0 0 1 4.2 1.5h8.3v12H4.2a1.7 1.7 0 0 0-1.7 1.7V3.2z"/><path d="M4.2 13.5h8.3"/></svg>`;

export class LanternQuranView {
  readonly el: HTMLElement;
  private topBarEl: HTMLElement;
  private readerSplitEl: HTMLElement;
  private leftColumn: LeftControlColumn;
  private rightColumnEl: HTMLElement;
  private wavy: WavyProgressIndicator;
  private verseScrollEl: HTMLElement;
  private settingsView: SettingsView;
  private dropdownWrapEl: HTMLElement;

  private renderedSurahId: number | null = null;
  private renderedAyah: number | null = null;
  private renderedDropdown: ActiveSelectorDropdown = "none";
  private renderedSettings = false;
  private lastHeaderKey: string | null = null;
  private lastSettingsKey: string | null = null;

  constructor(
    private state: AppStateStore,
    private dataStore: QuranDataStore,
    private audioPlayer: AudioPlayerManager | null,
    private isExpandedWindow: boolean,
    private onExpandOrCollapse: () => void
  ) {
    this.el = document.createElement("div");
    this.el.className = "lantern-shell";

    this.topBarEl = document.createElement("div");
    this.readerSplitEl = document.createElement("div");
    this.readerSplitEl.className = "reader-split";

    this.leftColumn = new LeftControlColumn(this.dataStore, {
      onToggleDropdown: (target) => {
        this.state.patch({ activeDropdown: target }, false);
      },
      onTogglePlayPause: () => {
        if (this.audioPlayer) {
          void this.audioPlayer.togglePlayPause();
        } else {
          void bridge.emit("player:cmd", { type: "togglePlayPause" });
        }
      },
      onSelectSurah: (id) => this.selectSurah(id),
      onSelectAyah: (ayah) => this.jumpToAyah(ayah),
      onSelectReciter: (id) => this.selectReciter(id),
    });

    this.rightColumnEl = document.createElement("div");
    this.rightColumnEl.className = "right-column";

    this.wavy = new WavyProgressIndicator(12);
    this.verseScrollEl = document.createElement("div");
    this.verseScrollEl.className = "verse-list-scroll";

    this.rightColumnEl.append(this.wavy.el, this.verseScrollEl);
    this.readerSplitEl.append(this.leftColumn.el, this.rightColumnEl);

    this.settingsView = new SettingsView(
      this.state,
      this.dataStore,
      this.isExpandedWindow
    );

    this.dropdownWrapEl = document.createElement("div");
    this.el.append(this.topBarEl, this.readerSplitEl, this.settingsView.el, this.dropdownWrapEl);
  }

  private selectSurah(id: number): void {
    if (this.audioPlayer) {
      void this.audioPlayer.selectSurah(id);
    } else {
      void bridge.emit("player:cmd", { type: "selectSurah", surahId: id });
    }
  }

  private jumpToAyah(ayah: number): void {
    if (this.audioPlayer) {
      void this.audioPlayer.jumpToAyah(ayah);
    } else {
      void bridge.emit("player:cmd", { type: "jumpToAyah", ayah });
    }
  }

  private selectReciter(id: string): void {
    if (this.audioPlayer) {
      void this.audioPlayer.selectReciter(id);
    } else {
      void bridge.emit("player:cmd", { type: "selectReciter", reciterId: id });
    }
  }

  render(snap: AppStateSnapshot): void {
    // 1. Header bar (only rebuilt when window mode or settings toggle changes)
    this.renderHeader(snap);

    // 2. Settings vs Reader visibility
    if (snap.isShowingSettings) {
      this.readerSplitEl.style.display = "none";
      this.settingsView.el.style.display = "flex";
      const settingsKey = [
        snap.autostartEnabled,
        snap.openOnHoverEnabled,
        snap.soundEffectsEnabled,
        snap.hotkey.accelerator,
        snap.munajjamRunning,
        snap.munajjamStatusText ?? "",
        snap.munajjamError ?? "",
        this.dataStore.reciters.map((r) => `${r.id}:${r.name}`).join("|"),
      ].join("::");
      if (!this.renderedSettings || this.lastSettingsKey !== settingsKey) {
        this.lastSettingsKey = settingsKey;
        this.settingsView.render(snap);
      } else {
        this.settingsView.updateProgress(snap);
      }
      this.renderedSettings = true;
    } else {
      if (this.renderedSettings) {
        this.settingsView.cleanup();
        this.lastSettingsKey = null;
      }
      this.settingsView.el.style.display = "none";
      this.readerSplitEl.style.display = "flex";
      this.renderedSettings = false;

      // Left control column (diffed in-place; zero DOM destruction)
      this.leftColumn.update(snap);

      // Loading wavy indicator
      this.wavy.update(
        snap.isLoadingAudio,
        snap.loadingProgress,
        snap.loadingStatusText
      );

      // Right verse list (update/scroll only when surah or active ayah changes)
      if (
        this.renderedSurahId !== snap.currentSurahId ||
        this.renderedAyah !== snap.currentAyah ||
        this.verseScrollEl.childElementCount === 0
      ) {
        this.renderVerses(snap);
      }
    }

    // 3. Searchable Dropdown Overlay
    if (
      !snap.isShowingSettings &&
      snap.activeDropdown !== "none" &&
      this.renderedDropdown !== snap.activeDropdown
    ) {
      this.dropdownWrapEl.innerHTML = "";
      this.dropdownWrapEl.appendChild(
        createDropdownOverlay({
          snap,
          dataStore: this.dataStore,
          isExpandedWindow: this.isExpandedWindow,
          onClose: () => this.state.patch({ activeDropdown: "none" }, false),
          onSelectSurah: (id) => this.selectSurah(id),
          onSelectAyah: (ayah) => this.jumpToAyah(ayah),
          onSelectReciter: (id) => this.selectReciter(id),
        })
      );
      this.renderedDropdown = snap.activeDropdown;
    } else if (snap.activeDropdown === "none" || snap.isShowingSettings) {
      if (this.renderedDropdown !== "none") {
        this.dropdownWrapEl.innerHTML = "";
        this.renderedDropdown = "none";
      }
    }
  }

  private renderHeader(snap: AppStateSnapshot): void {
    const headerKey = `${this.isExpandedWindow}:${snap.isShowingSettings}`;
    if (this.lastHeaderKey === headerKey) {
      return;
    }
    this.lastHeaderKey = headerKey;

    this.topBarEl.innerHTML = "";
    if (this.isExpandedWindow) {
      this.topBarEl.className = "expanded-top-header";
      const left = document.createElement("div");
      left.className = "expanded-top-left";

      const title = document.createElement("div");
      title.className = "quran-title-pill";
      title.textContent = "Quran";

      const right = document.createElement("div");
      right.className = "expanded-top-right";

      const settingsBtn = document.createElement("button");
      settingsBtn.type = "button";
      settingsBtn.className = "icon-btn tactile-btn";
      settingsBtn.innerHTML = snap.isShowingSettings ? BOOK_SVG : GEAR_SVG;
      settingsBtn.title = snap.isShowingSettings ? "Back to Reader" : "Settings";
      settingsBtn.style.color = snap.isShowingSettings
        ? "var(--text-primary)"
        : "var(--text-secondary)";
      settingsBtn.addEventListener("click", () => {
        const cur = this.state.get();
        playClickSound(cur.soundEffectsEnabled);
        this.state.patch(
          {
            activeDropdown: "none",
            isShowingSettings: !cur.isShowingSettings,
          },
          false
        );
      });

      const notchBtn = document.createElement("button");
      notchBtn.type = "button";
      notchBtn.className = "notch-return-pill tactile-btn";
      notchBtn.innerHTML = `${COLLAPSE_SVG}<span>Notch</span>`;
      notchBtn.title = "Return to Notch";
      notchBtn.addEventListener("click", () => {
        playClickSound(this.state.get().soundEffectsEnabled);
        this.state.patch({ activeDropdown: "none" }, false);
        this.onExpandOrCollapse();
      });

      right.append(settingsBtn, notchBtn);
      this.topBarEl.append(left, title, right);
    } else if (!snap.isShowingSettings) {
      this.topBarEl.className = "notch-top-header";
      const balance = document.createElement("div");
      balance.className = "notch-top-balance";

      const title = document.createElement("div");
      title.className = "quran-title-pill";
      title.textContent = "Quran";

      const actions = document.createElement("div");
      actions.className = "header-actions";

      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "icon-btn tactile-btn";
      expandBtn.innerHTML = EXPAND_SVG;
      expandBtn.title = "Expand to Desktop Window";
      expandBtn.addEventListener("click", () => {
        playClickSound(this.state.get().soundEffectsEnabled);
        this.state.patch({ activeDropdown: "none" }, false);
        this.onExpandOrCollapse();
      });

      const settingsBtn = document.createElement("button");
      settingsBtn.type = "button";
      settingsBtn.className = "icon-btn tactile-btn";
      settingsBtn.innerHTML = GEAR_SVG;
      settingsBtn.title = "Settings";
      settingsBtn.addEventListener("click", () => {
        playClickSound(this.state.get().soundEffectsEnabled);
        this.state.patch(
          { activeDropdown: "none", isShowingSettings: true },
          false
        );
      });

      actions.append(expandBtn, settingsBtn);
      this.topBarEl.append(balance, title, actions);
    } else {
      this.topBarEl.className = "";
    }
  }

  private renderVerses(snap: AppStateSnapshot): void {
    const surahChanged = this.renderedSurahId !== snap.currentSurahId;
    const ayahChanged = this.renderedAyah !== snap.currentAyah;
    const surahName =
      this.dataStore.chapter(snap.currentSurahId)?.name_simple ?? "Al-Fatihah";

    if (surahChanged || this.verseScrollEl.childElementCount === 0) {
      this.verseScrollEl.innerHTML = "";
      const verses = this.dataStore.verses(snap.currentSurahId);
      const frag = document.createDocumentFragment();
      for (const verse of verses) {
        frag.appendChild(
          createVerseRow({
            verse,
            surahId: snap.currentSurahId,
            surahName,
            isActive: verse.ayah === snap.currentAyah,
            isSoundEnabled: () => this.state.get().soundEffectsEnabled,
            onSelect: (ayah) => {
              this.state.patch({ activeDropdown: "none" }, false);
              this.jumpToAyah(ayah);
            },
          })
        );
      }
      this.verseScrollEl.appendChild(frag);
      this.renderedSurahId = snap.currentSurahId;
    } else {
      // Fast active row swap without rebuilding DOM
      const rows = this.verseScrollEl.querySelectorAll<HTMLElement>(".verse-row");
      rows.forEach((r) => {
        const ayah = Number(r.dataset.ayah);
        r.classList.toggle("active", ayah === snap.currentAyah);
      });
    }

    this.renderedAyah = snap.currentAyah;

    // Smooth auto-scroll only when surah or ayah changes
    if (surahChanged || ayahChanged) {
      const activeRow = this.verseScrollEl.querySelector<HTMLElement>(
        `.verse-row[data-ayah="${snap.currentAyah}"]`
      );
      if (activeRow && !this.renderedSettings) {
        activeRow.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }
}
