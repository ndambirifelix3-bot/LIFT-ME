import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Loading } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { useRideDetails } from '@/features/rides/hooks';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, fonts, space } from '@/theme';
import { CallSession, callsSupported, type MediaState } from './callSession';
import { playTone } from './tones';
import { callDuration, formatCallTime, type RideCall, useRideCall } from './useRideCall';

const RING_SECONDS = 45;
// The colours phones use for answer / hang up.
const CALL_GREEN = '#34C759';
const CALL_RED = '#FF3B30';

/** A voice call over the internet with the other person on the ride. */
export function CallScreen({ role }: { role: 'passenger' | 'driver' }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const call = useRideCall(id);
  const c = call.data;
  const details = useRideDetails(c?.ride_id);
  const other = role === 'passenger' ? details.data?.driver : details.data?.passenger;
  const amCaller = !!c && c.caller_id === me;
  const [media, setMedia] = useState<MediaState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const sessionRef = useRef<CallSession | null>(null);
  const live = c?.status === 'ringing' || c?.status === 'answered';
  const liveRef = useRef(false);
  const refetch = call.refetch;

  useEffect(() => {
    liveRef.current = live;
  }, [live]);

  const getSession = useCallback(
    (call: RideCall, caller: boolean) => {
      if (!sessionRef.current) {
        sessionRef.current = new CallSession(call.id, caller ? 'caller' : 'callee', setMedia, () => {
          refetch();
        });
      }
      return sessionRef.current;
    },
    [refetch],
  );

  const endCall = useCallback(
    async (failed = false) => {
      if (!id) return;
      sessionRef.current?.close();
      const { data } = await supabase.rpc('end_ride_call', { p_call_id: id, p_failed: failed });
      if (data) refetch();
    },
    [id, refetch],
  );

  // Caller: get the microphone and join the call channel while it rings.
  useEffect(() => {
    if (!c || !amCaller || c.status !== 'ringing' || sessionRef.current || !callsSupported()) return;
    getSession(c, true)
      .prepareCaller()
      .catch((e) => {
        setError(micMessage(e));
        endCall(true);
      });
  }, [c, amCaller, getSession, endCall]);

  // The call ended (by either phone, or nobody answered): stop the audio.
  useEffect(() => {
    if (c && !live) sessionRef.current?.close(false);
  }, [c, live]);

  // Ringing sounds.
  useEffect(() => {
    if (c?.status !== 'ringing') return;
    return playTone(amCaller ? 'ringback' : 'ringtone');
  }, [c?.status, amCaller]);

  // Clock (call timer, and giving up after 45 s of ringing).
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => {
    if (c?.status === 'ringing' && amCaller && now - new Date(c.created_at).getTime() > RING_SECONDS * 1000) endCall();
  }, [c, amCaller, now, endCall]);

  // The connection could not be made.
  useEffect(() => {
    if (media === 'failed' && liveRef.current) endCall(true);
  }, [media, endCall]);

  // Leaving the screen hangs up.
  useEffect(
    () => () => {
      if (liveRef.current && id) {
        sessionRef.current?.close();
        supabase.rpc('end_ride_call', { p_call_id: id }).then(() => undefined);
      }
    },
    [id],
  );

  const answer = async () => {
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc('answer_ride_call', { p_call_id: c.id });
      if (err) throw err;
      call.refetch();
      await getSession(data as unknown as RideCall, false).answer();
    } catch (e) {
      setError(e instanceof DOMException ? micMessage(e) : friendlyError(e));
      if (e instanceof DOMException) endCall(true);
    } finally {
      setBusy(false);
    }
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace(`/${role}`));

  if (call.isLoading) return <Loading />;
  if (!c) {
    return (
      <Shell>
        <Text style={styles.title}>Call not found</Text>
        <RoundButton icon="arrow-back" label="Back" color={colors.white} onPress={leave} />
      </Shell>
    );
  }

  const name = other?.full_name?.split(' ')[0] || (role === 'passenger' ? 'Your driver' : 'Your passenger');
  const who = role === 'passenger' ? 'Your driver' : 'Your passenger';
  const status =
    !callsSupported() ? 'Calls don’t work in this browser. Use Message or a phone call.'
    : c.status === 'ringing' ? (amCaller ? (media === 'mic' ? 'Allow the microphone…' : 'Ringing…') : 'Incoming call')
    : c.status === 'answered'
      ? media === 'connected' ? formatCallTime(callDuration(c, now))
      : media === 'reconnecting' ? 'Weak connection, reconnecting…'
      : 'Connecting…'
    : c.status === 'ended' ? `Call ended · ${formatCallTime(callDuration(c))}`
    : c.status === 'declined' ? (amCaller ? `${name} can’t talk right now` : 'Call declined')
    : c.status === 'failed' ? 'The call couldn’t connect. Check your internet, or use Message.'
    : amCaller ? 'No answer' : 'Missed call';

  return (
    <Shell>
      <View style={styles.top}>
        <View style={styles.avatar}><Ionicons name="person" size={56} color={colors.secondary} /></View>
        <Text style={styles.title}>{name}</Text>
        <Text style={styles.sub}>{who} · Lift Me call</Text>
        <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      {c.status === 'ringing' && !amCaller && callsSupported() ? (
        <View style={styles.row}>
          <RoundButton icon="call" rotate label="Decline" color={CALL_RED} onPress={() => endCall()} />
          <RoundButton icon="call" label="Answer" color={CALL_GREEN} onPress={answer} disabled={busy} pulse />
        </View>
      ) : live ? (
        <View style={styles.row}>
          {c.status === 'answered' ? (
            <RoundButton
              icon={muted ? 'mic-off' : 'mic'}
              label={muted ? 'Unmute' : 'Mute'}
              color={muted ? colors.white : '#3A3A3A'}
              iconColor={muted ? colors.black : colors.white}
              onPress={() => {
                sessionRef.current?.setMuted(!muted);
                setMuted(!muted);
              }}
            />
          ) : null}
          <RoundButton icon="call" rotate label={amCaller && c.status === 'ringing' ? 'Cancel' : 'Hang up'} color={CALL_RED} onPress={() => endCall()} />
        </View>
      ) : (
        <View style={styles.row}>
          <RoundButton icon="chatbubble-ellipses" label="Message" color="#3A3A3A" onPress={() => router.replace(`/${role}/chat/${c.ride_id}`)} />
          <RoundButton icon="arrow-back" label="Back" color={colors.white} iconColor={colors.black} onPress={leave} />
        </View>
      )}
    </Shell>
  );
}

function micMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Lift Me needs your microphone for calls. Allow it in your browser settings, then try again.';
  if (name === 'NotFoundError') return 'No microphone was found on this device.';
  return friendlyError(e);
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.inner}>{children}</View>
    </SafeAreaView>
  );
}

function RoundButton({ icon, label, color, iconColor = colors.white, onPress, disabled, rotate, pulse }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; iconColor?: string;
  onPress: () => void; disabled?: boolean; rotate?: boolean; pulse?: boolean;
}) {
  // Answer button "breathes" while the phone rings.
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!pulse) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.12, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, scale]);
  return (
    <View style={{ alignItems: 'center', gap: space.sm }}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable
          onPress={onPress}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={label}
          style={({ pressed }) => [styles.round, { backgroundColor: color, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}
        >
          <Ionicons name={icon} size={34} color={iconColor} style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
        </Pressable>
      </Animated.View>
      <Text style={styles.btnLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.black },
  inner: { flex: 1, justifyContent: 'space-between', padding: space.xl, width: '100%', maxWidth: 480, alignSelf: 'center' },
  top: { alignItems: 'center', marginTop: space.xxl, gap: space.sm },
  avatar: { width: 112, height: 112, borderRadius: 56, backgroundColor: '#2A2A2A', alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  title: { fontFamily: fonts.bold, fontSize: 30, color: colors.white, textAlign: 'center' },
  sub: { fontFamily: fonts.regular, fontSize: 15, color: '#B5B5B5' },
  status: { fontFamily: fonts.semibold, fontSize: 18, color: colors.brandOnDark, marginTop: space.md, textAlign: 'center' },
  error: { fontFamily: fonts.regular, fontSize: 15, color: '#FF8A80', textAlign: 'center', marginTop: space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-evenly', marginBottom: space.xl },
  round: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  btnLabel: { fontFamily: fonts.semibold, fontSize: 14, color: colors.white },
});
