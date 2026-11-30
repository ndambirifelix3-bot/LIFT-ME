import { Platform } from 'react-native';

/**
 * Web: a few seconds after the app opens, download the code for all screens in the background
 * (list made at build time: /precache.json). The service worker keeps them, so screens open
 * instantly instead of loading on demand over a slow connection. Skipped on "Data saver".
 */
export function warmScreens() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  if (nav.connection?.saveData || nav.connection?.effectiveType === '2g' || nav.connection?.effectiveType === 'slow-2g') return;
  const idle = (fn: () => void) =>
    'requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 10_000 }) : setTimeout(fn, 1000);
  setTimeout(() => idle(async () => {
    try {
      const res = await fetch('/precache.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const files = (await res.json()) as string[];
      const loaded = new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname));
      for (const f of files) {
        if (loaded.has(f)) continue;
        // One at a time, so the app itself never waits behind these.
        await fetch(f, { priority: 'low' } as RequestInit).catch(() => undefined);
      }
    } catch {
      // offline or blocked: screens still load on demand
    }
  }), 5000);
}
