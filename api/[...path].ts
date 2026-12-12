import app from '../server/app.js';

// One function serves every user-facing route (counts as 1 of your 12 on Vercel).
// Web-standard fetch handler: Vercel's Node runtime supports `export default { fetch }`.
export default { fetch: (req: Request) => app.fetch(req) };
