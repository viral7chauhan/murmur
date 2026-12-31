import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ChevronDown, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import { clsx } from "clsx";
import {
  FLOCK_DEFAULTS,
  FLOCK_LIMITS,
  Flock,
  clampSettings,
  type FlockSettings,
  type Pointer,
} from "@/sim/flock";

const STORAGE_KEY = "murmur.settings.v1";

const RULES: {
  key: keyof FlockSettings;
  label: string;
  hint: string;
  format: (n: number) => string;
}[] = [
  {
    key: "separation",
    label: "Separation",
    hint: "Keep a personal distance",
    format: (n) => n.toFixed(2),
  },
  {
    key: "alignment",
    label: "Alignment",
    hint: "Match the neighbors' heading",
    format: (n) => n.toFixed(2),
  },
  {
    key: "cohesion",
    label: "Cohesion",
    hint: "Steer toward the local center",
    format: (n) => n.toFixed(2),
  },
  {
    key: "avoid",
    label: "Scatter",
    hint: "How hard they flee the pointer",
    format: (n) => n.toFixed(2),
  },
  {
    key: "speed",
    label: "Speed",
    hint: "Cruising pace of the flock",
    format: (n) => `${Math.round(n)}`,
  },
  {
    key: "population",
    label: "Population",
    hint: "Boids in the air",
    format: (n) => `${Math.round(n)}`,
  },
];

const PRESETS: { id: string; label: string; settings: FlockSettings }[] = [
  { id: "murmur", label: "Murmur", settings: FLOCK_DEFAULTS },
  {
    id: "ribbon",
    label: "Ribbon",
    settings: clampSettings({
      separation: 0.4,
      alignment: 2.15,
      cohesion: 1.7,
      avoid: 1.5,
      speed: 210,
      population: 240,
    }),
  },
  {
    id: "skitter",
    label: "Skitter",
    settings: clampSettings({
      separation: 2.8,
      alignment: 0.28,
      cohesion: 0.35,
      avoid: 3.1,
      speed: 240,
      population: 130,
    }),
  },
];

function sameSettings(a: FlockSettings, b: FlockSettings) {
  return (
    Math.abs(a.separation - b.separation) < 0.011 &&
    Math.abs(a.alignment - b.alignment) < 0.011 &&
    Math.abs(a.cohesion - b.cohesion) < 0.011 &&
    Math.abs(a.avoid - b.avoid) < 0.011 &&
    Math.abs(a.speed - b.speed) < 0.5 &&
    a.population === b.population
  );
}

export function Murmur() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flockRef = useRef<Flock | null>(null);
  const pointerRef = useRef<Pointer>(null);
  const settingsRef = useRef<FlockSettings>(FLOCK_DEFAULTS);
  const pausedRef = useRef(false);
  const [settings, setSettings] = useState<FlockSettings>(FLOCK_DEFAULTS);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(true);
  const [count, setCount] = useState(FLOCK_DEFAULTS.population);
  const countRef = useRef(count);
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const next = clampSettings(JSON.parse(raw) as Partial<FlockSettings>);
        settingsRef.current = next;
        setSettings(next);
      }
    } catch {
      /* ignore broken local settings */
    }
    setStorageReady(true);
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* private mode */
    }
  }, [settings, storageReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const flock = new Flock();
    flockRef.current = flock;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = performance.now();
    let dpr = 1;
    let fullClear = true;
    let uiStamp = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const bw = Math.round(w * dpr);
      const bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
        fullClear = true;
      }
      flock.resize(w, h);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const pausedNow = pausedRef.current;
      if (!pausedNow) {
        flock.step(dt, settingsRef.current, pointerRef.current);
        if (flock.count > 0 && now - uiStamp > 200 && flock.count !== countRef.current) {
          uiStamp = now;
          countRef.current = flock.count;
          setCount(flock.count);
        }
      }
      if (!pausedNow || fullClear) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const fade = fullClear ? 1 : 1 - Math.exp(-dt * (reduce ? 14 : 2.6));
        flock.draw(ctx, settingsRef.current, pointerRef.current, fade);
        fullClear = false;
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      flockRef.current = null;
    };
  }, []);

  function commit(next: FlockSettings) {
    settingsRef.current = next;
    setSettings(next);
  }

  function update<K extends keyof FlockSettings>(key: K, value: FlockSettings[K]) {
    commit(clampSettings({ ...settingsRef.current, [key]: value }));
  }

  function pointFrom(event: PointerEvent<HTMLCanvasElement>): Pointer {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function scatterAt(x: number, y: number) {
    flockRef.current?.scatter(x, y);
  }

  function scatterFromControl() {
    const canvas = canvasRef.current;
    const p = pointerRef.current;
    if (p) {
      scatterAt(p.x, p.y);
      return;
    }
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    scatterAt(rect.width * 0.5, rect.height * 0.36);
  }

  function resetAll() {
    commit(FLOCK_DEFAULTS);
    flockRef.current?.reset(FLOCK_DEFAULTS.population);
    countRef.current = FLOCK_DEFAULTS.population;
    setCount(FLOCK_DEFAULTS.population);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLButtonElement
      ) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        setPaused((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-ink text-ivory">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
        aria-label="Flocking boids. Move the pointer to part the flock. Tap to scatter."
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          const p = pointFrom(event);
          pointerRef.current = p;
          if (p) scatterAt(p.x, p.y);
        }}
        onPointerMove={(event) => {
          pointerRef.current = pointFrom(event);
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") pointerRef.current = null;
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") pointerRef.current = null;
        }}
        onPointerCancel={() => {
          pointerRef.current = null;
        }}
      />
      <div className="murmur-vignette pointer-events-none absolute inset-0" />

      {paused ? (
        <p className="murmur-paused pointer-events-none absolute left-4 rounded-full border border-line bg-veil/80 px-3 py-1.5 text-xs tracking-wide text-gold uppercase backdrop-blur-md">
          Paused
        </p>
      ) : null}

      <section className="murmur-panel pointer-events-auto absolute inset-x-3 z-10 flex flex-col overflow-hidden rounded-3xl border border-line bg-veil/85 backdrop-blur-xl md:inset-x-auto md:left-5">
        <button
          type="button"
          className="flex w-full items-center gap-3 px-4 py-3 text-left"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span>
            <span className="font-display block text-3xl leading-none tracking-tight">Murmur</span>
            <span className="mt-1 block text-xs text-muted">A living flock</span>
          </span>
          <span className="ml-auto text-right">
            <span className="block font-display text-2xl leading-none text-gold tabular-nums">
              {count}
            </span>
            <span className="mt-1 block text-xs tracking-wide text-muted uppercase">boids</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={clsx("size-5 shrink-0 text-muted transition-transform", open && "rotate-180")}
          />
        </button>

        {open ? (
          <div className="flex flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-1 pb-4">
            <p className="text-sm leading-relaxed text-pretty text-muted">
              Separation, alignment, and cohesion. Move to part the flock — tap to send a shock
              through it.
            </p>

            <div className="grid grid-cols-3 gap-2">
              {PRESETS.map((preset) => {
                const active = sameSettings(settings, preset.settings);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => commit(preset.settings)}
                    className={clsx(
                      "h-11 rounded-full border text-sm",
                      active
                        ? "border-gold bg-gold/15 text-gold"
                        : "border-line text-ivory hover:border-gold/70",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-3">
              {RULES.map((rule) => {
                const limits = FLOCK_LIMITS[rule.key];
                const value = settings[rule.key];
                const pct = ((value - limits.min) / (limits.max - limits.min)) * 100;
                const id = `murmur-${rule.key}`;
                return (
                  <div key={rule.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <label htmlFor={id} className="text-sm font-medium text-ivory">
                        {rule.label}
                      </label>
                      <span className="text-sm text-gold tabular-nums">{rule.format(value)}</span>
                    </div>
                    <p className="text-xs text-muted" id={`${id}-hint`}>
                      {rule.hint}
                    </p>
                    <input
                      id={id}
                      type="range"
                      min={limits.min}
                      max={limits.max}
                      step={limits.step}
                      value={value}
                      aria-describedby={`${id}-hint`}
                      onChange={(event) => update(rule.key, Number(event.target.value))}
                      style={{ ["--pct" as string]: `${pct}%` }}
                      className="murmur-range"
                    />
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaused((value) => !value)}
                aria-pressed={paused}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line text-sm text-ivory hover:border-gold hover:text-gold"
              >
                {paused ? (
                  <Play className="size-4" aria-hidden="true" />
                ) : (
                  <Pause className="size-4" aria-hidden="true" />
                )}
                {paused ? "Play" : "Pause"}
              </button>
              <button
                type="button"
                onClick={scatterFromControl}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line text-sm text-ivory hover:border-gold hover:text-gold"
              >
                <Sparkles className="size-4" aria-hidden="true" />
                Scatter
              </button>
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line text-sm text-ivory hover:border-gold hover:text-gold"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
