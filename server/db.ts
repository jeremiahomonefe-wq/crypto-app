import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './config.js';

let client: SupabaseClient | undefined;
// Service-role client: server only. Never expose this key to the browser.
export const db = (): SupabaseClient =>
  (client ??= createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  }));
