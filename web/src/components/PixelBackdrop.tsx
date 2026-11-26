import { useEffect, useRef, useState } from 'react';

/**
 * A quiet, procedurally drawn pixel-art landscape that follows the local time of day:
 * dawn glow and a rising sun, a daytime sun with drifting clouds, a dusk glow, and at night
 * stars and a crescent moon. Rendered at low resolution into ImageData and
 * scaled up with crisp pixels. The sky moves in 15-minute steps.
 */

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((r) => r.map((v) => (v + 0.5) / 16));

type RGB = [number, number, number];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function parseColor(v: string): RGB {
  const hex = v.trim().replace('#', '');
  if (hex.length >= 6) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  return [200, 200, 200];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Sunrise and sunset glows: fixed warm hues, because a sunrise is orange in any theme.
const DAWN: RGB = [255, 150, 92];
const DUSK: RGB = [236, 108, 140];
const SUN_DARK: RGB = [255, 214, 120];
const SUN_LIGHT: RGB = [240, 150, 40];

/** Hours since local midnight, snapped down to the quarter hour. `?sky=18.5` overrides it for previews. */
function skyHour(now = new Date()) {
  const forced = new URLSearchParams(location.search).get('sky');
  if (forced !== null && !Number.isNaN(Number(forced))) return ((Number(forced) % 24) + 24) % 24;
  return now.getHours() + Math.floor(now.getMinutes() / 15) / 4;
}

/** Everything about the sky that depends on the time, as smooth 0..1 values so phases blend. */
function skyState(h: number) {
  const day = smooth(5.25, 7, h) * (1 - smooth(17.25, 19.25, h)); // 0 at night, 1 in full day
  const dawn = Math.exp(-(((h - 6.25) / 0.9) ** 2));
  const dusk = Math.exp(-(((h - 18.25) / 0.9) ** 2));
  // Sun travels 6:00 → 18:30, the moon 18:30 → 6:00 (wrapping midnight).
  const sunU = (h - 6) / 12.5;
  const moonU = (((h - 18.5 + 24) % 24) / 11.5);
  return {
    day,
    dawn,
    dusk,
    night: 1 - day,
    sun: sunU > -0.04 && sunU < 1.04 ? sunU : null,
    moon: moonU >= 0 && moonU <= 1 ? moonU : null,
  };
}

interface Props {
  /** Changing this redraws with the current theme colors. */
  themeKey: string;
  density?: 'full' | 'quiet';
  pixel?: number;
}

export function PixelBackdrop({ themeKey, density = 'full', pixel = 3 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hour, setHour] = useState(skyHour);

  // Re-read the clock on each quarter hour, and when the window comes back (e.g. after sleep).
  useEffect(() => {
    let t = 0;
    const tick = () => {
      setHour(skyHour());
      const now = new Date();
      const next = new Date(now);
      next.setMinutes(Math.floor(now.getMinutes() / 15) * 15 + 15, 0, 50);
      t = window.setTimeout(tick, next.getTime() - now.getTime());
    };
    tick();
    const onVis = () => document.visibilityState === 'visible' && setHour(skyHour());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const css = getComputedStyle(document.documentElement);
    const ink = parseColor(css.getPropertyValue('--on-surface'));
    const prim = parseColor(css.getPropertyValue('--primary'));
    const tert = parseColor(css.getPropertyValue('--tertiary'));
    const dark = document.documentElement.dataset.theme !== 'light';
    const k = dark ? 1 : 0.8;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sky = skyState(hour);
    const quiet = density === 'quiet';
    const q = quiet ? 0.6 : 1;

    let base: ImageData | null = null;
    let stars: Array<{ x: number; y: number; a: number; tw: number; ph: number }> = [];
    let clouds: Array<{ px: Array<[number, number, number]>; x: number; y: number; w: number; speed: number }> = [];
    let W = 0;
    let H = 0;

    const blend = (d: Uint8ClampedArray, x: number, y: number, c: RGB, a: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
      const i = (y * W + x) * 4;
      const da = d[i + 3] / 255;
      const oa = a + da * (1 - a);
      d[i] = (c[0] * a + d[i] * da * (1 - a)) / oa;
      d[i + 1] = (c[1] * a + d[i + 1] * da * (1 - a)) / oa;
      d[i + 2] = (c[2] * a + d[i + 2] * da * (1 - a)) / oa;
      d[i + 3] = oa * 255;
    };

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(1, Math.ceil(rect.width / pixel));
      H = Math.max(1, Math.ceil(rect.height / pixel));
      canvas.width = W;
      canvas.height = H;
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const put = (x: number, y: number, c: RGB, a: number) => blend(d, x, y, c, a);

      const r = rng(7);
      const ridge = (phase: number, base: number, amp: number, freq: number) => {
        const ph = [r() * 10, r() * 10, r() * 10, phase];
        return (x: number) => {
          const u = x / W;
          return (
            H * base -
            amp * H * (0.55 * Math.sin(u * freq * 6.28 + ph[0]) + 0.3 * Math.sin(u * freq * 2.1 * 6.28 + ph[1]) + 0.15 * Math.sin(u * freq * 5.3 * 6.28 + ph[2]))
          );
        };
      };
      const layers = [
        { f: ridge(0, 0.64, 0.11, 1.3), c: prim, a: 0.11 * k, fade: 0.9 },
        { f: ridge(1, 0.78, 0.08, 2.1), c: ink, a: 0.06 * k, fade: 0.7 },
        { f: ridge(2, 0.91, 0.05, 3.2), c: ink, a: 0.09 * k, fade: 0.5 },
      ];
      const skyline = new Float32Array(W).fill(H);
      for (const L of layers) for (let x = 0; x < W; x++) skyline[x] = Math.min(skyline[x], Math.round(L.f(x)));

      // Sky glow above the hills: warm at dawn and dusk, a faint wash of the accent by day.
      const horizon = H * 0.66;
      const glowTop = H * 0.12;
      const warm = mix(DAWN, DUSK, sky.dusk / (sky.dawn + sky.dusk + 1e-6));
      const warmth = Math.max(sky.dawn, sky.dusk);
      const glowColor = mix(prim, warm, clamp01(warmth * 1.4));
      const glowStrength = (warmth * 0.2 + sky.day * 0.05) * k;
      if (glowStrength > 0.004) {
        for (let y = Math.floor(glowTop); y < H; y++) {
          const v = clamp01((y - glowTop) / (horizon - glowTop)); // 0 at top, 1 at the horizon
          for (let x = 0; x < W; x++) {
            if (y > skyline[x] + 2) continue;
            if (BAYER[y & 3][x & 3] < v * v * 0.9) put(x, y, glowColor, glowStrength * q);
          }
        }
      }

      // Hills (lit a little warmer when the sun is low).
      const farTint = mix(prim, warm, warmth * 0.45);
      for (const [li, L] of layers.entries()) {
        const c = li === 0 ? farTint : L.c;
        for (let x = 0; x < W; x++) {
          const top = Math.round(L.f(x));
          const span = Math.max(4, H * L.fade);
          for (let y = Math.max(0, top); y < H; y++) {
            const depth = Math.min(1, (y - top) / span);
            const density = 0.1 + depth * 0.55;
            if (y === top || BAYER[y & 3][x & 3] < density) put(x, y, c, L.a * q);
          }
        }
      }

      // Little pixel pines along the nearest ridge.
      const near = layers[2].f;
      const tr = rng(11);
      for (let x = 6; x < W - 6; x += 3 + Math.floor(tr() * 9)) {
        if (tr() < 0.45) continue;
        const top = Math.round(near(x));
        const h = 3 + Math.floor(tr() * 4);
        for (let i = 0; i < h; i++) {
          const w = Math.floor((h - i) / 2);
          for (let dx = -w; dx <= w; dx++) put(x + dx, top - i, ink, 0.13 * k);
        }
        put(x, top - h, ink, 0.13 * k);
      }

      // Sun or moon on an arc over the hills; bodies below the horizon are hidden by the hills' line.
      let R = Math.max(5, Math.round(Math.min(W, H) * 0.045));
      // Path of the sun and moon: rises at the left, crosses above the page content (the canvas's next
      // sibling: the greeting and command box), and sets at the right, so it is never hidden behind text.
      const content = (canvas.nextElementSibling as HTMLElement | null)?.getBoundingClientRect();
      let flat0 = W * 0.3;
      let flat1 = W * 0.7;
      let peakY = 0;
      if (content && content.width > 0) {
        // In short windows, shrink the sun and moon (down to a minimum) so they still fit above the greeting.
        const room = (content.top - rect.top) / pixel - 3;
        R = Math.max(6, Math.min(R, Math.floor(room / 2)));
        flat0 = Math.max(W * 0.15, (content.left - rect.left) / pixel - R * 1.5);
        flat1 = Math.min(W * 0.85, (content.right - rect.left) / pixel + R * 1.5);
        peakY = Math.min(H * 0.03 + R, (content.top - rect.top) / pixel - R - 3);
      } else {
        peakY = H * 0.03 + R;
      }
      peakY = Math.max(R + 1, peakY);
      const x0 = W * 0.04;
      const x1 = W * 0.96;
      const low = horizon + R;
      const ease = (t: number) => Math.sin((clamp01(t) * Math.PI) / 2) ** 0.7;
      const arc = (u: number) => {
        const x = x0 + (x1 - x0) * clamp01(u);
        const t = x < flat0 ? (x - x0) / (flat0 - x0) : x > flat1 ? (x1 - x) / (x1 - flat1) : 1;
        return { x: Math.round(x), y: Math.round(low - (low - peakY) * ease(t)) };
      };
      const visible = (x: number, y: number) => x >= 0 && x < W && y < skyline[x] - 1;
      let avoid: { x: number; y: number; r: number } | null = null;

      if (sky.sun !== null) {
        const { x: sx, y: sy } = arc(sky.sun);
        const sr = R;
        const sunC = mix(dark ? SUN_DARK : SUN_LIGHT, warm, warmth * 0.6);
        // Dithered halo, then a stepped pixel disc.
        for (let y = -sr * 4; y <= sr * 4; y++) {
          for (let x = -sr * 4; x <= sr * 4; x++) {
            const dd = Math.sqrt(x * x + y * y) / (sr * 4);
            if (dd < 1 && dd > 0.28 && visible(sx + x, sy + y) && BAYER[(sy + y) & 3][(sx + x) & 3] < (1 - dd) * 0.3) put(sx + x, sy + y, sunC, 0.16 * k * q);
          }
        }
        for (let y = -sr; y <= sr; y++) {
          for (let x = -sr; x <= sr; x++) {
            if (x * x + y * y <= sr * sr && visible(sx + x, sy + y)) put(sx + x, sy + y, sunC, (dark ? 0.6 : 0.7) * k);
          }
        }
        avoid = { x: sx, y: sy, r: sr * 3 };
      }

      if (sky.moon !== null) {
        const { x: mx, y: my } = arc(sky.moon);
        const fade = sky.night; // fades out as dawn lightens
        // Always a crescent: the disc minus an offset disc, so night never reads as a sun.
        for (let y = -R; y <= R; y++) {
          for (let x = -R; x <= R; x++) {
            const ox = x - R * 0.5;
            const oy = y + R * 0.25;
            if (x * x + y * y <= R * R && ox * ox + oy * oy > R * R * 0.85 && visible(mx + x, my + y)) put(mx + x, my + y, tert, 0.6 * k * fade);
          }
        }
        for (let y = -R * 3; y <= R * 3; y++) {
          for (let x = -R * 3; x <= R * 3; x++) {
            const dd = Math.sqrt(x * x + y * y) / (R * 3);
            if (dd < 1 && dd > 0.36 && visible(mx + x, my + y) && BAYER[(my + y) & 3][(mx + x) & 3] < (1 - dd) * 0.22) {
              put(mx + x, my + y, tert, 0.18 * k * fade);
            }
          }
        }
        avoid = { x: mx, y: my, r: R * 2 };
      }

      base = img;

      // Stars fade with the light.
      const sr = rng(3);
      const count = Math.round(((W * H) / (quiet ? 1400 : 700)) * sky.night);
      stars = [];
      for (let i = 0; i < count; i++) {
        const x = Math.floor(sr() * W);
        const y = Math.floor(sr() * H * 0.62);
        if (y >= skyline[x] - 2) continue;
        if (avoid && Math.abs(x - avoid.x) < avoid.r && Math.abs(y - avoid.y) < avoid.r) continue;
        stars.push({ x, y, a: (0.15 + sr() * 0.45) * (0.3 + 0.7 * sky.night), tw: sr() < 0.3 ? 1 : 0, ph: sr() * 6.28 });
      }

      // Clouds: a few soft pixel clouds by day, thinning towards night.
      const cloudAmount = Math.max(sky.day, warmth * 0.6);
      clouds = [];
      if (cloudAmount > 0.05) {
        const cr = rng(19);
        const n = Math.max(2, Math.round(W / 110)) + (quiet ? 0 : 1);
        for (let i = 0; i < n; i++) {
          const w = Math.round(14 + cr() * 22);
          const h = Math.round(4 + cr() * 4);
          const px: Array<[number, number, number]> = [];
          // A cloud is a few overlapping puffs, flat underneath.
          const puffs = 3 + Math.floor(cr() * 3);
          const centers = Array.from({ length: puffs }, (_, j) => ({ cx: (w * (j + 0.5)) / puffs + (cr() - 0.5) * 3, r: h * (0.55 + cr() * 0.5) }));
          for (let yy = -h; yy <= 1; yy++) {
            for (let xx = 0; xx < w; xx++) {
              let inside = false;
              for (const p of centers) if ((xx - p.cx) ** 2 / (p.r * 1.6) ** 2 + yy ** 2 / p.r ** 2 <= 1) inside = true;
              if (inside) px.push([xx, yy, yy >= 0 ? 0.7 : 1]);
            }
          }
          clouds.push({ px, x: cr() * (W + w), y: Math.round(H * (0.1 + cr() * 0.3)), w, speed: 0.4 + cr() * 0.6 });
        }
      }
    };

    const cloudColor = mix(ink, [255, 255, 255], dark ? 0.2 : 0);
    const cloudWarm = mix(cloudColor, mix(DAWN, DUSK, sky.dusk / (sky.dawn + sky.dusk + 1e-6)), Math.max(sky.dawn, sky.dusk) * 0.6);
    const cloudAlpha = 0.09 * k * q * Math.max(sky.day, Math.max(sky.dawn, sky.dusk) * 0.6);

    const draw = (t: number) => {
      if (!base) return;
      const frame = new ImageData(new Uint8ClampedArray(base.data), W, H);
      const d = frame.data;
      for (const s of stars) {
        const a = s.tw ? s.a * (0.45 + 0.55 * Math.abs(Math.sin(t / 1400 + s.ph))) : s.a;
        const i = (s.y * W + s.x) * 4;
        d[i] = ink[0];
        d[i + 1] = ink[1];
        d[i + 2] = ink[2];
        d[i + 3] = Math.max(d[i + 3], a * 255 * k);
      }
      // Clouds drift one pixel every couple of seconds and wrap around.
      for (const c of clouds) {
        const span = W + c.w;
        const ox = Math.round((((c.x + (reduced ? 0 : t / 2600) * c.speed) % span) + span) % span) - c.w;
        for (const [px, py, shade] of c.px) blend(d, ox + px, c.y + py, cloudWarm, cloudAlpha * shade);
      }
      ctx.putImageData(frame, 0, 0);
    };

    build();
    draw(performance.now());
    const ro = new ResizeObserver(() => {
      build();
      draw(performance.now());
    });
    ro.observe(canvas);
    let id = 0;
    if (!reduced) id = window.setInterval(() => draw(performance.now()), 450);
    return () => {
      ro.disconnect();
      clearInterval(id);
    };
  }, [themeKey, density, pixel, hour]);

  return <canvas ref={ref} className="pixel-backdrop" aria-hidden="true" />;
}
