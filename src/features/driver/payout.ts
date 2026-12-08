import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/** The driver's bank details (only the driver and admins can read them). */
export function usePayoutDetails(driverId: string | undefined) {
  return useQuery({
    queryKey: ['payout-details', driverId],
    enabled: !!driverId,
    queryFn: async () => {
      const { data, error } = await supabase.from('driver_payout_details').select('*').eq('driver_id', driverId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/** "•••• 6789" so a full account number is not shown on screen by default. */
export function maskAccount(n: string | null | undefined): string {
  if (!n) return '—';
  return `•••• ${n.slice(-4)}`;
}

/** Common banks per country, for one-tap choice (the driver can still type any other bank). */
export const COMMON_BANKS: Record<'ke' | 'us', string[]> = {
  ke: ['KCB', 'Equity Bank', 'Co-operative Bank', 'NCBA', 'Absa', 'Stanbic', 'Standard Chartered', 'I&M Bank', 'DTB', 'Family Bank', 'Kingdom Bank', 'Sidian Bank'],
  us: ['Chase', 'Bank of America', 'Wells Fargo', 'Capital One', 'Chime', 'Navy Federal', 'TD Bank', 'Fifth Third', 'Huntington', 'Old National', 'First Merchants', 'SoFi', 'BMO', 'Regions', 'Truist', 'PNC', 'Citi', 'USAA', 'Citizens', 'U.S. Bank', 'Ally'],
};
