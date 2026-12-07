import type { Tables } from '@/types/database';

// Helper functions that take a ride (e.g. ride_money) show up as extra "columns" in the generated types;
// they are not part of a ride row the app reads.
type RideHelpers = 'delivery_code_needed' | 'is_delivery' | 'ride_commission_percent' | 'ride_money' | 'ride_pickup_time_text' | 'ride_pin_needed';
export type Ride = Omit<Tables<'rides'>, RideHelpers>;
export type RideStatus = Ride['status'];
export type Payment = Tables<'payments'>;

export type QuoteOption = {
  ride_type: string;
  display_name: string;
  description: string;
  seats: number;
  /** 'car' or 'motorcycle' (boda). */
  vehicle_kind?: string;
  is_electric?: boolean;
  /** ride | delivery | airport | towing | group */
  service?: 'ride' | 'delivery' | 'food' | 'airport' | 'towing' | 'group';
  fare: number;
  /** Fare without busy-time pricing (scheduled rides pay this). */
  base_fare?: number;
  /** Busy-time multiplier, 1 = normal price. */
  surge?: number;
  currency: string;
};

export type Quote = {
  id: string;
  /** The market of the pickup point: decides currency, km/mi and payment methods. */
  market_code: string;
  options: QuoteOption[];
  currency: string;
  distance_m: number;
  duration_s: number;
  polyline: string | null;
  expires_at: string;
};

export type RideDetails = {
  ride: Omit<Ride, 'pickup' | 'dropoff'>;
  driver: null | {
    id: string;
    full_name: string;
    phone: string | null;
    photo_path: string | null;
    rating: number | null;
    vehicle: { make: string; model: string; colour: string; plate: string; year: number } | null;
    location: { lat: number; lng: number; heading: number | null; updated_at: string } | null;
  };
  passenger: { id: string; full_name: string; phone: string | null; rating: number | null } | null;
  /** The ride's market (currency decimals, km/mi, emergency numbers). */
  market: Omit<Tables<'markets'>, 'created_at' | 'updated_at'> | null;
  payment: Payment | null;
  my_rating: Tables<'ratings'> | null;
  events: Tables<'ride_events'>[] | null;
};

export const ACTIVE_STATUSES: RideStatus[] = ['searching', 'accepted', 'arrived', 'in_progress'];
