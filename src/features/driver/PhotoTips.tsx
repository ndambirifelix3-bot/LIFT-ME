import Ionicons from '@expo/vector-icons/Ionicons';
import { Text, View } from 'react-native';
import { colors, radius, space, type } from '@/theme';

/** How to take a document photo that is accepted first time. */
export function PhotoTips() {
  const tips = [
    'Clear and sharp — not blurry. Hold the phone still and tap the screen to focus.',
    'Good light, no flash glare or shadows over the text.',
    'The whole document: all four corners in the photo, nothing cut off or covered by fingers.',
    'Place it flat on a dark table, photo taken from straight above.',
    'The original document — not a photocopy, a screenshot or a photo of a screen.',
    'Not edited, and not expired.',
  ];
  return (
    <View style={{ backgroundColor: colors.brandBg, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md }}>
      <Text style={[type.h3, { marginBottom: space.sm }]}>Take clear photos</Text>
      {tips.map((tip) => (
        <View key={tip} style={{ flexDirection: 'row', gap: space.sm, marginBottom: 4 }}>
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={[type.small, { flex: 1, color: colors.text }]}>{tip}</Text>
        </View>
      ))}
      <Text style={[type.small, { marginTop: space.sm }]}>Unclear photos are sent back, which delays your approval.</Text>
    </View>
  );
}
