import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Website only: keeping the app up to date after a new version is published.
 *
 * Each release renames the app's code files. A phone still running an older copy can then ask for a
 * file that no longer exists, and the screen would go blank. So:
 *  1. If loading part of the app fails like that, reload once to get the new version (never in a loop).
 *  2. When the app comes back to the screen (and every 15 minutes), check whether a newer version is
 *     published; if so, offer "Update" (see UpdateBanner).
 */
const isWeb = Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined';
const CODE = /\/_expo\/static\/js\/web\/[^"'\s]+\.js/;
const RELOAD_KEY = 'liftme.reloadedForUpdate';

let updateReady = false;
const listeners = new Set<() => void>();

/**
 * Fingerprint of the running app: the names of ALL its code files (entry + shared), e.g.
 * "entry-abc.js __common-def.js". A release can change only the shared file, so the entry alone isn't enough.
 */
const CORE = /\/(entry|__common|__expo-metro-runtime)-[a-f0-9]+\.js$/; // listed in the page; screen files load later
export function fingerprint(names: Iterable<string>): string {
  return [...new Set([...names].filter((n) => CORE.test(n)))].sort().join(' ');
}

function runningVersion(): string | null {
  if (!isWeb) return null;
  const names = [...document.querySelectorAll('script[src]')]
    .map((s) => (s as HTMLScriptElement).src.match(CODE)?.[0])
    .filter((n): n is string => !!n);
  return fingerprint(names) || null;
}

/** Reloads to fetch the newest version — at most once a minute, so a real outage can't cause a loop. */
export function reloadForUpdate(): boolean {
  if (!isWeb) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // storage blocked: still reload once
  }
  window.location.reload();
  return true;
}

/**
 * The "Update now" button: drop the saved copy of the old page (so the reload can't open it again),
 * ask for the newest service worker, then reload. The login stays (it's kept in the browser).
 */
export async function applyUpdate(): Promise<void> {
  if (!isWeb) return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('liftme-')).map(async (k) => (await caches.open(k)).delete('/__liftme-shell')));
    const reg = await navigator.serviceWorker?.getRegistration();
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 3000))]);
  } catch {
    // no service worker or cache: a plain reload still gets the new version
  }
  window.location.reload();
}

/** True for "a part of the app could not be loaded" errors (old version asking for a removed file). */
export function isStaleCodeError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? '');
  return /Loading (chunk|module|bundle)|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unexpected token '<'|expected expression, got '<'|Requiring unknown module/i.test(msg);
}

async function checkForUpdate() {
  const running = runningVersion();
  if (!running || updateReady) return;
  try {
    const res = await fetch('/', { cache: 'no-store' });
    const html = await res.text();
    const names = [...html.matchAll(new RegExp(CODE.source, 'g'))].map((m) => m[0]);
    const latest = fingerprint(names) || null;
    if (latest && latest !== running) {
      updateReady = true;
      listeners.forEach((l) => l());
    }
  } catch {
    // offline: try again later
  }
}

if (isWeb && process.env.NODE_ENV === 'production') {
  // A script tag of the app failed to load (file removed by a newer release).
  window.addEventListener(
    'error',
    (e) => {
      const target = e.target as HTMLScriptElement | null;
      if (target?.tagName === 'SCRIPT' && CODE.test(target.src || '')) reloadForUpdate();
      else if (isStaleCodeError(e.error ?? e.message)) reloadForUpdate();
    },
    true,
  );
  window.addEventListener('unhandledrejection', (e) => {
    if (isStaleCodeError(e.reason)) reloadForUpdate();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  // A small request (the page is a few KB), so checking often is cheap.
  setInterval(() => document.visibilityState === 'visible' && checkForUpdate(), 2 * 60 * 1000);
  setTimeout(checkForUpdate, 20_000);
}

/** True when a newer version of the website has been published since this copy loaded. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => updateReady,
    () => false,
  );
}
