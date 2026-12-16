import { currentSid } from '@/lib/auth';
import { ensureSchema, sql } from '@/lib/db';

export const runtime = 'nodejs';

/** Titles for the Ctrl K palette: the person's own jobs and résumés, nothing else. */
export async function GET() {
  const sid = await currentSid();
  if (!sid) return Response.json({ ok: false, error: 'Sign in first.' }, { status: 401 });
  await ensureSchema();
  const q = sql();
  const [jobs, resumes] = await Promise.all([
    q`SELECT id, role, company FROM jobs WHERE sid = ${sid} ORDER BY created_at DESC LIMIT 200`,
    q`SELECT id, title, parent_id FROM resumes WHERE sid = ${sid} ORDER BY updated_at DESC LIMIT 200`,
  ]);
  return Response.json({ ok: true, jobs, resumes });
}
