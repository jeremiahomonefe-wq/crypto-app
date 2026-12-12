import app from '../../server/admin-app.js';
export default { fetch: (req: Request) => app.fetch(req) };
