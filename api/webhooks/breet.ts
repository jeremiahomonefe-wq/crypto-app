import { handleBreetWebhook } from '../../server/webhooks/breet.js';

// Separate function: raw body + its own secret. Counts as 1 more of your 12.
export default { fetch: (req: Request) => handleBreetWebhook(req) };
