import { handleAnchorWebhook } from '../../server/webhooks/anchor.js';
export default { fetch: (req: Request) => handleAnchorWebhook(req) };
