import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { colors, type } from '@/theme';
import type { DemandMapProps } from './DemandMap.types';

/**
 * Admin demand map (web): a heat map of pickups (light → dark pink where it's busiest), or of missed requests (orange),
 * with drivers online now as black dots. Same free map as the rider app (MapLibre + OpenFreeMap).
 */
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
type MapLibre = typeof import('maplibre-gl');

const HEAT = {
  requests: ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(255,79,163,0)', 0.2, '#FFB3D6', 0.5, '#FF4FA3', 0.8, '#DB006E', 1, '#7A0040'],
  missed: ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(255,111,0,0)', 0.2, '#FFE0B2', 0.5, '#FB8C00', 1, '#BF360C'],
} as const;

export function DemandMap({ center, cells, drivers, mode, height = 420 }: DemandMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('maplibre-gl')
      .then((mod) => {
        const ml = ((mod as unknown as { default?: MapLibre }).default ?? mod) as MapLibre;
        if (cancelled || !box.current) return;
        const map = new ml.Map({
          container: box.current, style: STYLE_URL, center: [center.lng, center.lat], zoom: 11,
          attributionControl: false, dragRotate: false, pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        });
        map.touchZoomRotate.disableRotation();
        map.addControl(new ml.AttributionControl({ compact: true }), 'top-right');
        map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        map.on('load', () => {
          map.addSource('demand', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addSource('drivers', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({
            id: 'demand-heat', type: 'heatmap', source: 'demand',
            paint: {
              'heatmap-weight': ['get', 'weight'],
              'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 15, 1.6],
              'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 12, 15, 40],
              'heatmap-opacity': 0.85,
              'heatmap-color': HEAT.requests as any,
            },
          });
          map.addLayer({
            id: 'drivers-dot', type: 'circle', source: 'drivers',
            paint: { 'circle-radius': 6, 'circle-color': colors.black, 'circle-stroke-color': colors.white, 'circle-stroke-width': 2 },
          });
          setReady(true);
        });
        mapRef.current = map;
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New data or mode: redraw, and zoom to where the requests are.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const value = (c: (typeof cells)[number]) => (mode === 'missed' ? c.missed : c.requests);
    const points = cells.filter((c) => value(c) > 0);
    // Weights from 0 to 1 against the busiest square (square root, so quieter places still show; only the busiest turn red).
    const top = Math.max(1, ...points.map(value));
    (map.getSource('demand') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: points.map((c) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [c.lng, c.lat] },
        properties: { weight: Math.max(0.15, Math.sqrt(value(c) / top)) },
      })),
    });
    (map.getSource('drivers') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: drivers.map((d) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lng, d.lat] }, properties: {} })),
    });
    map.setPaintProperty('demand-heat', 'heatmap-color', HEAT[mode] as any);
    if (points.length) {
      const lngs = points.map((c) => c.lng);
      const lats = points.map((c) => c.lat);
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 48, maxZoom: 14, duration: 0 });
    } else {
      map.jumpTo({ center: [center.lng, center.lat], zoom: 11 });
    }
  }, [cells, drivers, mode, ready, center.lat, center.lng]);

  if (failed) return <Text style={type.small}>The map could not load. Check the internet connection.</Text>;
  return (
    <View style={{ height, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.ivory }}
      accessibilityLabel={mode === 'missed' ? 'Map of missed ride requests' : 'Map of ride requests'}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
}
