export type SparkBox = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export type SparkMotion = { x: number; y: number; vx: number; vy: number };

/** Sweep a particle against control edges, so fast sparks cannot tunnel through buttons. */
export function moveSpark(
  p: SparkMotion,
  seconds: number,
  boxes: SparkBox[],
): number {
  let remaining = seconds,
    collisions = 0;
  for (let bounce = 0; bounce < 3 && remaining > 0; bounce++) {
    const dx = p.vx * remaining,
      dy = p.vy * remaining;
    let first = 1,
      nx = 0,
      ny = 0,
      hit = false;
    for (const b of boxes) {
      // Do not trap particles if a control moves over their starting position.
      if (p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom)
        continue;
      let enter = -Infinity,
        exit = Infinity,
        ex = 0,
        ey = 0,
        valid = true;
      for (const [position, direction, low, high, axis] of [
        [p.x, dx, b.left, b.right, 0],
        [p.y, dy, b.top, b.bottom, 1],
      ]) {
        if (Math.abs(direction) < 1e-9) {
          if (position < low || position > high) valid = false;
          continue;
        }
        const a = (low - position) / direction,
          z = (high - position) / direction;
        const near = Math.min(a, z),
          far = Math.max(a, z);
        if (near > enter) {
          enter = near;
          ex = axis === 0 ? -Math.sign(direction) : 0;
          ey = axis === 1 ? -Math.sign(direction) : 0;
        }
        exit = Math.min(exit, far);
      }
      if (valid && enter >= 0 && enter <= first && enter <= exit && exit >= 0) {
        first = enter;
        nx = ex;
        ny = ey;
        hit = true;
      }
    }
    p.x += dx * first;
    p.y += dy * first;
    if (!hit) break;
    const normalVelocity = p.vx * nx + p.vy * ny;
    p.vx = (p.vx - 1.65 * normalVelocity * nx) * 0.93;
    p.vy = (p.vy - 1.65 * normalVelocity * ny) * 0.93;
    p.x += nx * 0.1;
    p.y += ny * 0.1;
    remaining *= 1 - first;
    collisions++;
  }
  return collisions;
}

type Particle = SparkMotion & { life: number; total: number; color: string };

/** Cosmetic overlay: no combat inputs, pointer interception, or idle render loop. */
export class SparkEmitter {
  private canvas: HTMLCanvasElement | null = null;
  private particles: Particle[] = [];
  private frame = 0;
  private previous = 0;
  private boxes: SparkBox[] = [];
  private nextBounds = 0;
  private source: HTMLElement | null = null;
  private collisions = 0;
  private width = 0;
  private height = 0;

  burst(source: HTMLElement) {
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.className = "calculation-sparks";
      this.canvas.setAttribute("aria-hidden", "true");
      Object.assign(this.canvas.style, {
        position: "fixed",
        inset: "0",
        pointerEvents: "none",
        zIndex: "1000",
      });
      document.body.append(this.canvas);
    }
    this.source = source;
    this.nextBounds = 0;
    this.collisions = 0;
    const r = source.getBoundingClientRect();
    for (let i = 0; i < 1000; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 160 + Math.random() * 420;
      const life = 0.9 + Math.random() * 1.1;
      this.particles.push({
        x: r.left + Math.random() * r.width,
        y: r.top + Math.random() * r.height,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 180,
        life,
        total: life,
        color: ["#ff8400", "#ffb329", "#ffe7a1"][i % 3],
      });
    }
    this.particles = this.particles.slice(-2000);
    if (!this.frame) {
      this.previous = performance.now();
      this.frame = requestAnimationFrame(this.render);
    }
  }

  private render = (now: number) => {
    this.frame = 0;
    if (!this.canvas || document.hidden) {
      this.dispose();
      return;
    }
    const dt = Math.min((now - this.previous) / 1000, 0.032);
    this.previous = now;
    if (this.width !== innerWidth || this.height !== innerHeight) {
      this.width = innerWidth;
      this.height = innerHeight;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
      this.canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.nextBounds = 0;
    }
    // Refresh during scrolling, but avoid reading the layout for every particle/frame.
    if (now >= this.nextBounds) {
      this.boxes = [];
      for (const control of document.querySelectorAll<HTMLElement>(
        "button, input, select, summary",
      )) {
        if (control === this.source || !control.checkVisibility()) continue;
        const r = control.getBoundingClientRect();
        if (
          r.width <= 0 ||
          r.height <= 0 ||
          r.bottom < 0 ||
          r.top > this.height ||
          r.right < 0 ||
          r.left > this.width
        )
          continue;
        // Clip controls to independently scrolling panels.
        let left = r.left,
          top = r.top,
          right = r.right,
          bottom = r.bottom;
        for (
          let parent = control.parentElement;
          parent;
          parent = parent.parentElement
        ) {
          const style = getComputedStyle(parent);
          if (
            /(auto|scroll|hidden|clip)/.test(style.overflowX + style.overflowY)
          ) {
            const bounds = parent.getBoundingClientRect();
            left = Math.max(left, bounds.left);
            right = Math.min(right, bounds.right);
            top = Math.max(top, bounds.top);
            bottom = Math.min(bottom, bounds.bottom);
          }
        }
        if (left < right && top < bottom)
          this.boxes.push({
            left: left - 1,
            top: top - 1,
            right: right + 1,
            bottom: bottom + 1,
          });
      }
      this.nextBounds = now + 120;
    }
    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      this.dispose();
      return;
    }
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 650 * dt;
      this.collisions += moveSpark(p, dt, this.boxes);
      const fade = Math.min(1, Math.max(0, p.life) * 2);
      ctx.globalAlpha = fade;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.012, p.y - p.vy * 0.012);
      ctx.stroke();
      ctx.fillStyle = "#fff3c7";
      ctx.fillRect(p.x - 0.7, p.y - 0.7, 1.4, 1.4);
    }
    this.canvas.dataset.collisions = String(this.collisions);
    this.particles = this.particles.filter(
      (p) =>
        p.life > 0 &&
        p.x > -100 &&
        p.x < this.width + 100 &&
        p.y < this.height + 100,
    );
    if (this.particles.length) this.frame = requestAnimationFrame(this.render);
    else this.dispose();
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.canvas?.remove();
    this.canvas = null;
    this.particles = [];
    this.boxes = [];
    this.source = null;
    this.width = 0;
    this.height = 0;
  }
}
