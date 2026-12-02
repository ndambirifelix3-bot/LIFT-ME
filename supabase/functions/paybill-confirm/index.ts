// paybill-confirm — Safaricom calls this for every payment into Lift Me's Paybill (M-Pesa "C2B").
// Drivers pay what they owe with account number = their phone number; record_paybill_payment finds the driver,
// lowers their balance and tells them. Unknown account numbers are kept for an admin to assign.
//
// URLs registered with Safaricom (by paybill-admin "register"):
//   …/paybill-confirm?secret=<MPESA_CALLBACK_SECRET>&step=validate   (we accept every payment)
//   …/paybill-confirm?secret=<MPESA_CALLBACK_SECRET>&step=confirm    (the payment went through)
// Safaricom does not allow the words "mpesa"/"safaricom" in these URLs, hence the name.
import { adminClient, json, requireEnv } from '../_shared/common.ts';

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method !== 'POST') return json({ ResultCode: 0, ResultDesc: 'OK' });
  if (url.searchParams.get('secret') !== requireEnv('MPESA_CALLBACK_SECRET')) return json({ error: 'forbidden' }, 403);
  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => ({}));

  if (url.searchParams.get('step') === 'validate') return json({ ResultCode: '0', ResultDesc: 'Accepted' });

  const { error } = await adminClient().rpc('record_paybill_payment', {
    p_trans_id: String(body.TransID ?? ''),
    p_amount: Number(body.TransAmount),
    p_account: String(body.BillRefNumber ?? ''),
    p_msisdn: body.MSISDN != null ? String(body.MSISDN) : null,
    p_name: [body.FirstName, body.MiddleName, body.LastName].filter(Boolean).join(' ') || null,
    p_shortcode: body.BusinessShortCode != null ? String(body.BusinessShortCode) : null,
    p_raw: body,
  });
  if (error) {
    console.error('paybill confirm failed', error.message);
    return json({ ResultCode: 1, ResultDesc: 'Not recorded' }, 500);
  }
  return json({ ResultCode: 0, ResultDesc: 'Accepted' });
});
