import { describe, expect, it } from '@jest/globals';
import { detailsPayload, detailsProblem, detailsSummary } from '@/features/services/details';

describe('service details', () => {
  it('delivery needs receiver, phone and item', () => {
    expect(detailsProblem('delivery', {}, 0)).toMatch(/receiver’s name/);
    expect(detailsProblem('delivery', { receiver_name: 'Mary', receiver_phone: '07' }, 0)).toMatch(/phone/);
    expect(detailsProblem('delivery', { receiver_name: 'Mary', receiver_phone: '0712345678' }, 0)).toMatch(/sending/);
    expect(detailsProblem('delivery', { receiver_name: 'Mary', receiver_phone: '0712345678', item: 'Docs' }, 0)).toBe('');
  });
  it('food needs the place, the order number and prepayment', () => {
    expect(detailsProblem('food', {}, 0)).toMatch(/restaurant/);
    expect(detailsProblem('food', { place_name: 'KFC' }, 0)).toMatch(/order number/);
    expect(detailsProblem('food', { place_name: 'KFC', order_ref: '12' }, 0)).toMatch(/already paid/);
    expect(detailsProblem('food', { place_name: 'KFC', order_ref: '12', prepaid: 'yes' }, 0)).toBe('');
    expect(detailsPayload('food', { place_name: 'KFC', order_ref: '12', prepaid: 'yes', leave_at_door: 'yes' }, null))
      .toMatchObject({ place_name: 'KFC', order_ref: '12', prepaid: true, leave_at_door: true });
    expect(detailsSummary('food', { place_name: 'KFC', order_ref: '12', prepaid: true })).toEqual(['Collect order 12 at KFC (already paid)']);
  });
  it('group size must fit the vehicle', () => {
    expect(detailsProblem('group', { passengers: '20' }, 14)).toMatch(/up to 14/);
    expect(detailsProblem('group', { passengers: '12' }, 14)).toBe('');
  });
  it('towing needs the car and the problem', () => {
    expect(detailsProblem('towing', { vehicle: 'Probox' }, 1)).toMatch(/wrong/);
    expect(detailsProblem('towing', { vehicle: 'Probox', problem: 'Flat' }, 1)).toBe('');
  });
  it('rides need nothing', () => {
    expect(detailsProblem('ride', {}, 4)).toBe('');
    expect(detailsPayload('ride', {}, null)).toBeNull();
  });
  it('airport payload carries direction and airport', () => {
    expect(detailsPayload('airport', { flight: 'KQ 101', luggage: '2' }, { code: 'NBO', name: 'JKIA', direction: 'from' }))
      .toEqual({ direction: 'from', airport: 'NBO', flight: 'KQ 101', luggage: 2, notes: undefined });
  });
  it('summaries for drivers', () => {
    expect(detailsSummary('delivery', { receiver_name: 'Mary', receiver_phone: '0712345678', item: 'Docs' })).toEqual(['Deliver to Mary · 0712345678', 'Package: Docs']);
    expect(detailsSummary('airport', { direction: 'to', airport: 'NBO', flight: 'KQ101', luggage: 1 })[0]).toBe('To the airport (NBO) · Flight KQ101');
    expect(detailsSummary('ride', {})).toEqual([]);
  });
});
