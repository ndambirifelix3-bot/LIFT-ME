import { expect, test } from '@jest/globals';
import { csvFileName, toCsv } from '@/features/admin/csv';

test('header row, then values, Excel-friendly', () => {
  const csv = toCsv([{ Ride: 'AA842614', Fare: 1050, To: 'Sarit Centre, Westlands' }, { Ride: 'BB1', Fare: 12.5, To: null }]);
  expect(csv.startsWith('﻿Ride,Fare,To\r\n')).toBe(true);
  expect(csv).toContain('AA842614,1050,"Sarit Centre, Westlands"\r\n');
  expect(csv).toContain('BB1,12.5,\r\n');
});

test('quotes and line breaks are kept inside one cell', () => {
  expect(toCsv([{ Note: 'He said "hi"\nthen left' }])).toContain('"He said ""hi""\nthen left"');
});

test('text that looks like a formula is never run by Excel', () => {
  const csv = toCsv([{ Name: '=HYPERLINK("x")', Amount: -50, Phone: '+254700000001' }]);
  expect(csv).toContain(`"'=HYPERLINK(""x"")",-50,'+254700000001`);
});

test('empty download and file name', () => {
  expect(toCsv([])).toBe('﻿');
  expect(csvFileName('driver_money', null, '2026-11-01', '2026-11-30')).toBe('lift-me-driver-money-all-2026-11-01-to-2026-11-30.csv');
});
