/**
 * Driver money ("wallet"): what a driver owes Lift Me or is owed, as a list of entries.
 * Amounts are in the smallest unit of the driver's currency (KES whole shillings, USD cents).
 * Positive balance = Lift Me owes the driver; negative = the driver owes Lift Me.
 * All money rules live in the database (supabase/migrations/20261122000001_driver_wallet.sql).
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

export type LedgerEntry = Omit<Tables<'driver_ledger'>, 'driver_id' | 'created_by'>;
export type LedgerKind = 'cash_commission' | 'trip_earnings' | 'payout' | 'driver_payment' | 'adjustment' | 'tip';

export type Wallet = {
  balance: number;
  currency: string;
  currency_decimals: number;
  /** Most the driver may owe before they can't go online (null = no limit). */
  debt_limit: number | null;
  over_limit: boolean;
  payment_instructions: string;
  /** No commission for new drivers: running, until when, how many free trips are left (null = no limit of that kind). */
  launch_offer?: { active: boolean; ends_at?: string | null; trips_left?: number | null };
  /** The driver's country takes M-Pesa: show "Pay now with M-Pesa". */
  can_pay_mpesa?: boolean;
  /**
   * Lift Me's Paybill: business number + the account number to type. manual = one fixed (bank) account for everyone,
   * so after paying the driver types their M-Pesa code and an admin confirms; otherwise the account is their phone (07…)
   * and payments are matched automatically. Null when not set up.
   */
  paybill?: { number: string; account: string; manual?: boolean } | null;
  /** The driver's recent "I've paid" claims (last 30 days). */
  paybill_claims?: PaybillClaim[];
  entries: LedgerEntry[];
};

export type PaybillClaim = {
  trans_id: string;
  amount: number;
  status: 'claimed' | 'matched' | 'rejected' | 'unmatched';
  review_note: string | null;
  created_at: string;
};

export const LEDGER_LABEL: Record<LedgerKind, string> = {
  cash_commission: 'Commission (cash trip)',
  trip_earnings: 'Your share (M-Pesa trip)',
  payout: 'Payout to you',
  driver_payment: 'Your payment',
  adjustment: 'Adjustment',
  tip: 'Tip from a passenger',
};

/** The same entries, worded for the admin. */
export const ADMIN_LEDGER_LABEL: Record<LedgerKind, string> = {
  cash_commission: 'Commission owed (cash trip)',
  trip_earnings: 'Driver share (M-Pesa trip)',
  payout: 'Payout to driver',
  driver_payment: 'Driver paid Lift Me',
  adjustment: 'Correction',
  tip: 'Tip from passenger (owed to driver)',
};

export function ledgerLabel(kind: string, admin = false): string {
  return (admin ? ADMIN_LEDGER_LABEL : LEDGER_LABEL)[kind as LedgerKind] ?? kind;
}

export function useWallet(enabled = true) {
  return useQuery({
    queryKey: ['wallet'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_wallet');
      if (error) throw error;
      return data as unknown as Wallet;
    },
  });
}
