import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/lib/supabase';

export type Referral = {
  code: string;
  friends_rode: number;
  rewards: { code: string; market_code: string; percent_off: number; max_discount: number | null; ends_at: string | null }[];
  markets: { code: string; name: string; currency: string; currency_decimals: number; friend_percent: number; friend_max: number | null; reward_percent: number; reward_max: number | null }[];
};

/** The passenger's invite code (created on first use), friends who rode with it, unused thank-you rewards. */
export function useReferral(enabled = true) {
  const { session, profile } = useAuth();
  return useQuery({
    queryKey: ['referral', session?.user.id],
    enabled: enabled && profile?.role === 'passenger',
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_referral');
      if (error) throw error;
      return data as unknown as Referral;
    },
  });
}
