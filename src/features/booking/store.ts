import { create } from 'zustand';
import type { LatLng } from '@/components/Map.types';
import type { Quote } from '@/features/rides/types';
import type { ServiceCard } from '@/features/services/catalog';

export type Place = LatLng & { address: string };

/** Airport cab: which airport, and are we going to it or coming from it. */
export type AirportTrip = { code: string; name: string; direction: 'to' | 'from' };

type BookingState = {
  /** Which home-screen card started this booking (ride, boda, delivery, airport, towing, group, later). */
  card: ServiceCard['id'];
  airport: AirportTrip | null;
  pickup: Place | null;
  dropoff: Place | null;
  pickupNote: string;
  quote: Quote | null;
  setPickup: (p: Place | null) => void;
  setDropoff: (p: Place | null) => void;
  setPickupNote: (n: string) => void;
  setQuote: (q: Quote | null) => void;
  /** Start a fresh booking for a service (keeps nothing from the last one). */
  start: (card: ServiceCard['id'], preset?: { pickup?: Place | null; dropoff?: Place | null; airport?: AirportTrip | null }) => void;
  reset: () => void;
};

/** Holds the booking in progress while the passenger moves between booking screens. */
export const useBooking = create<BookingState>((set) => ({
  card: 'ride',
  airport: null,
  pickup: null,
  dropoff: null,
  pickupNote: '',
  quote: null,
  setPickup: (pickup) => set({ pickup, quote: null }),
  setDropoff: (dropoff) => set({ dropoff, quote: null }),
  setPickupNote: (pickupNote) => set({ pickupNote }),
  setQuote: (quote) => set({ quote }),
  start: (card, preset) =>
    set({ card, airport: preset?.airport ?? null, pickup: preset?.pickup ?? null, dropoff: preset?.dropoff ?? null, pickupNote: '', quote: null }),
  reset: () => set({ card: 'ride', airport: null, pickup: null, dropoff: null, pickupNote: '', quote: null }),
}));
