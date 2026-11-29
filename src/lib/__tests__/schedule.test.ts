import { describe, expect, it } from '@jest/globals';
import { dayLabel, earliestPickup, scheduleDays, timeSlots } from '@/features/rides/schedule';

describe('booking for later', () => {
  const now = new Date(2026, 10, 29, 14, 7); // Sun 29 Nov 2026, 14:07 local

  it('earliest pickup is 30+ minutes away on a 15-minute mark', () => {
    const t = earliestPickup(now);
    expect(t.getHours()).toBe(14);
    expect(t.getMinutes()).toBe(45);
  });

  it('offers today through 7 days ahead', () => {
    const days = scheduleDays(now);
    expect(days).toHaveLength(8);
    expect(dayLabel(days[0], now)).toBe('Today');
    expect(dayLabel(days[1], now)).toBe('Tomorrow');
  });

  it('today starts at the earliest time; the last day stops at now + 7 days', () => {
    const days = scheduleDays(now);
    const today = timeSlots(days[0], now);
    expect(today[0].getTime()).toBe(earliestPickup(now).getTime());
    expect(today.at(-1)!.getHours()).toBe(23);
    const last = timeSlots(days[7], now);
    expect(last.at(-1)!.getTime()).toBeLessThanOrEqual(now.getTime() + 7 * 86_400_000);
    expect(timeSlots(days[3], now)).toHaveLength(96);
  });

  it('late at night, today has no times left and tomorrow is first', () => {
    const late = new Date(2026, 10, 29, 23, 40);
    const days = scheduleDays(late);
    expect(dayLabel(days[0], late)).toBe('Tomorrow');
    expect(timeSlots(days[0], late)[0].getHours()).toBe(0);
  });
});
