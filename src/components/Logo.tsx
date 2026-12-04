import { Image, type ImageStyle, type StyleProp } from 'react-native';

// Built from assets/brand/logo-source.png by scripts/make-brand-assets.py. Transparent background,
// pink + white artwork: only place it on dark (black) backgrounds.
const FULL = require('../../assets/brand/logo-full.png');
const MARK = require('../../assets/brand/logo-mark.png');
const FULL_RATIO = 600 / 223; // width / height of logo-full.png

/**
 * The Lift Me logo.
 * - `full`: "LIFT ME" (pink + white)
 * - `mark`: the same logo centred in a square (for square spots; there is no separate symbol)
 */
export function Logo({ variant = 'full', width = 260, style }: {
  variant?: 'full' | 'mark'; width?: number; style?: StyleProp<ImageStyle>;
}) {
  const full = variant === 'full';
  return (
    <Image
      source={full ? FULL : MARK}
      style={[{ width, height: full ? width / FULL_RATIO : width }, style]}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel="Lift Me"
    />
  );
}
