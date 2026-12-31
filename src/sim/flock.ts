export type FlockSettings = {
  separation: number;
  alignment: number;
  cohesion: number;
  avoid: number;
  speed: number;
  population: number;
};

export type Pointer = { x: number; y: number } | null;

export const FLOCK_DEFAULTS: FlockSettings = {
  separation: 1.45,
  alignment: 1.15,
  cohesion: 0.95,
  avoid: 1.85,
  speed: 156,
  population: 180,
};

export const FLOCK_LIMITS = {
  separation: { min: 0, max: 4, step: 0.01 },
  alignment: { min: 0, max: 4, step: 0.01 },
  cohesion: { min: 0, max: 4, step: 0.01 },
  avoid: { min: 0, max: 4, step: 0.01 },
  speed: { min: 48, max: 340, step: 1 },
  population: { min: 24, max: 460, step: 1 },
} as const;

const CAPACITY = FLOCK_LIMITS.population.max;
const CELL = 48;

const INK = "rgb(7, 8, 12)";
const TEAL: readonly [number, number, number] = [62, 207, 178];
const GOLD: readonly [number, number, number] = [231, 194, 122];
const EMBER: readonly [number, number, number] = [224, 122, 74];

const COLORS = Array.from({ length: 24 }, (_, i) => {
  const t = i / 23;
  const [r, g, b] =
    t < 0.55 ? lerpRgb(TEAL, GOLD, t / 0.55) : lerpRgb(GOLD, EMBER, (t - 0.55) / 0.45);
  return `rgb(${r}, ${g}, ${b})`;
});

type Shock = { x: number; y: number; radius: number; force: number };

function lerpRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function limit(x: number, y: number, max: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m > max && m > 0) {
    const s = max / m;
    return [x * s, y * s];
  }
  return [x, y];
}

export function avoidRadius(weight: number) {
  return 70 + weight * 32;
}

export function clampSettings(input: Partial<FlockSettings> | null | undefined): FlockSettings {
  const d = FLOCK_DEFAULTS;
  const num = (v: unknown, fallback: number, min: number, max: number) => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
    return clamp(n, min, max);
  };
  return {
    separation: num(input?.separation, d.separation, 0, 4),
    alignment: num(input?.alignment, d.alignment, 0, 4),
    cohesion: num(input?.cohesion, d.cohesion, 0, 4),
    avoid: num(input?.avoid, d.avoid, 0, 4),
    speed: num(input?.speed, d.speed, FLOCK_LIMITS.speed.min, FLOCK_LIMITS.speed.max),
    population: Math.round(
      num(input?.population, d.population, FLOCK_LIMITS.population.min, FLOCK_LIMITS.population.max),
    ),
  };
}

export class Flock {
  private data = new Float32Array(CAPACITY * 4);
  private prev = new Float32Array(CAPACITY * 4);
  private phase = new Float32Array(CAPACITY);
  private heat = new Float32Array(CAPACITY);
  private next = new Int32Array(CAPACITY);
  private head = new Int32Array(1);
  private shocks: Shock[] = [];
  private acc = 0;
  private cell = CELL;
  private cols = 1;
  private rows = 1;
  private painted = false;

  count = 0;
  width = 1;
  height = 1;

  resize(width: number, height: number) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.width = w;
    this.height = h;
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      d[o] = clamp(d[o], 0, w);
      d[o + 1] = clamp(d[o + 1], 0, h);
    }
  }

  reset(population: number) {
    this.count = 0;
    this.shocks.length = 0;
    this.acc = 0;
    this.painted = false;
    this.syncCount(population, true);
  }

  scatter(x: number, y: number) {
    this.shocks.push({ x, y, radius: 12, force: 1 });
    if (this.shocks.length > 5) this.shocks.shift();
  }

  step(dt: number, settings: FlockSettings, pointer: Pointer) {
    this.acc += clamp(dt, 0, 0.1);
    const h = 1 / 60;
    let n = 0;
    while (this.acc >= h && n < 5) {
      this.integrate(h, settings, pointer);
      this.acc -= h;
      n++;
    }
    if (n === 5) this.acc = 0;
  }

  draw(ctx: CanvasRenderingContext2D, settings: FlockSettings, pointer: Pointer, fade: number) {
    const w = this.width;
    const h = this.height;
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.painted ? `rgba(7, 8, 12, ${clamp(fade, 0, 1)})` : INK;
    ctx.fillRect(0, 0, w, h);
    this.painted = true;

    for (let s = 0; s < this.shocks.length; s++) {
      const shock = this.shocks[s];
      ctx.beginPath();
      ctx.arc(shock.x, shock.y, shock.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(231, 194, 122, ${shock.force * 0.55})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    if (pointer && settings.avoid > 0.02) {
      const r = avoidRadius(settings.avoid);
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(62, 207, 178, ${0.18 + settings.avoid * 0.06})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(244, 239, 230)";
      ctx.globalAlpha = 0.8;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.lineCap = "round";
    const src = this.data;
    const old = this.prev;
    const maxSpeed = Math.max(1, settings.speed);
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      const x = src[o];
      const y = src[o + 1];
      const vx = src[o + 2];
      const vy = src[o + 3];
      let px = old[o];
      let py = old[o + 1];
      const seg = Math.hypot(x - px, y - py);
      if (seg > 48) {
        px = x - vx * 0.016;
        py = y - vy * 0.016;
      }
      const color = COLORS[Math.min(COLORS.length - 1, (this.heat[i] * COLORS.length) | 0)];
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();

      const ang = Math.atan2(vy, vx);
      const sp = Math.hypot(vx, vy);
      const scale = 0.78 + Math.min(0.7, sp / maxSpeed) * 0.45;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.scale(scale, scale);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(7.2, 0);
      ctx.lineTo(-4.6, 2.15);
      ctx.lineTo(-2.6, 0);
      ctx.lineTo(-4.6, -2.15);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private syncCount(population: number, seed: boolean) {
    if (this.width < 2 || this.height < 2) return;
    const target = clamp(
      Math.round(population),
      FLOCK_LIMITS.population.min,
      FLOCK_LIMITS.population.max,
    );
    if (target === this.count && !seed) return;
    if (seed) this.count = 0;
    const seeding = this.count === 0;
    for (let i = this.count; i < target; i++) this.spawn(i, seeding ? false : true);
    this.count = target;
  }

  private spawn(i: number, near: boolean) {
    const o = i * 4;
    let x: number;
    let y: number;
    let angle: number;
    if (near && i > 0) {
      const host = (Math.random() * i) | 0;
      const ho = host * 4;
      x = this.data[ho] + (Math.random() - 0.5) * 36;
      y = this.data[ho + 1] + (Math.random() - 0.5) * 36;
      angle = Math.atan2(this.data[ho + 3], this.data[ho + 2]) + (Math.random() - 0.5) * 0.7;
    } else {
      const school = i % 3;
      x = this.width * (0.22 + school * 0.28) + (Math.random() - 0.5) * this.width * 0.16;
      y = this.height * (0.42 + (school - 1) * 0.14) + (Math.random() - 0.5) * this.height * 0.2;
      angle = -0.5 + school * 0.45 + (Math.random() - 0.5);
    }
    x = clamp(x, 0, this.width);
    y = clamp(y, 0, this.height);
    const speed = 60 + Math.random() * 70;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = Math.cos(angle) * speed;
    this.data[o + 3] = Math.sin(angle) * speed;
    this.prev[o] = x;
    this.prev[o + 1] = y;
    this.prev[o + 2] = this.data[o + 2];
    this.prev[o + 3] = this.data[o + 3];
    this.phase[i] = Math.random() * Math.PI * 2;
    this.heat[i] = Math.random() * 0.25;
  }

  private rebuild() {
    const cols = Math.max(1, Math.ceil(this.width / this.cell));
    const rows = Math.max(1, Math.ceil(this.height / this.cell));
    const cells = cols * rows;
    if (this.head.length < cells) this.head = new Int32Array(cells);
    this.head.fill(-1, 0, cells);
    this.cols = cols;
    this.rows = rows;
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      let cx = Math.floor(d[i * 4] / this.cell);
      let cy = Math.floor(d[i * 4 + 1] / this.cell);
      cx = clamp(cx, 0, cols - 1);
      cy = clamp(cy, 0, rows - 1);
      const k = cy * cols + cx;
      this.next[i] = this.head[k];
      this.head[k] = i;
    }
  }

  private advanceShocks(dt: number) {
    const limitR = Math.hypot(this.width, this.height);
    let w = 0;
    for (let i = 0; i < this.shocks.length; i++) {
      const s = this.shocks[i];
      s.radius += 560 * dt;
      s.force *= Math.exp(-3.05 * dt);
      if (s.force > 0.04 && s.radius < limitR) this.shocks[w++] = s;
    }
    this.shocks.length = w;
  }

  private integrate(dt: number, settings: FlockSettings, pointer: Pointer) {
    this.syncCount(settings.population, false);
    if (this.count === 0) return;
    this.rebuild();
    this.advanceShocks(dt);

    const maxSpeed = settings.speed;
    const minSpeed = maxSpeed * 0.42;
    const maxForce = maxSpeed * 2.5;
    const sepR = 18 + settings.separation * 8;
    const sepR2 = sepR * sepR;
    let percR = 40 + (settings.alignment + settings.cohesion) * 12;
    if (settings.alignment <= 0 && settings.cohesion <= 0) percR = sepR;
    if (percR < sepR) percR = sepR;
    percR = Math.min(120, percR);
    const percR2 = percR * percR;
    const avoidR = avoidRadius(settings.avoid);
    const avoidR2 = avoidR * avoidR;
    const reach = Math.max(1, Math.ceil(percR / this.cell));
    const margin = Math.min(100, Math.min(this.width, this.height) * 0.12);
    const src = this.data;
    const dst = this.prev;
    const n = this.count;

    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const x = src[o];
      const y = src[o + 1];
      let vx = src[o + 2];
      let vy = src[o + 3];

      let sepX = 0;
      let sepY = 0;
      let sepN = 0;
      let aliX = 0;
      let aliY = 0;
      let cohX = 0;
      let cohY = 0;
      let near = 0;

      const cx = clamp(Math.floor(x / this.cell), 0, this.cols - 1);
      const cy = clamp(Math.floor(y / this.cell), 0, this.rows - 1);

      let seen = 0;
      for (let oy = -reach; oy <= reach; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= this.rows) continue;
        for (let ox = -reach; ox <= reach; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= this.cols) continue;
          let j = this.head[yy * this.cols + xx];
          while (j !== -1 && seen < 40) {
            if (j !== i) {
              const jo = j * 4;
              const dx = x - src[jo];
              const dy = y - src[jo + 1];
              const d2 = dx * dx + dy * dy;
              if (d2 > 0.0001 && d2 < percR2) {
                seen++;
                near++;
                aliX += src[jo + 2];
                aliY += src[jo + 3];
                cohX += src[jo];
                cohY += src[jo + 1];
                if (d2 < sepR2) {
                  const dist = Math.sqrt(d2);
                  sepX += dx / dist / dist;
                  sepY += dy / dist / dist;
                  sepN++;
                }
              }
            }
            j = this.next[j];
          }
        }
      }

      let ax = 0;
      let ay = 0;

      if (sepN > 0 && settings.separation > 0) {
        let sx = sepX / sepN;
        let sy = sepY / sepN;
        const mag = Math.hypot(sx, sy) || 1;
        sx = (sx / mag) * maxSpeed - vx;
        sy = (sy / mag) * maxSpeed - vy;
        [sx, sy] = limit(sx, sy, maxForce);
        ax += sx * settings.separation;
        ay += sy * settings.separation;
      }

      if (near > 0 && settings.alignment > 0) {
        let sx = aliX / near;
        let sy = aliY / near;
        const mag = Math.hypot(sx, sy) || 1;
        sx = (sx / mag) * maxSpeed - vx;
        sy = (sy / mag) * maxSpeed - vy;
        [sx, sy] = limit(sx, sy, maxForce);
        ax += sx * settings.alignment;
        ay += sy * settings.alignment;
      }

      if (near > 0 && settings.cohesion > 0) {
        const tx = cohX / near - x;
        const ty = cohY / near - y;
        const mag = Math.hypot(tx, ty) || 1;
        let sx = (tx / mag) * maxSpeed - vx;
        let sy = (ty / mag) * maxSpeed - vy;
        [sx, sy] = limit(sx, sy, maxForce);
        ax += sx * settings.cohesion;
        ay += sy * settings.cohesion;
      }

      if (pointer && settings.avoid > 0) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.01 && d2 < avoidR2) {
          const dist = Math.sqrt(d2);
          const urgency = (avoidR - dist) / avoidR;
          const push = urgency * urgency;
          let sx = (dx / dist) * maxSpeed * (1.15 + push) - vx;
          let sy = (dy / dist) * maxSpeed * (1.15 + push) - vy;
          [sx, sy] = limit(sx, sy, maxForce * (1.2 + push * 2.4));
          ax += sx * settings.avoid;
          ay += sy * settings.avoid;
        }
      }

      for (let s = 0; s < this.shocks.length; s++) {
        const shock = this.shocks[s];
        const dx = x - shock.x;
        const dy = y - shock.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const band = 110;
        if (dist < shock.radius && dist > shock.radius - band) {
          const fall = (dist - (shock.radius - band)) / band;
          const ring = Math.sin(clamp(fall, 0, 1) * Math.PI);
          ax += (dx / dist) * ring * shock.force * maxForce * 7.5;
          ay += (dy / dist) * ring * shock.force * maxForce * 7.5;
        }
      }

      if (x < margin) ax += (1 - x / margin) * maxForce * 1.6;
      else if (x > this.width - margin) ax += -(1 - (this.width - x) / margin) * maxForce * 1.6;
      if (y < margin) ay += (1 - y / margin) * maxForce * 1.6;
      else if (y > this.height - margin) ay += -(1 - (this.height - y) / margin) * maxForce * 1.6;

      this.phase[i] += dt * (0.8 + (i % 5) * 0.07);
      ax += Math.cos(this.phase[i]) * maxForce * 0.07;
      ay += Math.sin(this.phase[i] * 1.17) * maxForce * 0.07;

      const response =
        1 + settings.separation + settings.alignment + settings.cohesion + settings.avoid;
      [ax, ay] = limit(ax, ay, maxForce * Math.min(6, 0.7 * response));
      vx += ax * dt;
      vy += ay * dt;

      let sp = Math.hypot(vx, vy);
      if (!Number.isFinite(sp) || sp < 0.001) {
        vx = maxSpeed;
        vy = 0;
        sp = maxSpeed;
      }
      const capped = clamp(sp, minSpeed, maxSpeed);
      vx = (vx / sp) * capped;
      vy = (vy / sp) * capped;

      let nx = x + vx * dt;
      let ny = y + vy * dt;
      if (nx < 0) {
        nx = 0;
        vx = Math.abs(vx);
      } else if (nx > this.width) {
        nx = this.width;
        vx = -Math.abs(vx);
      }
      if (ny < 0) {
        ny = 0;
        vy = Math.abs(vy);
      } else if (ny > this.height) {
        ny = this.height;
        vy = -Math.abs(vy);
      }

      dst[o] = nx;
      dst[o + 1] = ny;
      dst[o + 2] = vx;
      dst[o + 3] = vy;

      const density = Math.min(1, near / 14);
      this.heat[i] += (density - this.heat[i]) * 0.12;
    }

    const swap = this.data;
    this.data = this.prev;
    this.prev = swap;
  }
}
