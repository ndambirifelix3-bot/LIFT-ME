export type DemandCell = { lat: number; lng: number; requests: number; missed: number };
export type DemandMapProps = {
  center: { lat: number; lng: number };
  cells: DemandCell[];
  drivers: { lat: number; lng: number }[];
  /** requests = every request; missed = only those nobody took. */
  mode: 'requests' | 'missed';
  height?: number;
};
