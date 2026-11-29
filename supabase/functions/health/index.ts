// health — yes/no checks that the server key works (never returns a key). Signed-in admins only.
//   { new_secret_key: was Supabase's new sb_secret key found, database: can it read the database,
//     auth: can it check a user's login }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { errorResponse, getUser, json, requireEnv, serve, serverKey } from '../_shared/common.ts';

serve(async (req) => {
  const user = await getUser(req); // uses the server key: a working login check proves "auth"
  if (!user) return errorResponse('not_signed_in', 401);
  const key = serverKey();
  const db = createClient(requireEnv('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error } = await db.from('profiles').select('role').eq('id', user.id).single();
  if (error || profile?.role !== 'admin') return errorResponse('admin_only', 403);
  return json({ new_secret_key: key.startsWith('sb_secret_'), database: !error, auth: true });
});
