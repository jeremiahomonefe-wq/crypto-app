import { env } from '../config.js';

// POST /api/v1/kyc/bvn/verify: matches a selfie against the BVN photo and returns the identity record.
// Never log the request or response: both contain BVN data.
export async function selfieBvn(bvn: string, selfieB64: string) {
  const base = process.env.DOJAH_BASE_URL ?? 'https://api.dojah.io';
  const res = await fetch(`${base}/api/v1/kyc/bvn/verify`, {
    method: 'POST',
    headers: { Authorization: env('DOJAH_SECRET_KEY'), AppId: env('DOJAH_APP_ID'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ bvn, selfie_image: selfieB64, threshold: Math.min(100, Math.max(50, Number(process.env.DOJAH_MIN_CONFIDENCE ?? 90))) }),
    signal: AbortSignal.timeout(20_000),
  });
  // 402 = your Dojah wallet is out of balance (an ops problem, not the user's): fund it. 429 = back off.
  if (!res.ok) { console.error('dojah failed', res.status); return { ok: false as const, status: res.status }; }
  const j: any = await res.json();
  const e = j.entity ?? {};
  const sv = e.selfie_verification ?? {};
  return {
    ok: true as const,
    match: sv.match === true,
    confidence: Number(sv.confidence_value ?? 0),
    // Fields per Dojah docs: first_name, middle_name, last_name, date_of_birth ("15-Apr-1985"), phone_number1, gender ("Male").
    identity: {
      firstName: String(e.first_name ?? ''),
      lastName: String(e.last_name ?? ''),
      middleName: e.middle_name ? String(e.middle_name) : undefined,
      dob: e.date_of_birth ? String(e.date_of_birth) : undefined,
      phone: String(e.phone_number1 ?? e.phone_number ?? ''),
      gender: e.gender ? String(e.gender) : undefined,
      address: e.residential_address ? String(e.residential_address) : undefined,
    },
  };
}
