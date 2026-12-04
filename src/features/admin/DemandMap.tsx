import { Text } from 'react-native';
import { type } from '@/theme';
import type { DemandMapProps } from './DemandMap.types';

/** Phone apps: the heat map is on the website only (the admin uses the website). */
export function DemandMap(_props: DemandMapProps) {
  return <Text style={type.small}>Open the admin on the website to see the map.</Text>;
}
