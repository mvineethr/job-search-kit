import { ensureSchema } from '@/lib/db';
import { runAutoTailor } from '@/lib/auto-tailor';

export const runtime = 'nodejs';
export const maxDuration = 300;

// Stop starting new checks with this much of the time limit left: a check plus a tailoring takes ~75s.
const RESERVE_MS = 100_000;

/**
 * Daily auto-tailoring (vercel.json cron, after /api/cron/pool has pulled new openings).
 * Like the pool cron it reads across people, but each step reads and writes only that
 * person's own sid. Off without CRON_SECRET, and for everyone when AUTO_TAILOR_PER_DAY=0.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Not found', { status: 404 });
  }
  const started = Date.now();
  await ensureSchema();
  const summary = await runAutoTailor(started + maxDuration * 1000 - RESERVE_MS);
  return Response.json({ ok: true, ...summary });
}
