import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId } from 'react';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

// Without the helper functions the type generator lists as columns.
export type RideCall = Omit<Tables<'ride_calls'>, 'call_caller_label' | 'call_url' | 'mark_call_missed'>;

/** One call, kept live (answered / declined / ended by the other phone). */
export function useRideCall(callId: string | undefined) {
  const queryClient = useQueryClient();
  const instance = useId();
  const query = useQuery({
    queryKey: ['call', callId],
    enabled: !!callId,
    refetchInterval: 5_000, // safety net if realtime drops
    queryFn: async () => {
      const { data, error } = await supabase.from('ride_calls').select('*').eq('id', callId!).single();
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (!callId) return;
    const ch = supabase
      .channel(`call-row-${callId}-${instance}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ride_calls', filter: `id=eq.${callId}` }, (p) =>
        queryClient.setQueryData(['call', callId], p.new as RideCall),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [callId, instance, queryClient]);
  return query;
}

/** Calls on a ride (shown in the chat as "Missed call", "Call · 2:15"). */
export function useRideCalls(rideId: string | undefined) {
  const queryClient = useQueryClient();
  const instance = useId();
  const query = useQuery({
    queryKey: ['ride-calls', rideId],
    enabled: !!rideId,
    queryFn: async () => {
      const { data, error } = await supabase.from('ride_calls').select('*').eq('ride_id', rideId!).order('created_at');
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (!rideId) return;
    const ch = supabase
      .channel(`ride-calls-${rideId}-${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_calls', filter: `ride_id=eq.${rideId}` }, () =>
        queryClient.invalidateQueries({ queryKey: ['ride-calls', rideId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [rideId, instance, queryClient]);
  return query;
}

export function callDuration(c: Pick<RideCall, 'answered_at' | 'ended_at'>, now = Date.now()): number {
  if (!c.answered_at) return 0;
  const end = c.ended_at ? new Date(c.ended_at).getTime() : now;
  return Math.max(0, Math.round((end - new Date(c.answered_at).getTime()) / 1000));
}

export function formatCallTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${m}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "Missed call", "Call · 2:15", "Declined call", "Call failed". */
export function callLogText(c: RideCall): string {
  switch (c.status) {
    case 'answered': return 'Call in progress';
    case 'ringing': return 'Calling…';
    case 'ended': return `Call · ${formatCallTime(callDuration(c))}`;
    case 'declined': return 'Declined call';
    case 'failed': return 'Call could not connect';
    default: return 'Missed call';
  }
}
