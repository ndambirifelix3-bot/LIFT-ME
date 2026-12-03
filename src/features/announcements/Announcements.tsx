/**
 * Messages from Lift Me (sent by the admin to many people) shown at the top of the home screen for 7 days,
 * until the person closes them. They also arrive as notifications. See admin/messages.tsx.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';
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

  if (!list.data?.length) return null;
  return (
    <View style={{ gap: space.sm }}>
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
