import { bridge } from "../services/bridge";
import type { QuranDataStore } from "../services/dataStore";
import { playClickSound } from "../services/soundEffects";
import type { AppStateSnapshot, AppStateStore } from "../state/appState";
import { WavyProgressIndicator } from "./components/WavyProgress";

export class SettingsView {
  readonly el: HTMLElement;
  private scrollEl: HTMLElement;
  private isRecordingShortcut = false;
  private keyRecorderHandler: ((e: KeyboardEvent) => void) | null = null;
  private customReciterName = "";
  private singleSurahNumber = 1;
  private renamingReciterId: string | null = null;
  private renameDraftText = "";
  private wavy: WavyProgressIndicator;

  constructor(
    private state: AppStateStore,
    private dataStore: QuranDataStore,
    private isExpandedWindow: boolean
  ) {
    this.el = document.createElement("div");
    this.el.style.display = "flex";
    this.el.style.flexDirection = "column";
    this.el.style.flex = "1";
    this.el.style.minHeight = "0";

    this.scrollEl = document.createElement("div");
    this.scrollEl.className = "settings-scroll";

    this.wavy = new WavyProgressIndicator(12);

    if (!this.isExpandedWindow) {
      const header = document.createElement("div");
      header.className = "settings-header";
      header.innerHTML = `<span class="settings-title">Settings</span>`;
      const doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "settings-done-btn tactile-btn";
      doneBtn.textContent = "Done";
      doneBtn.onclick = () => {
        playClickSound(this.state.get().soundEffectsEnabled);
        this.cleanup();
        this.state.patch({ isShowingSettings: false }, false);
      };
      header.appendChild(doneBtn);
      this.el.appendChild(header);
    }

    this.el.appendChild(this.scrollEl);
  }

  cleanup(): void {
    this.isRecordingShortcut = false;
    if (this.keyRecorderHandler) {
      window.removeEventListener("keydown", this.keyRecorderHandler, true);
      this.keyRecorderHandler = null;
    }
  }

  updateProgress(snap: AppStateSnapshot): void {
    this.wavy.update(
      snap.munajjamRunning,
      snap.munajjamProgress,
      snap.munajjamStatusText
    );
  }

  render(snap: AppStateSnapshot): void {
    this.scrollEl.innerHTML = "";

    // 1. General Section
    const generalSection = this.makeSection("General");
    const generalCard = document.createElement("div");
    generalCard.className = "settings-card";

    generalCard.appendChild(
      this.makeToggleRow(
        "Launch at Windows Startup",
        "Start Notch Quran automatically in the system tray when you sign in.",
        snap.autostartEnabled,
        async (next) => {
          playClickSound(snap.soundEffectsEnabled);
          try {
            await bridge.setAutostartEnabled(next);
            this.state.patch({ autostartEnabled: next });
          } catch {
            // ignore on dev preview if unsupported
          }
        }
      )
    );

    generalCard.appendChild(
      this.makeToggleRow(
        "Open on Notch Hover",
        `Expand when hovering over the top pill. Turn off to open with ${snap.hotkey.displayLabel} only.`,
        snap.openOnHoverEnabled,
        (next) => {
          playClickSound(snap.soundEffectsEnabled);
          void this.state.updatePrefs({ openOnHoverEnabled: next });
        }
      )
    );

    generalCard.appendChild(
      this.makeToggleRow(
        "Subtle UI Click Sounds",
        "Soft tactile feedback when navigating verses and controls.",
        snap.soundEffectsEnabled,
        (next) => {
          playClickSound(next);
          void this.state.updatePrefs({ soundEffectsEnabled: next });
        }
      )
    );

    generalSection.appendChild(generalCard);
    this.scrollEl.appendChild(generalSection);

    // 2. Global Shortcut Section
    const shortcutSection = this.makeSection("Global Shortcut");
    const shortcutCard = document.createElement("div");
    shortcutCard.className = "settings-card";

    const shortcutRow = document.createElement("div");
    shortcutRow.className = "settings-row";

    const sText = document.createElement("div");
    sText.className = "settings-row-text";
    sText.innerHTML = `<span class="settings-row-label">Toggle Notch Drawer</span>
      <span class="settings-row-desc">Keeps the drawer pinned open until pressed again or Esc.</span>`;

    const sActions = document.createElement("div");
    sActions.style.display = "flex";
    sActions.style.alignItems = "center";
    sActions.style.gap = "8px";

    const recBtn = document.createElement("button");
    recBtn.type = "button";
    recBtn.className = this.isRecordingShortcut
      ? "shortcut-btn recording"
      : "shortcut-btn";
    recBtn.textContent = this.isRecordingShortcut
      ? "Press keys..."
      : snap.hotkey.displayLabel;

    recBtn.onclick = () => {
      playClickSound(snap.soundEffectsEnabled);
      if (this.isRecordingShortcut) {
        this.cleanup();
        this.render(this.state.get());
        return;
      }
      this.startShortcutRecorder();
    };

    sActions.appendChild(recBtn);

    if (snap.hotkey.accelerator !== "Alt+Q") {
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "reset-link-btn";
      resetBtn.textContent = "Reset";
      resetBtn.onclick = async () => {
        playClickSound(snap.soundEffectsEnabled);
        this.cleanup();
        await bridge.updateGlobalHotkey("Alt+Q", "Alt + Q");
        this.state.patch({
          hotkey: { accelerator: "Alt+Q", displayLabel: "Alt + Q" },
        });
      };
      sActions.appendChild(resetBtn);
    }

    shortcutRow.append(sText, sActions);
    shortcutCard.appendChild(shortcutRow);
    shortcutSection.appendChild(shortcutCard);
    this.scrollEl.appendChild(shortcutSection);

    // 3. Reciters & Custom Audio Section
    const recitersSection = this.makeSection("Reciters & Custom Audio");
    const recitersCard = document.createElement("div");
    recitersCard.className = "settings-card";

    const box = document.createElement("div");
    box.className = "custom-reciter-box";

    const inputRow = document.createElement("div");
    inputRow.className = "custom-input-row";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "dark-input";
    nameInput.placeholder = "Reciter name (e.g. Mishary Rashid)";
    nameInput.value = this.customReciterName;
    nameInput.oninput = () => {
      this.customReciterName = nameInput.value;
    };

    const stepper = document.createElement("div");
    stepper.className = "surah-stepper";
    const stepLabel = document.createElement("span");
    stepLabel.style.color = "var(--text-secondary)";
    stepLabel.textContent = "Surah";
    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "stepper-btn";
    minusBtn.textContent = "−";
    const valSpan = document.createElement("span");
    valSpan.style.minWidth = "22px";
    valSpan.style.textAlign = "center";
    valSpan.style.fontWeight = "600";
    valSpan.textContent = String(this.singleSurahNumber);
    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "stepper-btn";
    plusBtn.textContent = "+";

    minusBtn.onclick = () => {
      this.singleSurahNumber = Math.max(1, this.singleSurahNumber - 1);
      valSpan.textContent = String(this.singleSurahNumber);
    };
    plusBtn.onclick = () => {
      this.singleSurahNumber = Math.min(114, this.singleSurahNumber + 1);
      valSpan.textContent = String(this.singleSurahNumber);
    };
    stepper.append(stepLabel, minusBtn, valSpan, plusBtn);
    inputRow.append(nameInput, stepper);
    box.appendChild(inputRow);

    // Drop zone
    const dropZone = document.createElement("div");
    dropZone.className = "drop-zone";
    dropZone.innerHTML = `
      <span style="font-size:12px;font-weight:500;color:var(--text-primary)">
        Import .mp3 / .m4a files, 001–114 folder, or pre-aligned .zip
      </span>
      <span style="font-size:11px;color:var(--text-secondary)">
        Runs 100% offline via embedded Munajjam — no timestamps.json needed.
      </span>`;
    box.appendChild(dropZone);

    // Action buttons
    const btnRow = document.createElement("div");
    btnRow.className = "action-btn-row";

    const selectAudioBtn = document.createElement("button");
    selectAudioBtn.type = "button";
    selectAudioBtn.className = "primary-btn tactile-btn";
    selectAudioBtn.textContent = "Select MP3 / Folder";
    selectAudioBtn.disabled = snap.munajjamRunning;
    selectAudioBtn.onclick = async () => {
      playClickSound(snap.soundEffectsEnabled);
      const picked = await bridge.pickFiles({
        multiple: true,
        filters: [
          { name: "Audio Files", extensions: ["mp3", "m4a", "wav", "ogg", "flac"] },
        ],
      });
      if (!picked) return;
      const paths = Array.isArray(picked) ? picked : [picked];
      if (paths.length === 0) return;

      this.state.patch({
        munajjamRunning: true,
        munajjamProgress: 0.05,
        munajjamStatusText: "Preparing offline Munajjam alignment...",
        munajjamError: null,
      });
      await bridge.alignCustomAudio(
        paths,
        this.customReciterName || "Custom Reciter",
        this.singleSurahNumber
      );
    };

    const importZipBtn = document.createElement("button");
    importZipBtn.type = "button";
    importZipBtn.className = "secondary-btn tactile-btn";
    importZipBtn.textContent = "Import .zip";
    importZipBtn.disabled = snap.munajjamRunning;
    importZipBtn.onclick = async () => {
      playClickSound(snap.soundEffectsEnabled);
      const picked = await bridge.pickFiles({
        multiple: false,
        filters: [{ name: "Reciter Pack (.zip)", extensions: ["zip"] }],
      });
      if (!picked || Array.isArray(picked)) return;
      try {
        const rec = await bridge.importReciterZip(
          picked,
          this.customReciterName || undefined
        );
        await this.dataStore.refreshReciters();
        if (this.isExpandedWindow) {
          await bridge.emit("player:cmd", {
            type: "selectReciter",
            reciterId: rec.id,
          });
          this.state.patch(
            {
              munajjamStatusText: `Imported ${rec.name}`,
              munajjamError: null,
            },
            false
          );
        } else {
          await bridge.emit("player:cmd", {
            type: "selectReciter",
            reciterId: rec.id,
          });
          this.state.patch({
            munajjamStatusText: `Imported ${rec.name}`,
            munajjamError: null,
          });
        }
      } catch (err) {
        this.state.patch({
          munajjamError: String(err),
        });
      }
    };

    const openFolderBtn = document.createElement("button");
    openFolderBtn.type = "button";
    openFolderBtn.className = "reset-link-btn";
    openFolderBtn.style.marginLeft = "auto";
    openFolderBtn.textContent = "Open Folder";
    openFolderBtn.onclick = () => {
      playClickSound(snap.soundEffectsEnabled);
      void bridge.openCustomRecitersFolder();
    };

    btnRow.append(selectAudioBtn, importZipBtn, openFolderBtn);
    box.appendChild(btnRow);

    // Wavy Progress / Status
    this.wavy.update(
      snap.munajjamRunning,
      snap.munajjamProgress,
      snap.munajjamStatusText
    );
    box.appendChild(this.wavy.el);

    if (!snap.munajjamRunning && snap.munajjamStatusText) {
      const st = document.createElement("div");
      st.style.fontSize = "11px";
      st.style.color = "var(--text-primary)";
      st.textContent = snap.munajjamStatusText;
      box.appendChild(st);
    }

    if (snap.munajjamError) {
      const er = document.createElement("div");
      er.style.fontSize = "11px";
      er.style.color = "var(--text-secondary)";
      er.textContent = snap.munajjamError;
      box.appendChild(er);
    }

    // Installed Reciters List
    const listBox = document.createElement("div");
    listBox.className = "reciter-list-box";

    for (const rec of this.dataStore.reciters) {
      const row = document.createElement("div");
      row.className = "reciter-list-row";

      if (this.renamingReciterId === rec.id) {
        const rInput = document.createElement("input");
        rInput.type = "text";
        rInput.className = "dark-input";
        rInput.style.height = "26px";
        rInput.value = this.renameDraftText;
        rInput.oninput = () => {
          this.renameDraftText = rInput.value;
        };

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "primary-btn";
        saveBtn.style.height = "26px";
        saveBtn.textContent = "Save";
        saveBtn.onclick = async () => {
          await bridge.renameCustomReciter(rec.id, this.renameDraftText);
          await this.dataStore.refreshReciters();
          this.renamingReciterId = null;
          this.render(this.state.get());
        };

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "reset-link-btn";
        cancelBtn.textContent = "Cancel";
        cancelBtn.onclick = () => {
          this.renamingReciterId = null;
          this.render(this.state.get());
        };

        row.append(rInput, saveBtn, cancelBtn);
      } else {
        const info = document.createElement("div");
        info.style.display = "flex";
        info.style.flexDirection = "column";
        info.style.gap = "1px";
        info.innerHTML = `<span style="font-size:12px;font-weight:500;color:var(--text-primary)">${
          rec.name
        }</span><span style="font-size:10px;color:var(--text-secondary)">${
          rec.isBuiltIn
            ? "Built-in · Offline 114 Surahs"
            : "Custom Offline Reciter"
        }</span>`;
        row.appendChild(info);

        if (!rec.isBuiltIn) {
          const actions = document.createElement("div");
          actions.style.display = "flex";
          actions.style.gap = "8px";

          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "reset-link-btn";
          editBtn.textContent = "Rename";
          editBtn.onclick = () => {
            this.renamingReciterId = rec.id;
            this.renameDraftText = rec.name;
            this.render(this.state.get());
          };

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "reset-link-btn";
          delBtn.textContent = "Delete";
          delBtn.onclick = async () => {
            await bridge.deleteCustomReciter(rec.id);
            await this.dataStore.refreshReciters();
            this.render(this.state.get());
          };

          actions.append(editBtn, delBtn);
          row.appendChild(actions);
        }
      }

      listBox.appendChild(row);
    }

    box.appendChild(listBox);
    recitersCard.appendChild(box);
    recitersSection.appendChild(recitersCard);
    this.scrollEl.appendChild(recitersSection);

    // 4. Quit Button
    const quitBtn = document.createElement("button");
    quitBtn.type = "button";
    quitBtn.className = "quit-btn tactile-btn";
    quitBtn.textContent = "Quit Notch Quran";
    quitBtn.onclick = () => void bridge.quitApp();
    this.scrollEl.appendChild(quitBtn);
  }

  private startShortcutRecorder(): void {
    this.cleanup();
    this.isRecordingShortcut = true;
    this.render(this.state.get());

    const onKeyDown = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;

      const mods: string[] = [];
      if (e.ctrlKey) mods.push("Ctrl");
      if (e.altKey) mods.push("Alt");
      if (e.shiftKey) mods.push("Shift");
      if (e.metaKey) mods.push("Super");
      if (mods.length === 0) return;

      const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      const accelerator = [...mods, key].join("+");
      const displayLabel = [...mods, key].join(" + ");

      this.cleanup();

      try {
        await bridge.updateGlobalHotkey(accelerator, displayLabel);
        this.state.patch({ hotkey: { accelerator, displayLabel } });
      } catch {
        this.render(this.state.get());
      }
    };

    this.keyRecorderHandler = onKeyDown;
    window.addEventListener("keydown", onKeyDown, true);
  }

  private makeSection(title: string): HTMLElement {
    const sec = document.createElement("div");
    sec.className = "settings-section";
    const lbl = document.createElement("div");
    lbl.className = "settings-section-title";
    lbl.textContent = title;
    sec.appendChild(lbl);
    return sec;
  }

  private makeToggleRow(
    label: string,
    desc: string,
    checked: boolean,
    onChange: (next: boolean) => void
  ): HTMLElement {
    const row = document.createElement("div");
    row.className = "settings-row";

    const text = document.createElement("div");
    text.className = "settings-row-text";
    text.innerHTML = `<span class="settings-row-label">${label}</span><span class="settings-row-desc">${desc}</span>`;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = checked ? "toggle-switch on" : "toggle-switch";
    toggle.innerHTML = `<div class="toggle-thumb"></div>`;
    toggle.onclick = () => onChange(!checked);

    row.append(text, toggle);
    return row;
  }
}
