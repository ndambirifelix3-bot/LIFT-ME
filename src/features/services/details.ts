import type { AirportTrip } from '@/features/booking/store';
import type { ServiceKey } from './catalog';

export type DetailsDraft = Record<string, string>;

/** What's still missing before this service can be booked ("" = ready). The server checks again. */
export function detailsProblem(service: ServiceKey, d: DetailsDraft, seats: number): string {
  if (service === 'delivery') {
    if (!d.receiver_name?.trim()) return 'Add the receiver’s name.';
    if ((d.receiver_phone ?? '').replace(/[^0-9]/g, '').length < 7) return 'Add the receiver’s phone number.';
    if (!d.item?.trim()) return 'Say what you are sending.';
  }
  if (service === 'towing') {
    if (!d.vehicle?.trim()) return 'Say which car needs towing.';
    if (!d.problem?.trim()) return 'Say what’s wrong with the car.';
  }
  if (service === 'group') {
    const n = Number(d.passengers);
    if (!Number.isInteger(n) || n < 1) return 'How many people are travelling?';
    if (n > seats) return `This vehicle seats up to ${seats}. Choose a bigger one.`;
  }
  if (service === 'airport' && d.flight && !/^[A-Za-z0-9 ]{2,10}$/.test(d.flight.trim())) return 'Check the flight number (e.g. KQ 101).';
  return '';
}

/** The details sent to request_ride for this service (null for a normal ride). */
export function detailsPayload(service: ServiceKey, d: DetailsDraft, airport: AirportTrip | null): Record<string, unknown> | null {
  if (service === 'delivery') return { receiver_name: d.receiver_name, receiver_phone: d.receiver_phone, item: d.item, notes: d.notes };
  if (service === 'towing') return { vehicle: d.vehicle, plate: d.plate, problem: d.problem };
  if (service === 'group') return { passengers: Number(d.passengers), notes: d.notes };
  if (service === 'airport' && airport) return { direction: airport.direction, airport: airport.code, flight: d.flight, luggage: Number(d.luggage ?? 0), notes: d.notes };
  return null;
}

/** One-line summary for drivers and receipts, e.g. "To Mary (0712…) · Documents". */
export function detailsSummary(service: string, d: Record<string, unknown> | null | undefined): string[] {
  if (!d) return [];
  const s = (k: string) => (d[k] == null ? '' : String(d[k]));
  if (service === 'delivery') return [`Deliver to ${s('receiver_name')} · ${s('receiver_phone')}`, `Package: ${s('item')}`, ...(s('notes') ? [`Note: ${s('notes')}`] : [])];
  if (service === 'airport') {
    return [
      `${s('direction') === 'to' ? 'To' : 'From'} the airport (${s('airport')})${s('flight') ? ` · Flight ${s('flight')}` : ''}`,
      `${s('luggage') || '0'} bag${s('luggage') === '1' ? '' : 's'}`,
      ...(s('notes') ? [`Note: ${s('notes')}`] : []),
    ];
  }
  if (service === 'towing') return [`Tow: ${s('vehicle')}${s('plate') ? ` (${s('plate')})` : ''}`, `Problem: ${s('problem')}`];
  if (service === 'group') return [`Group of ${s('passengers')}`, ...(s('notes') ? [`Note: ${s('notes')}`] : [])];
  return [];
}
