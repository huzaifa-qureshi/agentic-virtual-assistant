import { useEffect, useRef } from 'react';

/**
 * A quiet, procedurally drawn pixel-art night landscape: dithered ridges,
 * a crescent moon and a few twinkling stars. Rendered at low resolution
 * into ImageData and scaled up with crisp pixels.
 */

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((r) => r.map((v) => (v + 0.5) / 16));

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function parseColor(v: string): [number, number, number] {
  const hex = v.trim().replace('#', '');
  if (hex.length >= 6) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  return [200, 200, 200];
}

interface Props {
  /** Changing this redraws with the current theme colors. */
  themeKey: string;
  density?: 'full' | 'quiet';
  pixel?: number;
}

export function PixelBackdrop({ themeKey, density = 'full', pixel = 3 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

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

    let base: ImageData | null = null;
    let stars: Array<{ x: number; y: number; a: number; tw: number; ph: number }> = [];
    let W = 0;
    let H = 0;

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(1, Math.ceil(rect.width / pixel));
      H = Math.max(1, Math.ceil(rect.height / pixel));
      canvas.width = W;
      canvas.height = H;
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const put = (x: number, y: number, c: [number, number, number], a: number) => {
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        const i = (y * W + x) * 4;
        // simple "over" blend into the buffer
        const sa = a;
        const da = d[i + 3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa <= 0) return;
        d[i] = (c[0] * sa + d[i] * da * (1 - sa)) / oa;
        d[i + 1] = (c[1] * sa + d[i + 1] * da * (1 - sa)) / oa;
        d[i + 2] = (c[2] * sa + d[i + 2] * da * (1 - sa)) / oa;
        d[i + 3] = oa * 255;
      };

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

      const quiet = density === 'quiet';
      const layers = [
        { f: ridge(0, 0.64, 0.11, 1.3), c: prim, a: 0.11 * k, fade: 0.9 },
        { f: ridge(1, 0.78, 0.08, 2.1), c: ink, a: 0.06 * k, fade: 0.7 },
        { f: ridge(2, 0.91, 0.05, 3.2), c: ink, a: 0.09 * k, fade: 0.5 },
      ];
      const skyline = new Float32Array(W).fill(H);
      for (const L of layers) {
        for (let x = 0; x < W; x++) {
          const top = Math.round(L.f(x));
          skyline[x] = Math.min(skyline[x], top);
          const span = Math.max(4, H * L.fade);
          for (let y = Math.max(0, top); y < H; y++) {
            const depth = Math.min(1, (y - top) / span);
            const density = 0.1 + depth * 0.55;
            if (y === top || BAYER[y & 3][x & 3] < density) put(x, y, L.c, L.a * (quiet ? 0.6 : 1));
          }
        }
      }

      // little pixel pines along the nearest ridge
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

      // crescent moon
      const mx = Math.round(W * 0.78);
      const my = Math.round(H * 0.2);
      const mr = Math.max(5, Math.round(Math.min(W, H) * 0.045));
      for (let y = -mr; y <= mr; y++) {
        for (let x = -mr; x <= mr; x++) {
          const inA = x * x + y * y <= mr * mr;
          const ox = x - mr * 0.5;
          const oy = y + mr * 0.25;
          const inB = ox * ox + oy * oy <= mr * mr * 0.85;
          if (inA && !inB) put(mx + x, my + y, tert, 0.55 * k);
        }
      }
      // faint halo
      for (let y = -mr * 3; y <= mr * 3; y++) {
        for (let x = -mr * 3; x <= mr * 3; x++) {
          const dd = Math.sqrt(x * x + y * y) / (mr * 3);
          if (dd < 1 && dd > 0.36 && BAYER[(my + y) & 3][(mx + x) & 3] < (1 - dd) * 0.22) put(mx + x, my + y, tert, 0.18 * k);
        }
      }

      base = img;
      const sr = rng(3);
      const count = Math.round((W * H) / (quiet ? 1400 : 700));
      stars = [];
      for (let i = 0; i < count; i++) {
        const x = Math.floor(sr() * W);
        const y = Math.floor(sr() * H * 0.62);
        if (y >= skyline[x] - 2) continue;
        if (Math.abs(x - mx) < mr * 2 && Math.abs(y - my) < mr * 2) continue;
        stars.push({ x, y, a: 0.15 + sr() * 0.45, tw: sr() < 0.3 ? 1 : 0, ph: sr() * 6.28 });
      }
    };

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
  }, [themeKey, density, pixel]);

  return <canvas ref={ref} className="pixel-backdrop" aria-hidden="true" />;
}
