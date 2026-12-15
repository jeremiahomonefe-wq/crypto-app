// Vercel (non-Next.js) only matches one path segment with api/[...path].ts, so vercel.json
// rewrites every API path to a single function and passes the original path in __path.
export function restorePath(req: Request): Request {
  const url = new URL(req.url);
  const path = url.searchParams.get('__path');
  if (path === null) return req;
  url.pathname = `/api/${path}`;
  url.searchParams.delete('__path');
  return new Request(url.toString(), req);
}
