// Shared helpers for Vercel functions.
export function isCron(req) {
  // Vercel cron sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set in the project env.
  const h = req.headers.authorization || '';
  return !!process.env.CRON_SECRET && h === `Bearer ${process.env.CRON_SECRET}`;
}
export function hasKey(req, envName) {
  const url = new URL(req.url, 'http://x');
  const k = url.searchParams.get('key') || '';
  return !!process.env[envName] && k === process.env[envName];
}
export const param = (req, name) => new URL(req.url, 'http://x').searchParams.get(name);
export function send(res, code, body) {
  res.statusCode = code;
  if (typeof body === 'string') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(body); }
  else { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body, null, 2)); }
}
