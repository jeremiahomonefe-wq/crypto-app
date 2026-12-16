import { userEmail } from '../supa-auth.js';

// Only these admins (comma separated emails in ADMIN_OWNERS) may create other admins.
export async function isOwner(uid: string): Promise<boolean> {
  const list = (process.env.ADMIN_OWNERS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const email = (await userEmail(uid))?.toLowerCase();
  return !!email && list.includes(email);
}
