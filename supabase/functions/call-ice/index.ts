// call-ice — connection details (ICE servers) for an in-app call. Signed-in users on a live call only.
//
// Phones on mobile networks often can't reach each other directly, so calls go through Cloudflare's
// TURN relay. This function turns the long-term TURN key (a secret that stays on the server) into
// short-lived credentials for this one call.
// Secrets (Supabase → Edge Functions → Secrets): CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_KEY_API_TOKEN.
// Without them, calls still try a direct connection (works on many Wi-Fi networks, often not on mobile data).
import { adminClient, errorResponse, getUser, json, serve } from '../_shared/common.ts';

type IceServer = { urls: string | string[]; username?: string; credential?: string };
const STUN_ONLY: IceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

serve(async (req) => {
  const user = await getUser(req);
  if (!user) return errorResponse('not_signed_in', 401);
  const body = await req.json().catch(() => ({}));
  const callId = String(body.call_id ?? '');
  const { data: call } = await adminClient()
    .from('ride_calls').select('id, caller_id, callee_id, status').eq('id', callId).maybeSingle();
  if (!call || ![call.caller_id, call.callee_id].includes(user.id) || !['ringing', 'answered'].includes(call.status)) {
    return errorResponse('no_call', 403);
  }

  const keyId = Deno.env.get('CLOUDFLARE_TURN_KEY_ID');
  const token = Deno.env.get('CLOUDFLARE_TURN_KEY_API_TOKEN');
  if (!keyId || !token) return json({ iceServers: STUN_ONLY, relay: false });

  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 3600 }),
  });
  if (!res.ok) {
    console.error('turn credentials', res.status, (await res.text()).slice(0, 300));
    return json({ iceServers: STUN_ONLY, relay: false });
  }
  const data = await res.json();
  const raw: IceServer[] = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : [];
  // Browsers block port 53: drop those addresses so the call doesn't wait for them to time out.
  const iceServers = raw
    .map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)) }))
    .filter((s) => s.urls.length);
  return json({ iceServers: iceServers.length ? iceServers : STUN_ONLY, relay: iceServers.some((s) => !!s.credential) });
});
