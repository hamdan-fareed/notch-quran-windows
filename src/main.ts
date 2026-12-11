import "./styles/tokens.css";
import "./styles/notch.css";
import "./styles/reader.css";
import "./styles/settings.css";

import type { AppSettings } from "./models/quran";
import { AudioPlayerManager } from "./services/audioPlayer";
import { bridge } from "./services/bridge";
import { QuranDataStore } from "./services/dataStore";
import { AppStateStore, type AppStateSnapshot } from "./state/appState";
import { LanternQuranView } from "./views/LanternQuranView";
import { NotchRootView } from "./views/NotchRootView";

async function bootstrap(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const windowMode = params.get("window") === "expanded" ? "expanded" : "notch";
  const isNotchOwner = windowMode === "notch";

  if (!isNotchOwner) {
    document.body.classList.add("mode-expanded");
  }

  const root = document.getElementById("app")!;
  const state = new AppStateStore(isNotchOwner);
  const dataStore = new QuranDataStore();

  await Promise.all([state.init(), dataStore.init()]);

  if (isNotchOwner) {
    const audioPlayer = new AudioPlayerManager(state, dataStore, true);
    await audioPlayer.prepareInitialMetadata();

    const notchView = new NotchRootView(state, dataStore, audioPlayer);
    root.appendChild(notchView.el);

    state.subscribe((snap) => notchView.render(snap));
    notchView.render(state.get());

    // Global shortcut & tray events
    await bridge.listen("notch:toggle-shortcut", () => {
      const cur = state.get();
      if (cur.openTrigger !== "none") {
        state.patch({
          openTrigger: "none",
          activeDropdown: "none",
          isShowingSettings: false,
        });
      } else {
        state.patch({ openTrigger: "shortcut" });
      }
    });

    await bridge.listen("notch:open-settings", () => {
      state.patch({ openTrigger: "shortcut", isShowingSettings: true });
    });

    // Esc dismisses dropdown or open drawer (both hover and shortcut)
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const cur = state.get();
        if (cur.activeDropdown !== "none") {
          state.patch({ activeDropdown: "none" }, false);
        } else if (cur.openTrigger !== "none") {
          state.patch({
            openTrigger: "none",
            isShowingSettings: false,
          });
        }
      }
    });

    // Commands forwarded from Expanded window
    await bridge.listen<{
      type: string;
      surahId?: number;
      ayah?: number;
      reciterId?: string;
    }>("player:cmd", (ev) => {
      const cmd = ev.payload;
      if (cmd.type === "togglePlayPause") void audioPlayer.togglePlayPause();
      else if (cmd.type === "selectSurah" && cmd.surahId)
        void audioPlayer.selectSurah(cmd.surahId);
      else if (cmd.type === "jumpToAyah" && cmd.ayah)
        void audioPlayer.jumpToAyah(cmd.ayah);
      else if (cmd.type === "selectReciter" && cmd.reciterId)
        void audioPlayer.selectReciter(cmd.reciterId);
      else if (cmd.type === "requestSync")
        void bridge.emit("state:sync", state.get());
    });

    // Preference updates forwarded from Expanded window
    await bridge.listen<{
      openOnHoverEnabled?: boolean;
      soundEffectsEnabled?: boolean;
    }>("prefs:cmd", (ev) => {
      void state.updatePrefs(ev.payload);
    });

    await bridge.listen("expanded:opened", () => {
      void bridge.emit("state:sync", state.get());
    });

    await bridge.listen<AppSettings>("prefs:updated", (ev) => {
      state.applyPrefsFromRust(ev.payload);
    });

    await bridge.listen<boolean>("autostart:updated", (ev) => {
      state.patch({ autostartEnabled: ev.payload });
    });

    await bridge.listen("reciters:updated", async () => {
      await dataStore.refreshReciters();
      notchView.render(state.get());
    });

    await bridge.onMunajjamProgress(async (ev) => {
      if (ev.done) {
        if (ev.reciter) {
          await dataStore.refreshReciters();
          state.patch({
            munajjamRunning: false,
            munajjamProgress: null,
            munajjamStatusText: ev.message,
            munajjamError: null,
            currentReciterId: ev.reciter.id,
          });
        } else {
          state.patch({
            munajjamRunning: false,
            munajjamProgress: null,
            munajjamStatusText: null,
            munajjamError: ev.error ?? ev.message,
          });
        }
      } else {
        state.patch({
          munajjamRunning: true,
          munajjamProgress: ev.progress,
          munajjamStatusText: ev.message,
          munajjamError: null,
        });
      }
    });
  } else {
    // Expanded Desktop Window
    const lanternView = new LanternQuranView(
      state,
      dataStore,
      null,
      true,
      () => {
        void bridge.closeExpandedWindow();
      }
    );
    root.appendChild(lanternView.el);

    state.subscribe((snap) => lanternView.render(snap));
    lanternView.render(state.get());

    await bridge.listen<AppStateSnapshot>("state:sync", (ev) => {
      state.applyExternalSync(ev.payload);
    });

    await bridge.listen<AppSettings>("prefs:updated", (ev) => {
      state.applyPrefsFromRust(ev.payload);
    });

    await bridge.listen<boolean>("autostart:updated", (ev) => {
      state.patch({ autostartEnabled: ev.payload }, false);
    });

    await bridge.listen("reciters:updated", async () => {
      await dataStore.refreshReciters();
      lanternView.render(state.get());
    });

    // Request latest live playback state from notch owner immediately
    void bridge.emit("player:cmd", { type: "requestSync" });
  }
}

void bootstrap();
