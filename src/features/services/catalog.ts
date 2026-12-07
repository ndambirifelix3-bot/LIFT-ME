import type { ArtKind } from '@/components/ServiceArt';

/** The services on the home screen. `service` matches pricing.service in the database. */
export type ServiceKey = 'ride' | 'delivery' | 'food' | 'airport' | 'towing' | 'group';

export type ServiceCard = {
  id: 'ride' | 'boda' | 'later' | 'food' | 'delivery' | 'airport' | 'towing' | 'group';
  service: ServiceKey;
  title: string;
  subtitle: string;
  art: ArtKind;
  /** Booking screens: title and the two address labels. */
  planTitle: string;
  pickupLabel: string;
  dropoffLabel: string;
};

export const SERVICE_CARDS: Record<ServiceCard['id'], ServiceCard> = {
  ride: { id: 'ride', service: 'ride', title: 'Ride', subtitle: 'Cars for every budget', art: 'car', planTitle: 'Plan your ride', pickupLabel: 'Pickup location', dropoffLabel: 'Where to?' },
  boda: { id: 'boda', service: 'ride', title: 'Boda', subtitle: 'Beat the traffic', art: 'boda', planTitle: 'Plan your boda ride', pickupLabel: 'Pickup location', dropoffLabel: 'Where to?' },
  later: { id: 'later', service: 'ride', title: 'Book later', subtitle: 'Up to 7 days ahead', art: 'later', planTitle: 'Book a ride for later', pickupLabel: 'Pickup location', dropoffLabel: 'Where to?' },
  food: { id: 'food', service: 'food', title: 'Food delivery', subtitle: 'From any restaurant or hotel', art: 'food', planTitle: 'Get your food delivered', pickupLabel: 'Restaurant, hotel or shop', dropoffLabel: 'Deliver to' },
  delivery: { id: 'delivery', service: 'delivery', title: 'Package delivery', subtitle: 'Send parcels across town', art: 'parcel', planTitle: 'Send a package', pickupLabel: 'Pick up the package from', dropoffLabel: 'Deliver to' },
  airport: { id: 'airport', service: 'airport', title: 'Airport cab', subtitle: 'To and from the airport', art: 'airport', planTitle: 'Airport ride', pickupLabel: 'Pickup location', dropoffLabel: 'Where to?' },
  towing: { id: 'towing', service: 'towing', title: 'Towing', subtitle: 'Broken down? We’ll tow it', art: 'tow', planTitle: 'Request a tow', pickupLabel: 'Where is the car?', dropoffLabel: 'Tow it to (garage or home)' },
  group: { id: 'group', service: 'group', title: 'Group hire', subtitle: 'Vans and buses for groups', art: 'shuttle', planTitle: 'Group hire', pickupLabel: 'Pickup location', dropoffLabel: 'Where to?' },
};

/** Home screen rows. Boda only where bodas run (Kenya). */
export const GET_AROUND: ServiceCard['id'][] = ['ride', 'boda', 'later'];
export const MORE_SERVICES: ServiceCard['id'][] = ['food', 'delivery', 'airport', 'towing', 'group'];
