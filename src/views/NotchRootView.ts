import type { AudioPlayerManager } from "../services/audioPlayer";
import { bridge } from "../services/bridge";
import type { QuranDataStore } from "../services/dataStore";
import type { AppStateSnapshot, AppStateStore } from "../state/appState";
import { WaveformBars } from "./components/WaveformBars";
import { LanternQuranView } from "./LanternQuranView";

export class NotchRootView {
  readonly el: HTMLElement;
  private idleWrapper: HTMLElement;
  private wingsEl: HTMLElement;
  private waveform: WaveformBars;
  private wingSurahEl: HTMLElement;
  private drawerCard: HTMLElement;
  private lanternView: LanternQuranView;

  private hoverIntentTimer: number | null = null;
  private hoverGraceTimer: number | null = null;

  constructor(
    private state: AppStateStore,
    private dataStore: QuranDataStore,
    audioPlayer: AudioPlayerManager
  ) {
    this.el = document.createElement("div");
    this.el.className = "notch-root";

    // 1. Collapsed Idle / Paused Pill
    this.idleWrapper = document.createElement("div");
    this.idleWrapper.className = "idle-pill-wrapper";
    const pill = document.createElement("div");
    pill.className = "idle-pill";
    this.idleWrapper.appendChild(pill);
    this.idleWrapper.onclick = () => {
      this.clearTimers();
      this.state.patch({ openTrigger: "shortcut" });
    };

    // 2. Collapsed Playing Symmetrical Wings
    this.wingsEl = document.createElement("div");
    this.wingsEl.className = "symmetrical-wings";

    const leftWing = document.createElement("div");
    leftWing.className = "wing wing-left";
    this.waveform = new WaveformBars();
    leftWing.appendChild(this.waveform.el);

    const centerBridge = document.createElement("div");
    centerBridge.className = "wing-center";

    const rightWing = document.createElement("div");
    rightWing.className = "wing wing-right";
    this.wingSurahEl = document.createElement("span");
    this.wingSurahEl.className = "wing-surah-name";
    rightWing.appendChild(this.wingSurahEl);

    this.wingsEl.append(leftWing, centerBridge, rightWing);
    this.wingsEl.onclick = () => {
      this.clearTimers();
      this.state.patch({ openTrigger: "shortcut" });
    };

    // 3. Expanded Drawer Card (532 x 348)
    this.drawerCard = document.createElement("div");
    this.drawerCard.className = "notch-drawer-card";

    this.lanternView = new LanternQuranView(
      this.state,
      this.dataStore,
      audioPlayer,
      false,
      () => {
        this.clearTimers();
        this.state.patch({ openTrigger: "none" });
        void bridge.openExpandedWindow();
      }
    );
    this.drawerCard.appendChild(this.lanternView.el);

    this.el.append(this.idleWrapper, this.wingsEl, this.drawerCard);
    this.setupHoverStateMachine();
  }

  private setupHoverStateMachine(): void {
    void bridge.listen<string>("notch:hover-state", (ev) => {
      const snap = this.state.get();
      if (ev.payload === "open") {
        if (snap.openOnHoverEnabled && snap.openTrigger === "none") {
          this.state.patch({ openTrigger: "hover" });
        }
      } else if (ev.payload === "close") {
        if (snap.openTrigger === "hover") {
          this.state.patch({
            openTrigger: "none",
            activeDropdown: "none",
            isShowingSettings: false,
          });
        }
      }
    });
  }

  private clearIntentTimer(): void {
    if (this.hoverIntentTimer !== null) {
      window.clearTimeout(this.hoverIntentTimer);
      this.hoverIntentTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearIntentTimer();
    if (this.hoverGraceTimer !== null) {
      window.clearTimeout(this.hoverGraceTimer);
      this.hoverGraceTimer = null;
    }
  }

  render(snap: AppStateSnapshot): void {
    const isDrawerOpen = snap.openTrigger !== "none";

    if (isDrawerOpen) {
      this.idleWrapper.style.display = "none";
      this.wingsEl.style.display = "none";
      this.drawerCard.style.display = "flex";
      this.waveform.setPlaying(false);
      this.lanternView.render(snap);
    } else if (snap.isPlaying) {
      this.idleWrapper.style.display = "none";
      this.drawerCard.style.display = "none";
      this.wingsEl.style.display = "flex";
      this.waveform.setPlaying(true);
      this.wingSurahEl.textContent =
        this.dataStore.chapter(snap.currentSurahId)?.name_simple ?? "Al-Fatihah";
    } else {
      this.wingsEl.style.display = "none";
      this.drawerCard.style.display = "none";
      this.idleWrapper.style.display = "flex";
      this.waveform.setPlaying(false);
    }
  }
}
