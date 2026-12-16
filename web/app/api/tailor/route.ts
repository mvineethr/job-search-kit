import { requireSid } from '@/lib/auth';
import { ensureSchema, sql, type JobRow, type ResumeRow } from '@/lib/db';
import { isOutOfCredit } from '@/lib/provider';
import { backWithError, redirectTo } from '@/lib/redirect';
import { withDone } from '@/lib/toast';
import { tailorJob } from '@/lib/tailor';

export const runtime = 'nodejs';
// Fluid Compute gives Hobby up to 300s. Tailoring measured at ~51s on kimi-k3, plus
// up to ~17s for a one-off parse. 180 leaves headroom while stopping a runaway.
export const maxDuration = 180;

/** Tailors a copy of a résumé to one job (lib/tailor.ts). The master is never modified. */
export async function POST(req: Request) {
  let sid: string;
  try {
    sid = await requireSid();
  } catch {
    return redirectTo(req, '/login');
  }

  const form = await req.formData();
  const jobId = String(form.get('jobId') ?? '');
  const resumeId = String(form.get('resumeId') ?? '');

  await ensureSchema();
  const q = sql();

  const jobs = (await q`
    SELECT id, company, role, description FROM jobs
    WHERE id = ${jobId} AND sid = ${sid}`) as unknown as JobRow[];
  const resumes = (await q`
    SELECT id, title, source_text, content FROM resumes
    WHERE id = ${resumeId} AND sid = ${sid}`) as unknown as ResumeRow[];

  const job = jobs[0];
  const master = resumes[0];
  if (!job || !master) {
    return backWithError(req, '/jobs', 'That job or résumé could not be found.');
  }

  const result = await tailorJob(sid, job, master);
  if (result.ok) return redirectTo(req, withDone(`/resume/${result.id}`, 'tailored'));
  if (result.reason === 'provider') {
    return backWithError(
      req,
      '/jobs',
      isOutOfCredit(result.error)
        ? 'The AI service is out of credit right now, so tailoring is paused. Your résumé is unchanged.'
        : 'Tailoring did not go through. Your résumé is unchanged — try again in a moment.',
    );
  }
  return backWithError(
    req,
    '/jobs',
    'The tailored résumé came back in a shape we could not read. Nothing was saved — try again.',
  );
}
