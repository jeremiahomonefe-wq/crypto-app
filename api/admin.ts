import app from '../server/admin-app.js';
import { restorePath } from '../server/vercel-path.js';

export default { fetch: (req: Request) => app.fetch(restorePath(req)) };
