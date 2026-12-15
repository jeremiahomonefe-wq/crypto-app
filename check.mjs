import { createClient } from '@supabase/supabase-js';
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const { data, error } = await sb.auth.admin.listUsers();
console.log(error ? `ERROR: ${error.status} ${error.message}` : `OK, users found: ${data.users.length}`);