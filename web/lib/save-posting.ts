import { randomUUID } from 'node:crypto';
import { sql } from './db';
import { fetchForm } from './apply';
import type { Ats } from './job-sources';

export type SavablePosting = {
  id: string;
  title: string;
  description: string;
  url: string;
  external_id: string;
  company: string;
  ats: Ats;
  token: string;
};

/** Same bar as adding a job by hand: the fit check and tailoring need the posting's text. */
export function hasDescription(p: { description: string }): boolean {
  return p.description.trim().length >= 80;
}

/** The job's description: the posting's text with its link at the end, so the job page, the letter and the person can find it. */
export function jobDescription(p: { description: string; url: string }): string {
  return `${p.description}\n\nPosting: ${p.url}`;
}

/**
 * Turns a posting into one of the person's jobs and links the two, then reads the
 * application form (no AI) so the job page can say what only the person can answer.
 * Returns the new job's id and how many required questions are the person's.
 */
export async function jobFromPosting(sid: string, p: SavablePosting): Promise<{ jobId: string; description: string; yours: number }> {
  const q = sql();
  const jobId = randomUUID();
  const description = jobDescription(p);
  await q.transaction([
    q`INSERT INTO jobs (id, sid, company, role, description) VALUES (${jobId}, ${sid}, ${p.company}, ${p.title}, ${description})`,
    q`UPDATE postings SET job_id = ${jobId} WHERE id = ${p.id} AND sid = ${sid}`,
  ]);
  const applyForm = await fetchForm(p.ats, p.token, p.external_id);
  if (applyForm) await q`UPDATE postings SET form = ${JSON.stringify(applyForm)}::jsonb WHERE id = ${p.id} AND sid = ${sid}`;
  const yours = applyForm?.filter((f) => f.who === 'you' && f.required).length ?? 0;
  return { jobId, description, yours };
}

/** " (2 questions only you can answer)", or nothing. */
export function questionsNote(yours: number): string {
  return yours ? ` (${yours} ${yours === 1 ? 'question' : 'questions'} only you can answer)` : '';
}
