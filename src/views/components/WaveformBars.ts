export class WaveformBars {
  readonly el: HTMLElement;
  private bars: HTMLElement[] = [];
  private rafId: number | null = null;
  private playing = false;

  constructor() {
    this.el = document.createElement("div");
    this.el.className = "waveform-bars";

    for (let i = 0; i < 4; i++) {
      const bar = document.createElement("div");
      bar.className = i === 0 || i === 3 ? "waveform-bar dim" : "waveform-bar";
      this.bars.push(bar);
      this.el.appendChild(bar);
    }
  }

  setPlaying(isPlaying: boolean): void {
    if (this.playing === isPlaying) return;
    this.playing = isPlaying;

    if (isPlaying) {
      this.start();
    } else {
      this.stop();
      for (const b of this.bars) {
        b.style.height = "4px";
      }
    }
  }

  private start(): void {
    if (this.rafId !== null) return;
    const speeds = [5.2, 6.8, 5.9, 7.4];
    const phases = [0.0, 1.4, 2.7, 0.8];

    const tick = (now: number) => {
      if (!this.playing) {
        this.rafId = null;
        return;
      }
      const t = now / 1000;
      for (let i = 0; i < 4; i++) {
        const val = (Math.sin(t * speeds[i] + phases[i]) + 1) * 0.5;
        const h = 4 + val * 9;
        this.bars[i].style.height = `${h.toFixed(1)}px`;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
