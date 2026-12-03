import { expect, test } from '@jest/globals';
import { weekLabel } from '../statements';

test('week label runs Monday to Sunday, across months', () => {
  expect(weekLabel('2026-11-24')).toBe('24 Nov – 30 Nov 2026');
  expect(weekLabel('2026-12-28')).toBe('28 Dec – 3 Jan 2027');
});
