import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { callsSupported } from './callSession';

/** While the app is open: when someone calls, open the incoming-call screen (with Answer / Decline). */
export function IncomingCallWatcher({ role }: { role: 'passenger' | 'driver' }) {
  const { session } = useAuth();
  const uid = session?.user.id;
  const pathname = usePathname();
  const path = useRef(pathname);
  useEffect(() => {
    path.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!uid || !callsSupported()) return;
    const open = (id: string) => {
      const target = `/${role}/call/${id}`;
      if (path.current !== target) router.push(target);
    };
    // A call that started just before the app was opened.
    supabase
      .from('ride_calls')
      .select('id')
      .eq('callee_id', uid)
      .eq('status', 'ringing')
      .gt('created_at', new Date(Date.now() - 40_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => data?.[0] && open(data[0].id));
    const ch = supabase
      .channel(`incoming-calls-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ride_calls', filter: `callee_id=eq.${uid}` }, (p) => {
        const row = p.new as { id: string; status: string };
        if (row.status === 'ringing') open(row.id);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [uid, role]);
  return null;
}
