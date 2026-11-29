import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { callDuration, callLogText, formatCallTime, type RideCall } from '@/features/calls/useRideCall';

const base = { id: 'x', ride_id: 'r', caller_id: 'a', callee_id: 'b', caller_role: 'driver', created_at: '2026-11-29T10:00:00Z' } as RideCall;

describe('call log', () => {
  it('formats durations', () => {
    expect(formatCallTime(0)).toBe('0:00');
    expect(formatCallTime(135)).toBe('2:15');
  });
  it('measures from answer to hang-up', () => {
    expect(callDuration({ answered_at: '2026-11-29T10:00:05Z', ended_at: '2026-11-29T10:02:20Z' })).toBe(135);
    expect(callDuration({ answered_at: null, ended_at: '2026-11-29T10:02:20Z' })).toBe(0);
  });
  it('describes each outcome', () => {
    expect(callLogText({ ...base, status: 'ended', answered_at: '2026-11-29T10:00:05Z', ended_at: '2026-11-29T10:01:05Z' })).toBe('Call · 1:00');
    expect(callLogText({ ...base, status: 'missed', answered_at: null, ended_at: null })).toBe('Missed call');
    expect(callLogText({ ...base, status: 'declined', answered_at: null, ended_at: null })).toBe('Declined call');
    expect(callLogText({ ...base, status: 'failed', answered_at: null, ended_at: null })).toBe('Call could not connect');
  });
});
