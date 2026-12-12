import { safeEqual } from '../../server/breet-sell.js';
import { runSweep } from '../../server/sweep.js';

export default {
  async fetch(req: Request) {
    const secret = process.env.CRON_SECRET;
    if (!secret || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return new Response('unauthorized', { status: 401 });
    return Response.json(await runSweep());
  },
};
