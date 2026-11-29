import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors, fonts } from '@/theme';
import { unreadCount, useChat } from './useChat';

/** "Message" button with a red count of unread messages; opens the ride chat. */
export function MessageButton({ rideId, role }: { rideId: string; role: 'passenger' | 'driver' }) {
  const { session } = useAuth();
  const chat = useChat(rideId);
  const unread = unreadCount(chat.data, session?.user.id);
  return (
    <View>
      <Button small variant="outline" title="Message" onPress={() => router.push(`/${role}/chat/${rideId}`)} />
      {unread ? (
        <View style={styles.badge} accessibilityLabel={`${unread} unread`}>
          <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4,
    backgroundColor: colors.error, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.bold, fontSize: 11, color: colors.white },
});
