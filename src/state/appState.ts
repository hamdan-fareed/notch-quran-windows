import type {
  ActiveSelectorDropdown,
  AppSettings,
  HotkeyConfig,
  NotchOpenTrigger,
} from "../models/quran";
import { bridge } from "../services/bridge";

export interface AppStateSnapshot {
  currentSurahId: number;
  currentAyah: number;
  currentReciterId: string;
  isPlaying: boolean;
  playbackProgress: number;
  currentTimeFormatted: string;
  totalTimeFormatted: string;
  isLoadingAudio: boolean;
  loadingStatusText: string | null;
  loadingProgress: number | null;
  openTrigger: NotchOpenTrigger;
  isShowingSettings: boolean;
  activeDropdown: ActiveSelectorDropdown;
  openOnHoverEnabled: boolean;
  soundEffectsEnabled: boolean;
  hotkey: HotkeyConfig;
  autostartEnabled: boolean;
  munajjamRunning: boolean;
  munajjamProgress: number | null;
  munajjamStatusText: string | null;
  munajjamError: string | null;
}

type Listener = (state: AppStateSnapshot) => void;

export class AppStateStore {
  private state: AppStateSnapshot = {
    currentSurahId: 1,
    currentAyah: 1,
    currentReciterId: "abu_bakr_shatri",
    isPlaying: false,
    playbackProgress: 0,
    currentTimeFormatted: "0:00",
    totalTimeFormatted: "0:00",
    isLoadingAudio: false,
    loadingStatusText: null,
    loadingProgress: null,
    openTrigger: "none",
    isShowingSettings: false,
    activeDropdown: "none",
    openOnHoverEnabled: true,
    soundEffectsEnabled: true,
    hotkey: { accelerator: "Alt+Q", displayLabel: "Alt + Q" },
    autostartEnabled: false,
    munajjamRunning: false,
    munajjamProgress: null,
    munajjamStatusText: null,
    munajjamError: null,
  };

  private listeners = new Set<Listener>();
  private initialized = false;
  private isNotchOwner: boolean;
  private saveTimer: number | null = null;
  private lastBroadcastMs = 0;
  private trailingSyncTimer: number | null = null;

  constructor(isNotchOwner: boolean) {
    this.isNotchOwner = isNotchOwner;
  }

  async init(): Promise<void> {
    const [settings, autostart] = await Promise.all([
      bridge.getAppSettings(),
      bridge.getAutostartEnabled(),
    ]);
    this.initialized = true;
    this.patch(
      {
        currentSurahId: settings.lastSurahId || 1,
        currentAyah: settings.lastAyah || 1,
        currentReciterId: settings.lastReciterId || "abu_bakr_shatri",
        openOnHoverEnabled: settings.openOnHoverEnabled,
        soundEffectsEnabled: settings.soundEffectsEnabled,
        hotkey: settings.hotkey,
        autostartEnabled: autostart,
      },
      false
    );
  }

  get(): AppStateSnapshot {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  patch(partial: Partial<AppStateSnapshot>, broadcast = true): void {
    const prev = this.state;
    const next = { ...prev, ...partial };
    this.state = next;

    for (const fn of this.listeners) {
      fn(next);
    }

    const surahChanged = next.currentSurahId !== prev.currentSurahId;
    const ayahChanged = next.currentAyah !== prev.currentAyah;
    const reciterChanged = next.currentReciterId !== prev.currentReciterId;
    const prefChanged =
      next.openOnHoverEnabled !== prev.openOnHoverEnabled ||
      next.soundEffectsEnabled !== prev.soundEffectsEnabled;
    const playStateChanged = next.isPlaying !== prev.isPlaying;

    if (this.isNotchOwner && this.initialized) {
      if (surahChanged || reciterChanged || prefChanged || (playStateChanged && !next.isPlaying)) {
        void this.flushSave();
      } else if (ayahChanged) {
        this.scheduleSave();
      }
    }

    if (broadcast && this.isNotchOwner) {
      const discreteChanged =
        surahChanged ||
        ayahChanged ||
        reciterChanged ||
        prefChanged ||
        playStateChanged ||
        next.isLoadingAudio !== prev.isLoadingAudio ||
        next.loadingStatusText !== prev.loadingStatusText ||
        next.openTrigger !== prev.openTrigger ||
        next.autostartEnabled !== prev.autostartEnabled ||
        next.hotkey.accelerator !== prev.hotkey.accelerator ||
        next.munajjamRunning !== prev.munajjamRunning ||
        next.munajjamStatusText !== prev.munajjamStatusText ||
        next.munajjamError !== prev.munajjamError;

      if (discreteChanged) {
        this.emitSyncNow();
      } else {
        this.emitSyncThrottled();
      }
    }

    if (
      this.isNotchOwner &&
      (prev.openTrigger !== next.openTrigger || playStateChanged)
    ) {
      const mode =
        next.openTrigger !== "none"
          ? "drawer"
          : next.isPlaying
          ? "playing"
          : "idle";
      const shouldFocus = next.openTrigger === "shortcut";
      void bridge.setNotchMode(mode, shouldFocus);
    }
  }

  /**
   * Update user preference toggles from either Notch or Expanded window,
   * persisting atomically in Rust and broadcasting to both windows.
   */
  async updatePrefs(prefs: {
    openOnHoverEnabled?: boolean;
    soundEffectsEnabled?: boolean;
  }): Promise<void> {
    this.patch(prefs, false);
    if (this.isNotchOwner) {
      await this.flushSave();
    } else {
      await bridge.emit("prefs:cmd", prefs);
    }
  }

  applyPrefsFromRust(settings: AppSettings): void {
    this.patch(
      {
        openOnHoverEnabled: settings.openOnHoverEnabled,
        soundEffectsEnabled: settings.soundEffectsEnabled,
        hotkey: settings.hotkey,
      },
      false
    );
  }

  applyExternalSync(snapshot: AppStateSnapshot): void {
    // Expanded window preserves its own local settings/dropdown/drawer view state
    this.state = {
      ...snapshot,
      isShowingSettings: this.state.isShowingSettings,
      activeDropdown: this.state.activeDropdown,
      openTrigger: this.state.openTrigger,
    };
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  async flushSave(): Promise<void> {
    if (!this.isNotchOwner || !this.initialized) return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await bridge.savePlaybackPrefs({
      lastSurahId: this.state.currentSurahId,
      lastAyah: this.state.currentAyah,
      lastReciterId: this.state.currentReciterId,
      openOnHoverEnabled: this.state.openOnHoverEnabled,
      soundEffectsEnabled: this.state.soundEffectsEnabled,
    });
  }

  private scheduleSave(): void {
    if (!this.initialized) return;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, 250);
  }

  private emitSyncNow(): void {
    if (this.trailingSyncTimer !== null) {
      window.clearTimeout(this.trailingSyncTimer);
      this.trailingSyncTimer = null;
    }
    this.lastBroadcastMs = performance.now();
    void bridge.emit("state:sync", this.state);
  }

  private emitSyncThrottled(): void {
    const now = performance.now();
    const elapsed = now - this.lastBroadcastMs;
    if (elapsed >= 200) {
      this.emitSyncNow();
      return;
    }
    if (this.trailingSyncTimer === null) {
      this.trailingSyncTimer = window.setTimeout(() => {
        this.trailingSyncTimer = null;
        this.emitSyncNow();
      }, 200 - elapsed);
    }
  }
}
