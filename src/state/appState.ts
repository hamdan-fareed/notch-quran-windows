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
  private fullSettings: AppSettings | null = null;
  private isNotchOwner: boolean;
  private saveTimer: number | null = null;

  constructor(isNotchOwner: boolean) {
    this.isNotchOwner = isNotchOwner;
  }

  async init(): Promise<void> {
    const [settings, autostart] = await Promise.all([
      bridge.getAppSettings(),
      bridge.getAutostartEnabled(),
    ]);
    this.fullSettings = settings;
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
    this.state = { ...this.state, ...partial };
    for (const fn of this.listeners) {
      fn(this.state);
    }

    if (
      this.isNotchOwner &&
      (partial.currentSurahId !== undefined ||
        partial.currentAyah !== undefined ||
        partial.currentReciterId !== undefined ||
        partial.openOnHoverEnabled !== undefined ||
        partial.soundEffectsEnabled !== undefined)
    ) {
      this.scheduleSave();
    }

    if (broadcast && this.isNotchOwner) {
      void bridge.emit("state:sync", this.state);
    }

    // Update notch window geometry if notch state changed
    if (
      this.isNotchOwner &&
      (prev.openTrigger !== this.state.openTrigger ||
        prev.isPlaying !== this.state.isPlaying)
    ) {
      const mode =
        this.state.openTrigger !== "none"
          ? "drawer"
          : this.state.isPlaying
          ? "playing"
          : "idle";
      void bridge.setNotchMode(mode);
    }
  }

  applyExternalSync(snapshot: AppStateSnapshot): void {
    // Expanded window preserves its own local settings/dropdown view state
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

  private scheduleSave(): void {
    if (!this.fullSettings) return;
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(async () => {
      if (!this.fullSettings) return;
      const latest = await bridge.getAppSettings();
      const updated: AppSettings = {
        ...latest,
        lastSurahId: this.state.currentSurahId,
        lastAyah: this.state.currentAyah,
        lastReciterId: this.state.currentReciterId,
        openOnHoverEnabled: this.state.openOnHoverEnabled,
        soundEffectsEnabled: this.state.soundEffectsEnabled,
        hotkey: this.state.hotkey,
      };
      this.fullSettings = updated;
      await bridge.saveAppSettings(updated);
    }, 250);
  }
}
