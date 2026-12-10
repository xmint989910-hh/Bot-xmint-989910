import type { ThemePreference } from '../core/types';

export type ResolvedTheme = 'light' | 'dark' | 'amoled';

/**
 * Resolve theme preference using system setting and local time of day:
 * - explicit light / dark / amoled are respected directly
 * - auto: prefers-color-scheme dark => amoled late night (23:00–05:59), else dark;
 *         otherwise light during daytime (06:00–18:59), dark evening (19:00–22:59), amoled night (23:00–05:59).
 */
export function resolveTheme(
  pref: ThemePreference,
  hour: number = new Date().getHours(),
  systemPrefersDark: boolean = typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
): ResolvedTheme {
  if (pref === 'light' || pref === 'dark' || pref === 'amoled') {
    return pref;
  }
  const isLateNight = hour >= 23 || hour < 6;
  const isEvening = hour >= 19 && hour < 23;
  if (isLateNight) return 'amoled';
  if (systemPrefersDark || isEvening) return 'dark';
  return 'light';
}

export function cycleTheme(current: ThemePreference): ThemePreference {
  const order: ThemePreference[] = ['auto', 'light', 'dark', 'amoled'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function getThemeLabel(pref: ThemePreference): string {
  switch (pref) {
    case 'auto':
      return 'Otomatis';
    case 'light':
      return 'Terang';
    case 'dark':
      return 'Gelap';
    case 'amoled':
      return 'AMOLED';
  }
}

/** Gentle optional haptic pulse where supported (never throws). */
export function triggerHaptic(pattern: 'light' | 'medium' | 'heavy' | number | number[] = 'light'): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const resolved =
        pattern === 'light'
          ? 8
          : pattern === 'medium'
            ? 14
            : pattern === 'heavy'
              ? [18, 24, 18]
              : pattern;
      navigator.vibrate(resolved);
    }
  } catch {
    // Ignore unsupported environments
  }
}
