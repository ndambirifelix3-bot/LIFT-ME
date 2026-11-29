import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';
import { Button } from '@/components';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { callsSupported } from './callSession';

/** Starts an in-app (internet) call with the other person on the ride. Hidden where calls can't work. */
export function CallButton({ rideId, role, style }: { rideId: string; role: 'passenger' | 'driver'; style?: object }) {
  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('start_ride_call', { p_ride_id: rideId });
      if (error) throw error;
      return data as unknown as { id: string };
    },
    onSuccess: (c) => router.push(`/${role}/call/${c.id}`),
    onError: (e) => (Platform.OS === 'web' ? window.alert(friendlyError(e)) : Alert.alert('Call', friendlyError(e))),
  });
  if (!callsSupported()) return null;
  return <Button small variant="dark" title="Call" onPress={() => start.mutate()} loading={start.isPending} style={style} />;
}
