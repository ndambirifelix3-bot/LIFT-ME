import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId } from 'react';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

export type ChatMessage = Tables<'ride_messages'>;

/** Ride statuses in which the two people can still write to each other. */
export const CHAT_OPEN = ['accepted', 'arrived', 'in_progress'];

/** Messages of a ride, kept live with Supabase Realtime (RLS: only the two people on the ride). */
export function useChat(rideId: string | undefined) {
  const queryClient = useQueryClient();
  // Each hook needs its own channel name: the button and the chat screen can be open at the same time.
  const instance = useId();
  const query = useQuery({
    queryKey: ['chat', rideId],
    enabled: !!rideId,
    refetchInterval: 30_000, // safety net when realtime drops on a weak connection
    queryFn: async () => {
      const { data, error } = await supabase.from('ride_messages').select('*').eq('ride_id', rideId!).order('id').limit(300);
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!rideId) return;
    const channel = supabase
      .channel(`chat-${rideId}-${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_messages', filter: `ride_id=eq.${rideId}` }, () =>
        queryClient.invalidateQueries({ queryKey: ['chat', rideId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [rideId, instance, queryClient]);

  const send = useMutation({
    mutationFn: async (body: string) => {
      const { data, error } = await supabase.rpc('send_ride_message', { p_ride_id: rideId!, p_body: body });
      if (error) throw error;
      return data as unknown as ChatMessage;
    },
    onSuccess: (m) => {
      queryClient.setQueryData<ChatMessage[]>(['chat', rideId], (old) => (old && !old.some((x) => x.id === m.id) ? [...old, m] : old));
    },
  });

  return { ...query, send };
}

/** How many messages from the other person haven't been read yet. */
export function unreadCount(messages: ChatMessage[] | undefined, myId: string | undefined): number {
  return (messages ?? []).filter((m) => m.sender_id !== myId && !m.read_at).length;
}

export function useMarkRead(rideId: string | undefined, messages: ChatMessage[] | undefined, myId: string | undefined) {
  const unread = unreadCount(messages, myId);
  useEffect(() => {
    if (!rideId || !unread) return;
    supabase.rpc('mark_ride_messages_read', { p_ride_id: rideId }).then(() => undefined);
  }, [rideId, unread]);
}
