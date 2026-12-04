/**
 * Messages from Lift Me (sent by the admin to many people) shown at the top of the home screen for 7 days,
 * until the person closes them. They also arrive as notifications. See admin/messages.tsx.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';
import { isIos, isStandalone } from '@/features/pwa/pwa';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

export function Announcements() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const key = ['announcements', session?.user.id];
  const list = useQuery({
    queryKey: key,
    enabled: !!session,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_announcements');
      if (error) throw error;
      return data;
    },
  });
  const dismiss = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('dismiss_announcement', { p_id: id });
      if (error) throw error;
    },
    onMutate: (id) => qc.setQueryData(key, (old: typeof list.data) => old?.filter((a) => a.id !== id)),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  if (!list.data?.length) return <NewLookNotice />;
  return (
    <View style={{ gap: space.sm }}>
      <NewLookNotice />
      {list.data.map((a) => (
        <View key={a.id} style={styles.card} accessibilityRole="summary">
          <Ionicons name="megaphone-outline" size={20} color={colors.black} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text style={type.h3}>{a.title}</Text>
            <Text style={type.body}>{a.body}</Text>
          </View>
          <Pressable onPress={() => dismiss.mutate(a.id)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close message">
            <Ionicons name="close" size={22} color={colors.black} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

/**
 * December 2026 new logo: an installed app keeps its old home-screen icon until the phone refreshes it
 * (Android: by itself within about a day of opening the app; iPhone: never — it must be added again).
 * Shown once, only in the installed app, until closed or until February 2027.
 */
const NEW_LOOK_KEY = 'liftme-new-look-2026-12';
const NEW_LOOK_UNTIL = Date.UTC(2027, 1, 1);

function NewLookNotice() {
  const [show, setShow] = useState(() => {
    try {
      return isStandalone() && Date.now() < NEW_LOOK_UNTIL && localStorage.getItem(NEW_LOOK_KEY) !== 'closed';
    } catch {
      return false;
    }
  });
  if (!show) return null;
  const close = () => {
    try {
      localStorage.setItem(NEW_LOOK_KEY, 'closed');
    } catch {
      // nothing to remember it in: it just shows again next time
    }
    setShow(false);
  };
  const steps = isIos()
    ? 'iPhone keeps the old icon until you add Lift Me again: press and hold the Lift Me icon, remove it, then open rideliftme.com in Safari and tap Share → Add to Home Screen. You will need to log in again.'
    : 'Your home-screen icon updates by itself within about a day. If your phone asks to update Lift Me, tap Update. Want it now? Remove the app and install it again from rideliftme.com in Chrome.';
  return (
    <View style={styles.card} accessibilityRole="summary">
      <Ionicons name="sparkles-outline" size={20} color={colors.black} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={type.h3}>Lift Me has a new logo</Text>
        <Text style={type.body}>{steps}</Text>
      </View>
      <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close message">
        <Ionicons name="close" size={22} color={colors.black} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.brandBg,
    borderWidth: 1,
    borderColor: colors.brand,
    borderRadius: radius.lg,
    padding: space.md,
  },
});
