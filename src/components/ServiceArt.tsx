/**
 * Lift Me's own colourful service pictures (drawn in code, so they are tiny and sharp on every screen).
 * Each picture sits on a soft tinted background chosen per service.
 */
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

export type ArtKind = 'car' | 'boda' | 'parcel' | 'food' | 'airport' | 'tow' | 'shuttle' | 'later';

const Y = '#FF2E8F'; // Lift pink (bright, for pictures)
const K = '#101010'; // black
const GLASS = '#2B3440';

export const ART_BG: Record<ArtKind, string> = {
  car: '#FFE6F1',
  boda: '#E3F6EC',
  parcel: '#FFEBDA',
  food: '#FFF3D6',
  airport: '#E4EDFF',
  tow: '#FDE6E3',
  shuttle: '#DFF5F2',
  later: '#EFE8FE',
};

function Wheel({ x, y, r = 9 }: { x: number; y: number; r?: number }) {
  return (
    <G>
      <Circle cx={x} cy={y} r={r} fill={K} />
      <Circle cx={x} cy={y} r={r * 0.42} fill="#D9D9D9" />
    </G>
  );
}

function Shadow({ w = 46 }: { w?: number }) {
  return <Ellipse cx={60} cy={71} rx={w} ry={3.5} fill="#000" opacity={0.08} />;
}

function Car() {
  return (
    <G>
      <Shadow />
      <Path d="M14 54 Q14 44 25 42 L38 40 L49 28 Q53 24 61 24 L80 24 Q88 24 92 30 L101 40 Q109 42 109 50 L109 58 Q109 62 105 62 L18 62 Q14 62 14 58 Z" fill={Y} />
      <Path d="M44 40 L53 30 Q55 28 59 28 L69 28 L69 40 Z" fill={GLASS} />
      <Path d="M73 28 L80 28 Q86 28 89 33 L94 40 L73 40 Z" fill={GLASS} />
      <Rect x={58} y={17} width={18} height={7} rx={2} fill={K} />
      <Rect x={62} y={19} width={10} height={3} rx={1} fill={Y} />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <Rect key={i} x={30 + i * 9} y={47} width={4.5} height={4.5} fill={i % 2 ? Y : K} />
      ))}
      <Rect x={104} y={47} width={5} height={4} rx={1} fill="#FFFFFF" />
      <Rect x={14} y={48} width={4} height={4} rx={1} fill="#E8483B" />
      <Wheel x={34} y={62} r={10} />
      <Wheel x={89} y={62} r={10} />
    </G>
  );
}

function Boda() {
  return (
    <G>
      <Shadow w={40} />
      <Wheel x={30} y={60} r={12} />
      <Wheel x={92} y={60} r={12} />
      <Path d="M30 60 L50 44 L80 44 L92 60" stroke={K} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M46 44 Q50 34 62 34 L78 34 Q84 34 84 40 L84 46 L46 46 Z" fill="#2BB673" />
      <Path d="M58 34 Q60 28 68 28 L74 28 Q78 28 78 32 L78 34 Z" fill={K} />
      <Path d="M84 40 L90 26 L96 26" stroke={K} strokeWidth={4} fill="none" strokeLinecap="round" />
      <Circle cx={98} cy={30} r={3.5} fill={Y} />
      <Rect x={22} y={44} width={20} height={6} rx={3} fill="#2BB673" />
      {/* rider */}
      <Path d="M62 34 L66 20" stroke="#3D7BF7" strokeWidth={9} strokeLinecap="round" />
      <Path d="M66 22 L84 30" stroke="#3D7BF7" strokeWidth={4} strokeLinecap="round" />
      <Path d="M62 36 L70 46 L74 52" stroke={K} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={67} cy={11} r={7} fill={Y} />
      <Path d="M62 12 L72 12" stroke={K} strokeWidth={2.5} strokeLinecap="round" />
    </G>
  );
}

function Parcel() {
  return (
    <G>
      <Shadow w={38} />
      <Path d="M60 16 L96 28 L96 60 L60 72 Z" fill="#E08A2E" />
      <Path d="M60 16 L24 28 L24 60 L60 72 Z" fill="#F4A340" />
      <Path d="M24 28 L60 40 L96 28 L60 16 Z" fill="#F8BE6B" />
      <Path d="M60 40 L60 72" stroke="#C97420" strokeWidth={1.5} />
      <Path d="M42 22 L78 34 L78 44 L72 46 L72 37 L37 25 Z" fill="#FFE2B3" opacity={0.9} />
      <Path d="M31 45 L46 50 L46 60 L31 55 Z" fill="#FFFFFF" />
      <Path d="M86 8 L92 14 M92 8 L86 14" stroke={Y} strokeWidth={3} strokeLinecap="round" />
      <Circle cx={102} cy={20} r={3} fill={Y} />
    </G>
  );
}

/** A sealed takeaway bag with a steaming bowl sticker. */
function Food() {
  return (
    <G>
      <Shadow w={34} />
      <Path d="M50 20 Q50 10 60 10 Q70 10 70 20" stroke="#8A5A2B" strokeWidth={3} fill="none" strokeLinecap="round" />
      <Path d="M34 22 L86 22 L92 70 L28 70 Z" fill="#D9A066" />
      <Path d="M34 22 L86 22 L87 30 L33 30 Z" fill="#C48A4F" />
      <Rect x={52} y={26} width={16} height={8} rx={2} fill={Y} />
      <Circle cx={60} cy={50} r={13} fill="#FFFFFF" />
      <Path d="M50 50 L70 50 Q69 59 60 59 Q51 59 50 50 Z" fill="#F4A340" />
      <Path d="M55 46 Q53 43 55 40 M60 46 Q58 42 60 38 M65 46 Q63 43 65 40" stroke="#B0B0B0" strokeWidth={1.6} fill="none" strokeLinecap="round" />
      <Path d="M96 12 L100 20 L108 22 L100 24 L96 32 L92 24 L84 22 L92 20 Z" fill={Y} />
    </G>
  );
}

function Airport() {
  return (
    <G>
      <Path d="M8 58 Q30 54 46 44" stroke="#9DB9F5" strokeWidth={3} strokeDasharray="4 5" fill="none" strokeLinecap="round" />
      <G transform="rotate(-18 66 38)">
        <Path d="M30 38 Q30 32 38 32 L94 32 Q108 32 112 38 Q108 44 94 44 L38 44 Q30 44 30 38 Z" fill="#FFFFFF" stroke="#3D7BF7" strokeWidth={2} />
        <Path d="M58 32 L74 10 L82 10 L74 32 Z" fill="#3D7BF7" />
        <Path d="M58 44 L74 64 L82 64 L74 44 Z" fill="#2F64D6" />
        <Path d="M32 32 L28 20 L36 20 L42 32 Z" fill={Y} />
        {[0, 1, 2, 3, 4].map((i) => <Circle key={i} cx={50 + i * 9} cy={37} r={2} fill="#3D7BF7" />)}
        <Path d="M104 35 Q108 36 109 38 L102 38 Z" fill={GLASS} />
      </G>
    </G>
  );
}

function Tow() {
  return (
    <G>
      <Shadow w={50} />
      <Rect x={10} y={46} width={66} height={8} rx={2} fill="#5B5B5B" />
      {/* small pink car on the flatbed */}
      <Path d="M16 46 Q16 38 24 37 L32 36 L39 28 Q41 26 46 26 L56 26 Q61 26 63 30 L68 36 Q74 37 74 42 L74 46 Z" fill={Y} />
      <Path d="M36 36 L41 30 L49 30 L49 36 Z" fill={GLASS} />
      <Path d="M53 30 L58 30 L62 36 L53 36 Z" fill={GLASS} />
      <Path d="M76 30 L76 60 L110 60 L110 44 L102 30 Z" fill="#E8483B" />
      <Path d="M82 34 L99 34 L105 44 L82 44 Z" fill={GLASS} />
      <Rect x={96} y={20} width={8} height={5} rx={2} fill={Y} />
      <Path d="M76 40 L68 22" stroke={K} strokeWidth={3} strokeLinecap="round" />
      <Wheel x={26} y={62} />
      <Wheel x={48} y={62} />
      <Wheel x={96} y={62} />
    </G>
  );
}

function Shuttle() {
  return (
    <G>
      <Shadow w={52} />
      <Path d="M8 56 L8 26 Q8 18 16 18 L100 18 Q110 18 112 28 L114 44 L114 56 Q114 60 110 60 L12 60 Q8 60 8 56 Z" fill="#1FA7A0" />
      {[0, 1, 2, 3, 4].map((i) => <Rect key={i} x={14 + i * 17} y={24} width={13} height={14} rx={2} fill={GLASS} />)}
      <Path d="M100 24 L106 24 Q109 24 110 28 L112 40 L100 40 Z" fill={GLASS} />
      <Rect x={8} y={44} width={106} height={5} fill={Y} />
      <Rect x={88} y={40} width={8} height={18} rx={1} fill="#178A84" />
      <Wheel x={28} y={60} r={9} />
      <Wheel x={94} y={60} r={9} />
    </G>
  );
}

function Later() {
  return (
    <G>
      <Shadow w={34} />
      <Rect x={24} y={16} width={56} height={52} rx={8} fill="#FFFFFF" stroke="#7B5CE6" strokeWidth={2} />
      <Path d="M24 26 Q24 16 34 16 L70 16 Q80 16 80 26 L80 30 L24 30 Z" fill="#7B5CE6" />
      <Rect x={36} y={10} width={4} height={12} rx={2} fill={K} />
      <Rect x={64} y={10} width={4} height={12} rx={2} fill={K} />
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => (
        <Rect key={`${r}${c}`} x={31 + c * 11} y={36 + r * 9} width={7} height={5} rx={1} fill={r === 1 && c === 2 ? '#7B5CE6' : '#E5DEFC'} />
      )))}
      <Circle cx={86} cy={56} r={16} fill={Y} />
      <Circle cx={86} cy={56} r={12} fill="#FFFFFF" />
      <Path d="M86 48 L86 56 L92 59" stroke={K} strokeWidth={2.5} fill="none" strokeLinecap="round" />
    </G>
  );
}

const ART: Record<ArtKind, () => React.JSX.Element> = { car: Car, boda: Boda, parcel: Parcel, food: Food, airport: Airport, tow: Tow, shuttle: Shuttle, later: Later };

export function ServiceArt({ kind, width = 96 }: { kind: ArtKind; width?: number }) {
  const Art = ART[kind];
  return (
    <Svg width={width} height={(width * 80) / 120} viewBox="0 0 120 80" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Art />
    </Svg>
  );
}
