import type { VercelRequestLike, VercelResponseLike } from '../server/lib/vercelTypes.js';

export default function handler(_req: VercelRequestLike, res: VercelResponseLike) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ status: 'ok' });
}
