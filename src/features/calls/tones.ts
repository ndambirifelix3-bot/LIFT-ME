// Ringing sounds made in the browser (no audio files): a ringtone for the callee,
// a soft "ringing" tone for the caller. Browsers may stay silent until the person has tapped the page.

type Stop = () => void;

export function playTone(kind: 'ringtone' | 'ringback'): Stop {
  if (typeof window === 'undefined') return () => undefined;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => undefined;
  const ctx = new Ctx();
  ctx.resume().catch(() => undefined);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const freqs = kind === 'ringtone' ? [880, 660] : [440, 480];
  const oscs = freqs.map((f) => {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start();
    return o;
  });
  const level = kind === 'ringtone' ? 0.25 : 0.08;
  // Ringtone: short double bursts every 2 s. Ringback: 1 s on, 3 s off.
  const pattern = kind === 'ringtone' ? [[0, 0.4], [0.6, 1.0]] : [[0, 1.0]];
  const period = kind === 'ringtone' ? 2 : 4;
  let next = ctx.currentTime;
  const schedule = () => {
    while (next < ctx.currentTime + 4) {
      for (const [a, b] of pattern) {
        gain.gain.setValueAtTime(level, next + a);
        gain.gain.setValueAtTime(0, next + b);
      }
      next += period;
    }
  };
  schedule();
  const timer = setInterval(schedule, 1000);
  const vibrate = kind === 'ringtone' && 'vibrate' in navigator;
  const buzz = vibrate ? setInterval(() => navigator.vibrate?.([400, 200, 400]), 2000) : null;
  return () => {
    clearInterval(timer);
    if (buzz) clearInterval(buzz);
    if (vibrate) navigator.vibrate?.(0);
    oscs.forEach((o) => o.stop());
    ctx.close().catch(() => undefined);
  };
}
