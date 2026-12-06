// Canvas effects for the stage. Two small engines, each with a hard particle limit, driven by
// requestAnimationFrame and stopped when there is nothing to draw or the tab is hidden.

const GOLD = ["#ffd978", "#ffe9a8", "#f6c453", "#ffb347", "#fff3c4"];
const ACCENT = ["#f0d8b4", "#e08a6e", "#f3d38a"];
const MAX_SPARKS = 900;
const MAX_PIECES = 160;

const ratio = () => Math.min(window.devicePixelRatio || 1, 1.5);

function fit(canvas: HTMLCanvasElement) {
  const r = ratio();
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (
    canvas.width !== Math.round(w * r) ||
    canvas.height !== Math.round(h * r)
  ) {
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
  }
  return { w, h, r };
}

// ---- night sky: three layers of snow with parallax, and soft golden lights ----

type Flake = { x: number; y: number; z: number; drift: number; phase: number };
type Light = {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
  hue: number;
};

function sprite(size: number, stops: [number, string][]) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  stops.forEach(([at, color]) => grad.addColorStop(at, color));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export type Sky = {
  speed: (target: number) => void;
  destroy: () => void;
};

// `still` draws one calm frame and never animates (reduced motion).
export function createSky(canvas: HTMLCanvasElement, still: boolean): Sky {
  const g = canvas.getContext("2d")!;
  const flake = sprite(32, [
    [0, "#fff4dfee"],
    [0.45, "#f8e6c577"],
    [1, "#f8e6c500"],
  ]);
  const bokeh = sprite(128, [
    [0, "#ffc46a66"],
    [0.55, "#ffc46a30"],
    [0.85, "#ffc46a18"],
    [1, "#ffc46a00"],
  ]);
  // Layers: far (small, slow), middle, near (large, fast, blurred by the sprite).
  const layers = [
    { count: 70, size: 5, fall: 18, alpha: 0.55, parallax: 6 },
    { count: 45, size: 9, fall: 34, alpha: 0.75, parallax: 14 },
    { count: 22, size: 20, fall: 62, alpha: 0.9, parallax: 30 },
  ];
  const flakes: Flake[][] = layers.map((l) =>
    Array.from({ length: l.count }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.6 + Math.random() * 0.8,
      drift: 8 + Math.random() * 22,
      phase: Math.random() * 6.28,
    })),
  );
  const lights: Light[] = Array.from({ length: 14 }, () => ({
    x: Math.random(),
    y: 0.25 + Math.random() * 0.75,
    r: 30 + Math.random() * 70,
    speed: 0.02 + Math.random() * 0.04,
    phase: Math.random() * 6.28,
    hue: Math.random(),
  }));
  let speed = 1;
  let target = 1;
  let look = 0; // pointer parallax, -1..1
  let lookTarget = 0;
  let last = performance.now();
  let clock = 0;
  let raf = 0;
  let size = fit(canvas);

  const draw = (dt: number) => {
    const { w, h, r } = size;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    for (const l of lights) {
      const x = ((l.x + Math.sin(clock * l.speed + l.phase) * 0.04) * w) % w;
      const y = (l.y + Math.cos(clock * l.speed * 1.3 + l.phase) * 0.03) * h;
      const pulse =
        0.55 + 0.45 * Math.sin(clock * (0.4 + l.speed * 6) + l.phase);
      g.globalAlpha = 0.35 + 0.65 * pulse;
      const s = l.r * 2;
      g.drawImage(bokeh, x - l.r, y - l.r, s, s);
    }
    g.globalCompositeOperation = "source-over";
    layers.forEach((layer, i) => {
      g.globalAlpha = layer.alpha;
      for (const f of flakes[i]) {
        f.y += (layer.fall * f.z * speed * dt) / h;
        f.x += (Math.sin(clock * 0.6 + f.phase) * f.drift * dt) / w;
        if (f.y > 1.04) {
          f.y = -0.04;
          f.x = Math.random();
        }
        const x = (((f.x * w + look * layer.parallax) % w) + w) % w;
        const s = layer.size * f.z;
        g.drawImage(flake, x - s / 2, f.y * h - s / 2, s, s);
      }
    });
    g.globalAlpha = 1;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    speed += (target - speed) * Math.min(1, dt * 2.5);
    look += (lookTarget - look) * Math.min(1, dt * 2);
    draw(dt);
  };
  const resize = () => {
    size = fit(canvas);
    if (still) draw(0);
  };
  const move = (e: PointerEvent) => {
    lookTarget = (e.clientX / window.innerWidth - 0.5) * 2;
  };
  window.addEventListener("resize", resize);
  if (still) {
    draw(0);
  } else {
    window.addEventListener("pointermove", move, { passive: true });
    raf = requestAnimationFrame(frame);
  }
  return {
    speed: (v) => {
      target = v;
    },
    destroy: () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", move);
    },
  };
}

// ---- fireworks and confetti ----

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  color: string;
  size: number;
};
type Rocket = { x: number; y: number; vy: number; top: number; color: string };
type Piece = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  va: number;
  w: number;
  h: number;
  color: string;
  age: number;
};

export type Fx = {
  show: (ms?: number) => void;
  confetti: () => void;
  clear: () => void;
  destroy: () => void;
};

export function createFx(canvas: HTMLCanvasElement): Fx {
  const g = canvas.getContext("2d")!;
  let sparks: Spark[] = [];
  let rockets: Rocket[] = [];
  let pieces: Piece[] = [];
  let timers: ReturnType<typeof setTimeout>[] = [];
  let raf = 0;
  let last = 0;
  let size = fit(canvas);
  const resize = () => {
    size = fit(canvas);
  };
  window.addEventListener("resize", resize);

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

  function burst(x: number, y: number, base: string) {
    const n = Math.min(80, MAX_SPARKS - sparks.length);
    const power =
      rand(2.4, 4.4) * Math.max(0.7, Math.min(size.w, size.h) / 700);
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + rand(-0.04, 0.04);
      const speed = power * (i % 2 ? 1 : rand(0.55, 0.9));
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: rand(1.4, 2.3),
        age: 0,
        color: Math.random() < 0.15 ? "#ffffff" : base,
        size: rand(2.2, 4),
      });
    }
  }

  function launch() {
    const { w, h } = size;
    rockets.push({
      x: rand(0.15, 0.85) * w,
      y: h + 10,
      vy: -rand(h * 0.9, h * 1.15),
      top: rand(0.14, 0.5) * h,
      color: Math.random() < 0.2 ? pick(ACCENT) : pick(GOLD),
    });
    run();
  }

  function step(now: number) {
    raf = requestAnimationFrame(step);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { w, h, r } = size;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    rockets = rockets.filter((k) => {
      k.y += k.vy * dt;
      g.globalAlpha = 1;
      g.fillStyle = "#ffe9a8";
      g.fillRect(k.x - 1.5, k.y, 3, 14);
      if (k.y <= k.top) {
        burst(k.x, k.y, k.color);
        return false;
      }
      return true;
    });
    sparks = sparks.filter((s) => {
      s.age += dt;
      if (s.age >= s.life) return false;
      s.vx *= 0.985;
      s.vy = s.vy * 0.985 + 0.045;
      s.x += s.vx * dt * 60;
      s.y += s.vy * dt * 60;
      const fade = 1 - s.age / s.life;
      const width = s.size * (0.5 + fade * 0.5);
      g.strokeStyle = s.color;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x - s.vx * 3, s.y - s.vy * 3);
      // A soft halo under a bright core.
      g.globalAlpha = fade * 0.28;
      g.lineWidth = width * 3.2;
      g.stroke();
      g.globalAlpha = fade * fade;
      g.lineWidth = width;
      g.stroke();
      return true;
    });
    g.globalCompositeOperation = "source-over";
    pieces = pieces.filter((p) => {
      p.age += dt;
      p.vy += 0.09 * dt * 60;
      p.vx *= 0.995;
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.a += p.va * dt;
      if (p.y > h + 30) return false;
      g.globalAlpha = Math.min(1, p.age * 6);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.a);
      g.scale(1, Math.cos(p.a * 2));
      g.fillStyle = p.color;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
      return true;
    });
    g.globalAlpha = 1;
    if (!sparks.length && !rockets.length && !pieces.length) {
      cancelAnimationFrame(raf);
      raf = 0;
      g.clearRect(0, 0, w, h);
    }
  }

  function run() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(step);
  }

  return {
    show(ms = 3000) {
      const bursts = 11;
      for (let i = 0; i < bursts; i++)
        timers.push(setTimeout(launch, (i / bursts) * ms + rand(0, 120)));
    },
    confetti() {
      const { w, h } = size;
      const n = Math.min(130, MAX_PIECES - pieces.length);
      for (let i = 0; i < n; i++) {
        const angle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
        const power = rand(8, 22) * Math.max(0.7, Math.min(w, h) / 800);
        pieces.push({
          x: w / 2,
          y: h * 0.55,
          vx: Math.cos(angle) * power,
          vy: Math.sin(angle) * power,
          a: rand(0, 6.28),
          va: rand(-9, 9),
          w: rand(6, 11),
          h: rand(10, 17),
          color: pick(
            i % 3 === 0
              ? GOLD
              : i % 3 === 1
                ? ["#752c25", "#a33a2d", "#f0d8b4"]
                : ["#38533b", "#5f8a63", "#f8eddb"],
          ),
          age: 0,
        });
      }
      run();
    },
    clear() {
      timers.forEach(clearTimeout);
      timers = [];
      sparks = [];
      rockets = [];
      pieces = [];
    },
    destroy() {
      timers.forEach(clearTimeout);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      g.clearRect(0, 0, size.w, size.h);
    },
  };
}
