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
  private opSeq = 0;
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
      this.audio.addEventListener("ended", () => void this.handleSurahFinished());
      this.setupMediaSession();
    }
  }

  async prepareInitialMetadata(): Promise<void> {
    const snap = this.state.get();
    this.currentTimestamps = await this.dataStore.timestamps(
      snap.currentReciterId,
      snap.currentSurahId
    );
    this.updateMediaMetadata();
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
    const seq = ++this.opSeq;
    const snap = this.state.get();
    const targetReciter = reciterId ?? snap.currentReciterId;
    this.state.patch({
      currentSurahId: surahId,
      currentAyah: ayah,
      currentReciterId: targetReciter,
    });

    const url = await this.dataStore.audioUrl(targetReciter, surahId);
    if (seq !== this.opSeq) return;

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
      this.stopSyncTimer();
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
      if (seq !== this.opSeq) return;

      this.state.patch({
        isLoadingAudio: false,
        loadingStatusText: null,
      });
    }

    await this.seekToAyah(ayah, true, seq);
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
    const seq = ++this.opSeq;
    await this.seekToAyah(ayah, true, seq);
  }

  async selectSurah(surahId: number): Promise<void> {
    const seq = ++this.opSeq;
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
      if (seq !== this.opSeq) return;
      this.updateMediaMetadata();
    }
  }

  async selectReciter(reciterId: string): Promise<void> {
    const seq = ++this.opSeq;
    const snap = this.state.get();
    const wasPlaying = snap.isPlaying;
    let targetSurah = snap.currentSurahId;
    let targetAyah = snap.currentAyah;

    const hasSurah = await this.dataStore.audioUrl(reciterId, targetSurah);
    if (seq !== this.opSeq) return;

    if (!hasSurah) {
      const first = await this.dataStore.firstAvailableSurah(reciterId);
      if (seq !== this.opSeq) return;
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
      if (seq !== this.opSeq) return;
      this.updateMediaMetadata();
    }
  }

  pause(): void {
    ++this.opSeq;
    this.audio.pause();
    this.stopSyncTimer();
    this.pendingSeekAyah = null;
    this.state.patch({ isPlaying: false });
    void this.state.flushSave();
    this.updateMediaMetadata();
  }

  async resume(): Promise<void> {
    if (!this.audio.src) {
      const snap = this.state.get();
      await this.play(snap.currentSurahId, snap.currentAyah, snap.currentReciterId);
      return;
    }
    const seq = this.opSeq;
    try {
      await this.audio.play();
      if (seq !== this.opSeq) {
        this.audio.pause();
        return;
      }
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

  private waitForMetadata(seq: number): Promise<boolean> {
    if (this.audio.readyState >= 1 && Number.isFinite(this.audio.duration)) {
      return Promise.resolve(seq === this.opSeq);
    }
    return new Promise((resolve) => {
      const cleanup = () => {
        this.audio.removeEventListener("loadedmetadata", onReady);
        this.audio.removeEventListener("error", onFail);
        this.audio.removeEventListener("abort", onFail);
      };
      const onReady = () => {
        cleanup();
        resolve(seq === this.opSeq);
      };
      const onFail = () => {
        cleanup();
        resolve(false);
      };
      this.audio.addEventListener("loadedmetadata", onReady);
      this.audio.addEventListener("error", onFail);
      this.audio.addEventListener("abort", onFail);
    });
  }

  private waitForSeeked(seq: number): Promise<void> {
    if (!this.audio.seeking) {
      this.pendingSeekAyah = null;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.audio.removeEventListener("seeked", finish);
        if (seq === this.opSeq) {
          this.pendingSeekAyah = null;
        }
        resolve();
      };
      const timer = window.setTimeout(finish, 300);
      this.audio.addEventListener("seeked", finish);
    });
  }

  private async seekToAyah(
    ayah: number,
    startPlaying: boolean,
    seq: number
  ): Promise<void> {
    this.pendingSeekAyah = ayah;
    this.state.patch({ currentAyah: ayah });

    const ts = this.currentTimestamps.find((t) => t.ayah === ayah);
    const targetSeconds = ts ? Math.max(0, ts.start_ms / 1000) : 0;

    const ready = await this.waitForMetadata(seq);
    if (!ready || seq !== this.opSeq) return;

    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    const clampedTarget =
      duration > 0 ? Math.min(targetSeconds, Math.max(0, duration - 0.05)) : targetSeconds;

    if (Math.abs(this.audio.currentTime - clampedTarget) > 0.02) {
      this.audio.currentTime = clampedTarget;
      await this.waitForSeeked(seq);
      if (seq !== this.opSeq) return;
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
    const prev = this.state.get();
    const current = this.audio.currentTime || 0;
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    const progress = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;
    const curFmt = formatTime(current);
    const totFmt = formatTime(duration);

    let nextAyah = prev.currentAyah;
    if (this.pendingSeekAyah !== null || this.audio.seeking) {
      nextAyah = this.pendingSeekAyah ?? prev.currentAyah;
    } else if (this.currentTimestamps.length > 0) {
      const ms = Math.floor(current * 1000);
      const match = this.currentTimestamps.find(
        (t) => ms >= t.start_ms && ms < t.end_ms
      );
      if (match) {
        nextAyah = match.ayah;
      } else if (ms >= this.currentTimestamps[this.currentTimestamps.length - 1].end_ms) {
        nextAyah = this.currentTimestamps[this.currentTimestamps.length - 1].ayah;
      }
    }

    const progressChanged = Math.abs(progress - prev.playbackProgress) >= 0.001;
    if (
      nextAyah === prev.currentAyah &&
      curFmt === prev.currentTimeFormatted &&
      totFmt === prev.totalTimeFormatted &&
      !progressChanged
    ) {
      return;
    }

    this.state.patch({
      currentAyah: nextAyah,
      playbackProgress: progress,
      currentTimeFormatted: curFmt,
      totalTimeFormatted: totFmt,
    });
  }

  private async handleSurahFinished(): Promise<void> {
    this.stopSyncTimer();
    const snap = this.state.get();
    if (snap.currentSurahId < 114) {
      await this.play(snap.currentSurahId + 1, 1, snap.currentReciterId);
    } else {
      this.state.patch({ isPlaying: false });
      void this.state.flushSave();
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
