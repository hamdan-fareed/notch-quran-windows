export class WavyProgressIndicator {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private statusEl: HTMLElement;
  private rafId: number | null = null;
  private progress: number | null = null;
  private visible = false;

  constructor(height = 12) {
    this.el = document.createElement("div");
    this.el.className = "wavy-status-wrap";

    this.canvas = document.createElement("canvas");
    this.canvas.style.width = "100%";
    this.canvas.style.height = `${height}px`;
    this.canvas.style.display = "block";
    this.el.appendChild(this.canvas);

    this.statusEl = document.createElement("div");
    this.statusEl.className = "wavy-status-text";
    this.el.appendChild(this.statusEl);
  }

  update(visible: boolean, progress: number | null, statusText: string | null): void {
    this.progress = progress;
    this.statusEl.textContent = statusText ?? "";
    this.statusEl.style.display = statusText ? "block" : "none";
    this.el.style.display = visible ? "flex" : "none";

    if (visible && !this.visible) {
      this.visible = true;
      this.start();
    } else if (!visible && this.visible) {
      this.visible = false;
      this.stop();
    }
  }

  private start(): void {
    if (this.rafId !== null) return;
    const draw = (now: number) => {
      if (!this.visible) {
        this.rafId = null;
        return;
      }
      this.renderFrame(now / 1000);
      this.rafId = requestAnimationFrame(draw);
    };
    this.rafId = requestAnimationFrame(draw);
  }

  private stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderFrame(t: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(40, Math.floor(rect.width));
    const h = Math.max(10, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }

    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const lineWidth = 2.4;
    const midY = h / 2;
    const amplitude = Math.max(2.2, (h - lineWidth * 2) * 0.38);
    const wavelength = 22.0;
    const phase = t * 4.2;

    const clamped =
      this.progress !== null ? Math.min(Math.max(this.progress, 0.04), 1.0) : null;
    const activeEndX = clamped !== null ? w * clamped : w;

    // Hairline track for determinate progress
    if (clamped !== null) {
      ctx.beginPath();
      ctx.moveTo(activeEndX, midY);
      ctx.lineTo(w, midY);
      ctx.strokeStyle = "#1A1A1A";
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // Flat Storm Green (#113333) sinusoidal wave
    this.strokeWave(
      ctx,
      lineWidth,
      Math.max(lineWidth + 2, activeEndX - lineWidth),
      midY,
      amplitude,
      wavelength,
      phase,
      "#113333",
      lineWidth + 0.6
    );

    // Subtle #FFFFFF crisp highlight traveling along the wave
    const span = Math.max(18, (activeEndX - lineWidth * 2) * 0.28);
    const travelW = Math.max(1, activeEndX - lineWidth * 2);
    const normPos = (t * 0.65) % 1;
    const hlStart = lineWidth + normPos * Math.max(0, travelW - span);
    const hlEnd = Math.min(activeEndX - lineWidth, hlStart + span);

    if (hlEnd > hlStart + 2) {
      this.strokeWave(
        ctx,
        hlStart,
        hlEnd,
        midY,
        amplitude,
        wavelength,
        phase,
        "rgba(255, 255, 255, 0.65)",
        Math.max(1.4, lineWidth * 0.55)
      );
    }

    ctx.restore();
  }

  private strokeWave(
    ctx: CanvasRenderingContext2D,
    startX: number,
    endX: number,
    midY: number,
    amplitude: number,
    wavelength: number,
    phase: number,
    color: string,
    lineWidth: number
  ): void {
    if (endX <= startX) return;
    ctx.beginPath();
    let first = true;
    for (let x = startX; x <= endX; x += 1.5) {
      const angle = (x / wavelength) * Math.PI * 2 - phase;
      const y = midY + Math.sin(angle) * amplitude;
      if (first) {
        ctx.moveTo(x, y);
        first = false;
      } else {
        ctx.lineTo(x, y);
      }
    }
    const finalAngle = (endX / wavelength) * Math.PI * 2 - phase;
    ctx.lineTo(endX, midY + Math.sin(finalAngle) * amplitude);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}
