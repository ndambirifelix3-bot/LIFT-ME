// tip-pay — pays a tip the rider started with create_tip (all of it goes to the driver).
//   { tip_id, phone? } →
//     card:  charges the saved card at once and answers { ok, status: 'paid' } (or an error)
//     mpesa: sends the M-Pesa PIN prompt; mpesa-callback / mpesa-reconcile mark it paid later.
// Marking a tip 'paid' credits the driver's balance (database trigger ride_tip_paid).
import { adminClient, errorResponse, getUser, json, requireEnv, serve } from '../_shared/common.ts';
import { accessToken, assertSandbox, darajaTimestamp, stkPassword, toMsisdn } from '../_shared/mpesa.ts';
import { brandName, stripe, StripeRequestError } from '../_shared/stripe.ts';

serve(async (req) => {
  const user = await getUser(req);
  if (!user) return errorResponse('not_signed_in', 401);
  const body = await req.json().catch(() => ({}));
  const tipId = String(body.tip_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(tipId)) return errorResponse('bad_request');

  const db = adminClient();
  const { data: tip } = await db.from('ride_tips').select('*').eq('id', tipId).maybeSingle();
  if (!tip || tip.passenger_id !== user.id) return errorResponse('not_your_ride', 403);
  if (tip.status !== 'pending' || tip.checkout_request_id || tip.stripe_payment_intent_id) {
    return errorResponse('tip_already_started', 409, 'This tip was already sent. Start a new one if it failed.');
  }
  const now = () => new Date().toISOString();
  const fail = async (code: string, desc: string, status = 402) => {
    await db.from('ride_tips').update({ status: 'failed', result_code: code, result_desc: desc, updated_at: now() })
      .eq('id', tip.id).eq('status', 'pending');
    return errorResponse(code, status, desc);
  };

  if (tip.method === 'card') {
    const { data: card } = await db.from('stripe_customers').select('*').eq('user_id', user.id).maybeSingle();
    if (!card?.payment_method_id) return fail('no_card', 'No saved card. Please add a card first.', 409);
    const currency = String(tip.currency).toLowerCase();
    if (currency !== 'usd' && currency !== 'kes') return fail('currency', `Card tips are not available in ${tip.currency}.`, 409);
    const amount = currency === 'kes' ? tip.amount * 100 : tip.amount;
    try {
      const intent = await stripe('POST', '/payment_intents', {
        amount, currency, customer: card.customer_id, payment_method: card.payment_method_id,
        payment_method_types: ['card'], off_session: true, confirm: true,
        description: 'Lift Me tip for your driver',
        metadata: { ride_id: tip.ride_id, tip_id: tip.id },
      }, `tip-${tip.id}`);
      if (intent.status !== 'succeeded') return fail(intent.status, 'The payment was not completed. Please try again.');
      await db.from('ride_tips').update({
        status: 'paid', stripe_payment_intent_id: intent.id, paid_at: now(), updated_at: now(),
        result_code: 'succeeded', result_desc: `${brandName(card.card_brand)} •••• ${card.card_last4}`,
      }).eq('id', tip.id).eq('status', 'pending');
      return json({ ok: true, status: 'paid' });
    } catch (err) {
      if (!(err instanceof StripeRequestError)) throw err;
      const e = err.error;
      console.warn('tip charge failed', err.status, e.code, e.decline_code);
      if (e.code === 'authentication_required') return fail('authentication_required', 'Your bank needs to approve this payment. Please add your card again.');
      return fail(e.decline_code ?? e.code ?? 'card_declined', e.message ?? 'Your card was declined.');
    }
  }

  // M-Pesa
  const { data: profile } = await db.from('profiles').select('phone').eq('id', user.id).single();
  const msisdn = toMsisdn(String(body.phone || profile?.phone || ''));
  if (!msisdn) return errorResponse('bad_phone', 400, 'Enter a valid Safaricom number.');
  const base = assertSandbox();
  const token = await accessToken();
  const timestamp = darajaTimestamp();
  const shortcode = requireEnv('MPESA_SHORTCODE');
  const callbackUrl = `${requireEnv('SUPABASE_URL')}/functions/v1/mpesa-callback?secret=${encodeURIComponent(requireEnv('MPESA_CALLBACK_SECRET'))}`;
  const res = await fetch(`${base}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: shortcode, Password: stkPassword(timestamp), Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline', Amount: tip.amount, PartyA: msisdn, PartyB: shortcode,
      PhoneNumber: msisdn, CallBackURL: callbackUrl, AccountReference: 'LiftMeTip', TransactionDesc: 'Tip for driver',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || String(data.ResponseCode) !== '0') {
    console.error('tip stk push failed', res.status, data);
    return fail('mpesa_request_failed', data.errorMessage ?? data.ResponseDescription ?? 'M-Pesa request failed.', 502);
  }
  await db.from('ride_tips').update({
    phone: msisdn, checkout_request_id: data.CheckoutRequestID, merchant_request_id: data.MerchantRequestID, updated_at: now(),
  }).eq('id', tip.id);
  return json({ ok: true, status: 'pending', message: 'Check your phone and enter your M-Pesa PIN.' });
});
