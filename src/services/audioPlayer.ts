import type { AyahTimestamp } from "../models/quran";
import type { AppStateStore } from "../state/appState";
import type { QuranDataStore } from "./dataStore";

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export class AudioPlayerManager {
  private audio = new Audio();
  private loadedSurahId: number | null = null;
  private loadedReciterId: string | null = null;
  private currentTimestamps: AyahTimestamp[] = [];
  private pendingSeekAyah: number | null = null;
  private syncTimer: number | null = null;
  private state: AppStateStore;
  private dataStore: QuranDataStore;
  private isOwner: boolean;

  constructor(state: AppStateStore, dataStore: QuranDataStore, isOwner: boolean) {
    this.state = state;
    this.dataStore = dataStore;
    this.isOwner = isOwner;

    if (this.isOwner) {
      this.audio.preload = "auto";
      this.audio.addEventListener("timeupdate", () => this.onTimeUpdate());
      this.audio.addEventListener("loadedmetadata", () => this.onTimeUpdate());
      this.audio.addEventListener("seeked", () => {
        this.pendingSeekAyah = null;
        this.onTimeUpdate();
      });
      this.audio.addEventListener("ended", () => this.handleSurahFinished());
      this.setupMediaSession();
    }
  }

  private setupMediaSession(): void {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.setActionHandler("play", () => void this.resume());
    navigator.mediaSession.setActionHandler("pause", () => this.pause());
    navigator.mediaSession.setActionHandler("nexttrack", () => void this.nextAyah());
    navigator.mediaSession.setActionHandler("previoustrack", () =>
      void this.previousAyah()
    );
  }

  private updateMediaMetadata(): void {
    if (!("mediaSession" in navigator)) return;
    const snap = this.state.get();
    const surahName =
      this.dataStore.chapter(snap.currentSurahId)?.name_simple ?? "Quran";
    const reciterName =
      this.dataStore.reciter(snap.currentReciterId)?.name ?? "";

    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${surahName} · Ayah ${snap.currentAyah}`,
      artist: reciterName,
      album: "Notch Quran",
    });
    navigator.mediaSession.playbackState = snap.isPlaying ? "playing" : "paused";
  }

  async togglePlayPause(): Promise<void> {
    const snap = this.state.get();
    if (
      this.audio.src &&
      this.loadedSurahId === snap.currentSurahId &&
      this.loadedReciterId === snap.currentReciterId
    ) {
      if (!this.audio.paused) {
        this.pause();
      } else {
        await this.resume();
      }
    } else {
      await this.play(snap.currentSurahId, snap.currentAyah, snap.currentReciterId);
    }
  }

  async play(
    surahId: number,
    ayah = 1,
    reciterId?: string
  ): Promise<void> {
    const snap = this.state.get();
    const targetReciter = reciterId ?? snap.currentReciterId;
    this.state.patch({
      currentSurahId: surahId,
      currentReciterId: targetReciter,
    });

    const url = await this.dataStore.audioUrl(targetReciter, surahId);
    if (!url) {
      this.stopAndClear();
      const reciterName =
        this.dataStore.reciter(targetReciter)?.name ?? targetReciter;
      this.state.patch({
        currentAyah: ayah,
        isLoadingAudio: false,
        loadingStatusText: `Surah ${surahId} not available for ${reciterName}.`,
      });
      return;
    }

    const needsReload =
      this.loadedSurahId !== surahId ||
      this.loadedReciterId !== targetReciter ||
      !this.audio.src;

    if (needsReload) {
      this.audio.pause();
      this.state.patch({
        isLoadingAudio: true,
        loadingProgress: null,
        loadingStatusText: `Loading ${
          this.dataStore.chapter(surahId)?.name_simple ?? `Surah ${surahId}`
        }...`,
      });

      this.audio.src = url;
      this.loadedSurahId = surahId;
      this.loadedReciterId = targetReciter;
      this.currentTimestamps = await this.dataStore.timestamps(
        targetReciter,
        surahId
      );

      this.state.patch({
        isLoadingAudio: false,
        loadingStatusText: null,
      });
    }

    await this.seekToAyah(ayah, true);
  }

  async jumpToAyah(ayah: number): Promise<void> {
    const snap = this.state.get();
    if (
      this.loadedSurahId !== snap.currentSurahId ||
      this.loadedReciterId !== snap.currentReciterId ||
      !this.audio.src
    ) {
      await this.play(snap.currentSurahId, ayah, snap.currentReciterId);
      return;
    }
    await this.seekToAyah(ayah, true);
  }

  async selectSurah(surahId: number): Promise<void> {
    const snap = this.state.get();
    const shouldPlay = snap.isPlaying;
    this.state.patch({
      currentSurahId: surahId,
      currentAyah: 1,
      loadingStatusText: null,
    });
    this.loadedSurahId = null;

    if (shouldPlay) {
      await this.play(surahId, 1, snap.currentReciterId);
    } else {
      this.stopAndClear();
      this.currentTimestamps = await this.dataStore.timestamps(
        snap.currentReciterId,
        surahId
      );
      this.updateMediaMetadata();
    }
  }

  async selectReciter(reciterId: string): Promise<void> {
    const snap = this.state.get();
    const wasPlaying = snap.isPlaying;
    let targetSurah = snap.currentSurahId;
    let targetAyah = snap.currentAyah;

    const hasSurah = await this.dataStore.audioUrl(reciterId, targetSurah);
    if (!hasSurah) {
      const first = await this.dataStore.firstAvailableSurah(reciterId);
      if (first) {
        targetSurah = first;
        targetAyah = 1;
      }
    }

    this.state.patch({
      currentSurahId: targetSurah,
      currentAyah: targetAyah,
      currentReciterId: reciterId,
      loadingStatusText: null,
    });
    this.loadedReciterId = null;

    if (wasPlaying) {
      await this.play(targetSurah, targetAyah, reciterId);
    } else {
      this.stopAndClear();
      this.currentTimestamps = await this.dataStore.timestamps(
        reciterId,
        targetSurah
      );
      this.updateMediaMetadata();
    }
  }

  pause(): void {
    this.audio.pause();
    this.stopSyncTimer();
    this.state.patch({ isPlaying: false });
    this.updateMediaMetadata();
  }

  async resume(): Promise<void> {
    if (!this.audio.src) {
      const snap = this.state.get();
      await this.play(snap.currentSurahId, snap.currentAyah, snap.currentReciterId);
      return;
    }
    try {
      await this.audio.play();
      this.state.patch({ isPlaying: true });
      this.startSyncTimer();
    } catch {
      this.stopSyncTimer();
      this.state.patch({
        isPlaying: false,
        loadingStatusText: "Unable to start audio playback.",
      });
    }
    this.updateMediaMetadata();
  }

  async nextAyah(): Promise<void> {
    const snap = this.state.get();
    const maxAyah =
      this.dataStore.chapter(snap.currentSurahId)?.verses_count ?? 1;
    if (snap.currentAyah < maxAyah) {
      await this.jumpToAyah(snap.currentAyah + 1);
    } else if (snap.currentSurahId < 114) {
      await this.play(snap.currentSurahId + 1, 1, snap.currentReciterId);
    }
  }

  async previousAyah(): Promise<void> {
    const snap = this.state.get();
    if (snap.currentAyah > 1) {
      await this.jumpToAyah(snap.currentAyah - 1);
    } else if (snap.currentSurahId > 1) {
      const prevSurah = snap.currentSurahId - 1;
      const lastAyah = this.dataStore.chapter(prevSurah)?.verses_count ?? 1;
      await this.play(prevSurah, lastAyah, snap.currentReciterId);
    }
  }

  private waitForMetadata(): Promise<void> {
    if (this.audio.readyState >= 1 && Number.isFinite(this.audio.duration)) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const onMeta = () => {
        this.audio.removeEventListener("loadedmetadata", onMeta);
        resolve();
      };
      this.audio.addEventListener("loadedmetadata", onMeta);
    });
  }

  private async seekToAyah(ayah: number, startPlaying: boolean): Promise<void> {
    this.pendingSeekAyah = ayah;
    this.state.patch({ currentAyah: ayah });

    const ts = this.currentTimestamps.find((t) => t.ayah === ayah);
    const targetSeconds = ts ? Math.max(0, ts.start_ms / 1000) : 0;

    await this.waitForMetadata();

    if (Math.abs(this.audio.currentTime - targetSeconds) > 0.02) {
      this.audio.currentTime = targetSeconds;
    } else {
      this.pendingSeekAyah = null;
    }

    if (startPlaying) {
      await this.resume();
    } else {
      this.onTimeUpdate();
    }
  }

  private startSyncTimer(): void {
    if (this.syncTimer !== null) return;
    this.syncTimer = window.setInterval(() => {
      if (!this.audio.paused) {
        this.onTimeUpdate();
      }
    }, 50);
  }

  private stopSyncTimer(): void {
    if (this.syncTimer !== null) {
      window.clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private onTimeUpdate(): void {
    const current = this.audio.currentTime || 0;
    const duration = this.audio.duration || 0;
    const progress = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;

    // Guard against stale 0:00 timeupdate events while a seek is still in flight
    if (this.pendingSeekAyah !== null || this.audio.seeking) {
      this.state.patch({
        currentAyah: this.pendingSeekAyah ?? this.state.get().currentAyah,
        playbackProgress: progress,
        currentTimeFormatted: formatTime(current),
        totalTimeFormatted: formatTime(duration),
      });
      return;
    }

    const ms = Math.floor(current * 1000);
    let activeAyah = this.state.get().currentAyah;
    if (this.currentTimestamps.length > 0) {
      const match = this.currentTimestamps.find(
        (t) => ms >= t.start_ms && ms < t.end_ms
      );
      if (match) {
        activeAyah = match.ayah;
      } else if (ms >= this.currentTimestamps[this.currentTimestamps.length - 1].end_ms) {
        activeAyah = this.currentTimestamps[this.currentTimestamps.length - 1].ayah;
      }
    }

    this.state.patch({
      currentAyah: activeAyah,
      playbackProgress: progress,
      currentTimeFormatted: formatTime(current),
      totalTimeFormatted: formatTime(duration),
    });
  }

  private async handleSurahFinished(): Promise<void> {
    this.stopSyncTimer();
    const snap = this.state.get();
    if (snap.currentSurahId < 114) {
      await this.play(snap.currentSurahId + 1, 1, snap.currentReciterId);
    } else {
      this.state.patch({ isPlaying: false });
      this.updateMediaMetadata();
    }
  }

  private stopAndClear(): void {
    this.stopSyncTimer();
    this.pendingSeekAyah = null;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.loadedSurahId = null;
    this.loadedReciterId = null;
    this.state.patch({
      isPlaying: false,
      playbackProgress: 0,
      currentTimeFormatted: "0:00",
      totalTimeFormatted: "0:00",
    });
  }
}
