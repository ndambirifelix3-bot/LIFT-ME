import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ErrorMessage, Header, Loading } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { useRideDetails } from '@/features/rides/hooks';
import { colors, fonts, radius, space, type } from '@/theme';
import { CallButton } from '@/features/calls/CallButton';
import { callLogText, useRideCalls } from '@/features/calls/useRideCall';
import { isLostItemOpen, useLostItem } from '@/features/rides/LostItem';
import { CHAT_OPEN, type ChatMessage, useChat, useMarkRead } from './useChat';

const QUICK: Record<'passenger' | 'driver', string[]> = {
  passenger: ['I’m at the pickup', 'Coming out now', 'Please wait 2 minutes', 'Where are you?'],
  driver: ['I’m here', 'On my way', 'Stuck in traffic, 5 minutes', 'Where exactly are you?'],
};

/** Chat with the other person on the ride. Opens from the trip screen or a notification. */
export function ChatScreen({ role }: { role: 'passenger' | 'driver' }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const details = useRideDetails(id);
  const chat = useChat(id);
  const calls = useRideCalls(id);
  const lost = useLostItem(id, details.data?.ride.status === 'completed');
  useMarkRead(id, chat.data, me);
  const [text, setText] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  if (details.isLoading || chat.isLoading) return <Loading />;
  const ride = details.data?.ride;
  const other = role === 'passenger' ? details.data?.driver : details.data?.passenger;
  // After the trip, chat opens again only while a lost item is being sorted out (no calls then).
  const lostOpen = ride?.status === 'completed' && isLostItemOpen(lost.data);
  const open = !!ride && (CHAT_OPEN.includes(ride.status) || lostOpen);
  const messages = chat.data ?? [];
  const lastMine = [...messages].reverse().find((m) => m.sender_id === me);
  // Messages and calls, in time order.
  const items = [
    ...messages.map((m) => ({ at: m.created_at, m, c: null })),
    ...(calls.data ?? []).map((c) => ({ at: c.created_at, m: null as ChatMessage | null, c })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const send = (body: string) => {
    const b = body.trim();
    if (!b || chat.send.isPending) return;
    chat.send.mutate(b, { onSuccess: () => setText('') });
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.head}>
          <Header
            title={other?.full_name?.split(' ')[0] || (role === 'passenger' ? 'Your driver' : 'Your passenger')}
            subtitle={role === 'passenger' ? 'Your driver' : 'Your passenger'}
            back
            right={open && !lostOpen ? <CallButton rideId={id!} role={role} /> : undefined}
          />
        </View>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled"
        >
          <ErrorMessage error={details.error ?? chat.error} />
          {!messages.length ? (
            <Text style={[type.small, styles.empty]}>
              {open ? 'Send a message to help you find each other. Never share payment details in chat.' : 'No messages on this ride.'}
            </Text>
          ) : null}
          {items.map(({ m, c }) => {
            if (c) {
              const missedByMe = c.callee_id === me && c.status === 'missed';
              return (
                <View key={`c-${c.id}`} style={styles.callLog}>
                  <Ionicons name={missedByMe ? 'call-outline' : 'call'} size={14} color={missedByMe ? colors.error : colors.secondary} />
                  <Text style={[type.small, missedByMe && { color: colors.error }]}>
                    {callLogText(c)} · {new Date(c.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
              );
            }
            if (!m) return null;
            const mine = m.sender_id === me;
            return (
              <View key={m.id} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                <Text style={[styles.body, mine && { color: colors.white }]}>{m.body}</Text>
                <Text style={[styles.time, mine && { color: colors.ivory }]}>
                  {new Date(m.created_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  {mine && m.id === lastMine?.id && m.read_at ? ' · Seen' : ''}
                </Text>
              </View>
            );
          })}
        </ScrollView>
        {open ? (
          <View style={styles.footer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} keyboardShouldPersistTaps="handled">
              {QUICK[role].map((q) => (
                <Pressable key={q} onPress={() => send(q)} style={styles.quick} accessibilityRole="button">
                  <Text style={styles.quickText}>{q}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <ErrorMessage error={chat.send.error} />
            <View style={styles.inputRow}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message"
                placeholderTextColor={colors.secondary}
                style={styles.input}
                maxLength={500}
                multiline
                numberOfLines={1}
                accessibilityLabel="Message"
                onKeyPress={(e) => {
                  // Web: Enter sends, Shift+Enter makes a new line.
                  const ev = e.nativeEvent as { key: string; shiftKey?: boolean };
                  if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                    (e as unknown as { preventDefault: () => void }).preventDefault();
                    send(text);
                  }
                }}
              />
              <Pressable
                onPress={() => send(text)}
                disabled={!text.trim() || chat.send.isPending}
                style={[styles.sendBtn, (!text.trim() || chat.send.isPending) && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel="Send"
              >
                <Ionicons name="send" size={20} color={colors.onBrand} />
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.footer}>
            <Text style={[type.small, { textAlign: 'center' }]}>This chat is closed because the ride has ended.</Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.ivory },
  head: { paddingHorizontal: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  list: { padding: space.lg, gap: space.sm, width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1, justifyContent: 'flex-end' },
  callLog: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', paddingVertical: space.xs },
  empty: { textAlign: 'center', marginVertical: space.xl },
  bubble: { maxWidth: '80%', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.black, borderBottomRightRadius: 4 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  body: { fontFamily: fonts.regular, fontSize: 16, color: colors.text },
  time: { fontFamily: fonts.regular, fontSize: 11, color: colors.secondary, marginTop: 2, alignSelf: 'flex-end' },
  footer: {
    padding: space.md, gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white,
    width: '100%', maxWidth: 640, alignSelf: 'center',
  },
  quick: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: colors.brandBg },
  quickText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
    paddingHorizontal: space.md, paddingVertical: 10, fontFamily: fonts.regular, fontSize: 16, color: colors.text, backgroundColor: colors.white,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
});
