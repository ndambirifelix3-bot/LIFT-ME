// paybill-admin — admin only.
//   { action: "register", shortcode? }  tell Safaricom where to send Paybill payments (do once per Paybill).
//   { action: "simulate", shortcode?, amount, account }  SANDBOX ONLY: a pretend customer payment, to test.
// Uses the M-Pesa app keys already saved (MPESA_CONSUMER_KEY / _SECRET). Paybill number: MPESA_C2B_SHORTCODE
// (falls back to MPESA_SHORTCODE), or `shortcode` in the request.
import { accessToken, assertSandbox } from '../_shared/mpesa.ts';
import { adminClient, errorResponse, getUser, json, requireEnv, serve } from '../_shared/common.ts';

serve(async (req) => {
  const user = await getUser(req);
  if (!user) return errorResponse('not_signed_in', 401);
  const { data: profile } = await adminClient().from('profiles').select('role').eq('id', user.id).single();
  if (profile?.role !== 'admin') return errorResponse('admin_only', 403);

  const body = await req.json().catch(() => ({}));
  const base = assertSandbox();
  const shortcode = String(body.shortcode ?? Deno.env.get('MPESA_C2B_SHORTCODE') ?? requireEnv('MPESA_SHORTCODE'));
  const token = await accessToken();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  if (body.action === 'register') {
    const hook = `${requireEnv('SUPABASE_URL')}/functions/v1/paybill-confirm?secret=${encodeURIComponent(requireEnv('MPESA_CALLBACK_SECRET'))}`;
    const res = await fetch(`${base}/mpesa/c2b/v1/registerurl`, {
      method: 'POST', headers,
      body: JSON.stringify({ ShortCode: shortcode, ResponseType: 'Completed', ConfirmationURL: `${hook}&step=confirm`, ValidationURL: `${hook}&step=validate` }),
    });
    const data = await res.json().catch(() => ({}));
    return json({ ok: res.ok, shortcode, safaricom: data }, res.ok ? 200 : 400);
  }

  if (body.action === 'simulate') {
    const amount = Math.round(Number(body.amount));
    if (!Number.isFinite(amount) || amount < 1) return errorResponse('amount_required');
    const res = await fetch(`${base}/mpesa/c2b/v1/simulate`, {
      method: 'POST', headers,
      body: JSON.stringify({ ShortCode: shortcode, CommandID: 'CustomerPayBillOnline', Amount: amount, Msisdn: '254708374149', BillRefNumber: String(body.account ?? '') }),
    });
    const data = await res.json().catch(() => ({}));
    return json({ ok: res.ok, shortcode, safaricom: data }, res.ok ? 200 : 400);
  }
  return errorResponse('unknown_action');
});
