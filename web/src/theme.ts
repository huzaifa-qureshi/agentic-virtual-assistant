import { argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeTonalSpot, TonalPalette, type DynamicColor } from '@material/material-color-utilities';
import type { CSSProperties } from 'react';

export const ACCENTS = [
  { name: 'Iris', hex: '#7C8CF8' },
  { name: 'Amber', hex: '#F5B946' },
  { name: 'Lagoon', hex: '#3CCFBE' },
  { name: 'Fern', hex: '#6FD08C' },
  { name: 'Coral', hex: '#FF8A65' },
  { name: 'Orchid', hex: '#C58AF9' },
  { name: 'Sky', hex: '#6EB6FF' },
  { name: 'Rose', hex: '#F48FB1' },
];

export const PROJECT_COLORS = ['#4F8EF7', '#F2994A', '#3DBE7A', '#F2C94C', '#2EC4B6', '#B67DF2', '#EB5757', '#E36DA6'];

const ROLES = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer',
  'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer',
  'error', 'onError', 'errorContainer', 'onErrorContainer',
  'surface', 'onSurface', 'onSurfaceVariant', 'surfaceDim', 'surfaceBright',
  'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest',
  'outline', 'outlineVariant', 'inverseSurface', 'inverseOnSurface', 'inversePrimary',
] as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());

export function resolveDark(mode: 'dark' | 'light' | 'system'): boolean {
  if (mode === 'system') return window.matchMedia('(prefers-color-scheme: dark)').matches;
  return mode === 'dark';
}

/** Apply a Material 3 (tonal spot) scheme from an accent seed as CSS variables on :root. */
export function applyTheme(seed: string, mode: 'dark' | 'light' | 'system') {
  const dark = resolveDark(mode);
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), dark, 0);
  const root = document.documentElement;
  const colors: Record<string, string> = {};
  for (const role of ROLES) {
    const dc = (MaterialDynamicColors as unknown as Record<string, DynamicColor>)[role];
    if (!dc) continue;
    const hex = hexFromArgb(dc.getArgb(scheme));
    colors[role] = hex;
    root.style.setProperty(`--${kebab(role)}`, hex);
  }
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.surfaceContainerLowest ?? '#111');
  window.vaDesktop?.setTitleBarColors?.(colors.surfaceContainerLowest, colors.onSurfaceVariant);
  return { dark, colors };
}

const paletteCache = new Map<string, TonalPalette>();
function palette(hex: string) {
  let p = paletteCache.get(hex);
  if (!p) {
    const hct = Hct.fromInt(argbFromHex(hex));
    p = TonalPalette.fromHueAndChroma(hct.hue, Math.max(hct.chroma, 36));
    paletteCache.set(hex, p);
  }
  return p;
}

/** Per-project tonal colors, like a Material You "colored container" card. */
export function projectTone(hex: string, dark: boolean) {
  const p = palette(hex || PROJECT_COLORS[0]);
  const t = (n: number) => hexFromArgb(p.tone(n));
  return dark
    ? { container: t(25), onContainer: t(90), accent: t(80), onAccent: t(15), muted: t(70), soft: t(35), cell: t(15) }
    : { container: t(94), onContainer: t(15), accent: t(40), onAccent: t(98), muted: t(35), soft: t(88), cell: t(86) };
}

export function projectVars(hex: string, dark: boolean): CSSProperties {
  const c = projectTone(hex, dark);
  return {
    '--pc': c.container,
    '--on-pc': c.onContainer,
    '--pa': c.accent,
    '--on-pa': c.onAccent,
    '--pm': c.muted,
    '--ps': c.soft,
    '--pcell': c.cell,
  } as CSSProperties;
}
