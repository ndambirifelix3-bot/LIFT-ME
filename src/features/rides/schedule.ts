// Booking for later: which days and times a passenger can pick (the server checks again).

export const SCHEDULE_MIN_MINUTES = 30;
export const SCHEDULE_MAX_DAYS = 7;
export const SLOT_MINUTES = 15;

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** The first pickup time allowed: now + 30 minutes, rounded up to the next 15-minute mark. */
export function earliestPickup(now: Date): Date {
  const t = new Date(now.getTime() + SCHEDULE_MIN_MINUTES * 60_000);
  t.setSeconds(0, 0);
  const extra = t.getMinutes() % SLOT_MINUTES;
  if (extra) t.setMinutes(t.getMinutes() + SLOT_MINUTES - extra);
  return t;
}

/** Days that have at least one allowed time: today (if not too late) up to 7 days ahead. */
export function scheduleDays(now: Date): Date[] {
  const first = earliestPickup(now);
  const last = new Date(now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000);
  const days: Date[] = [];
  for (let d = startOfDay(first); d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d);
  return days;
}

/** Pickup times on that day, every 15 minutes, between the earliest and latest allowed. */
export function timeSlots(day: Date, now: Date): Date[] {
  const first = earliestPickup(now);
  const last = new Date(now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000);
  const slots: Date[] = [];
  for (let m = 0; m < 24 * 60; m += SLOT_MINUTES) {
    const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
    if (t >= first && t <= last) slots.push(t);
  }
  return slots;
}

export function dayLabel(day: Date, now: Date): string {
  const diff = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function timeLabel(t: Date): string {
  return t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** "Tomorrow, 7:15 AM" / "Sat 30 Nov, 7:15 AM". */
export function pickupLabel(iso: string | Date, now = new Date()): string {
  const t = new Date(iso);
  return `${dayLabel(t, now)}, ${timeLabel(t)}`;
}
