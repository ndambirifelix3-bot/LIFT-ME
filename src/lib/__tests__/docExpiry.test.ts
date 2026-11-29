import { describe, expect, it } from '@jest/globals';
import { daysUntil, docState, docStateLabel, parseIsoDate } from '../../features/driver/docExpiry';
import { friendlyError } from '../errors';

describe('document expiry', () => {
  const t = { has_expiry: true };
  it('reads the state of a document', () => {
    expect(docState(null, t, '2026-11-29').state).toBe('missing');
    expect(docState({ expires_on: null }, t, '2026-11-29').state).toBe('no_date');
    expect(docState({ expires_on: '2026-11-28' }, t, '2026-11-29').state).toBe('expired');
    expect(docState({ expires_on: '2026-12-10' }, t, '2026-11-29')).toEqual({ state: 'soon', days: 11 });
    expect(docState({ expires_on: '2027-06-01' }, t, '2026-11-29').state).toBe('ok');
    expect(docState({ expires_on: null }, { has_expiry: false }, '2026-11-29').state).toBe('ok');
  });
  it('counts days and labels them', () => {
    expect(daysUntil('2026-12-01', '2026-11-29')).toBe(2);
    expect(docStateLabel({ state: 'soon', days: 1 })).toBe('Expires in 1 day');
    expect(docStateLabel({ state: 'expired', days: -1 }, '2026-11-28')).toBe('Expired 28 Nov 2026');
  });
  it('accepts only real dates', () => {
    expect(parseIsoDate('2027-3-31')).toBe('2027-03-31');
    expect(parseIsoDate('2027-02-30')).toBeNull();
    expect(parseIsoDate('31/03/2027')).toBeNull();
  });
});

describe('expiry error messages', () => {
  it('names the documents', () => {
    expect(friendlyError(new Error('document_expired: Driving Licence'))).toBe('Expired: Driving Licence. Upload the new one in Account → My documents.');
    expect(friendlyError(new Error('missing_expiry_dates: PSV Badge, Insurance Certificate'))).toContain('PSV Badge, Insurance Certificate');
  });
});
