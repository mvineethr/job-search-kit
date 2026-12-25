import { randomUUID } from 'node:crypto';
import { sql, type JobRow, type ResumeRow } from './db';
import { loadPrompt } from './prompts';
import { completeText } from './provider';
import { extractJsonObject, proseBefore } from './extract-json';
import { ResumeSchema, type Resume } from './resume-schema';
import { verifyTailoring } from './verify-tailoring';
import { answerDetailText, answersForPrompt, claimableSkills, loadAnswers, workingKnowledge } from './answers';
import { tailorMessage } from './messages';

/**
 * A résumé saved before parsing worked (or one whose parse failed) is stored as
 * text only. Parse it now and keep the result, so the person's existing data
 * starts working without them re-uploading anything.
 */
async function ensureParsed(master: ResumeRow, sid: string): Promise<Resume | null> {
  const existing = ResumeSchema.safeParse(master.content);
  if (existing.success) return existing.data;
  if (!master.source_text) return null;

  try {
    const { text } = await completeText({
      system: loadPrompt('resume-parse'),
      messages: [{ role: 'user', content: master.source_text }],
      tier: 'fast',
    });
    const parsed = ResumeSchema.safeParse(extractJsonObject(text));
    if (!parsed.success) return null;

    await sql()`
      UPDATE resumes SET content = ${JSON.stringify(parsed.data)}, updated_at = now()
      WHERE id = ${master.id} AND sid = ${sid}`;
    return parsed.data;
  } catch (err) {
    console.error('[tailor] re-parse failed', err);
    return null;
  }
}

/** `provider`: the model call failed (thrown error kept for the caller). `shape`: it answered but not in résumé form. */
export type TailorResult = { ok: true; id: string } | { ok: false; reason: 'provider'; error: unknown } | { ok: false; reason: 'shape' };

/**
 * Tailors a copy of a master résumé to one job. The master is never modified: the
 * result is a new row pointing at both its parent and the job, which is what keeps
 * "which version did I send them?" answerable. Shared by the Tailor button and auto-tailoring.
 */
export async function tailorJob(
  sid: string,
  job: Pick<JobRow, 'id' | 'company' | 'role' | 'description'>,
  master: Pick<ResumeRow, 'id' | 'source_text' | 'content'>,
): Promise<TailorResult> {
  const q = sql();
  const structured = await ensureParsed(master as ResumeRow, sid);
  const base = structured ? JSON.stringify(structured, null, 2) : (master.source_text ?? '');

  // What the person told us about themselves, beyond what the résumé says.
  const answers = await loadAnswers(sid);

  let reply: string;
  try {
    const out = await completeText({
      system: loadPrompt('resume-tailor'),
      messages: [
        {
          role: 'user',
          content: tailorMessage(base, `${job.company} — ${job.role}`, job.description, answersForPrompt(answers)),
        },
      ],
    });
    reply = out.text;
  } catch (error) {
    console.error('[tailor] provider failed', error);
    return { ok: false, reason: 'provider', error };
  }

  const raw = extractJsonObject(reply) as Record<string, unknown> | null;
  const parsed = ResumeSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(
      '[tailor] schema mismatch:',
      parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`),
    );
    return { ok: false, reason: 'shape' };
  }

  const analysis = (raw?.tailoring as JobRow['analysis']) ?? null;

  // Enforce the no-fabrication rule in code, not only in the prompt.
  const { cleaned, audit } = verifyTailoring(
    parsed.data,
    structured,
    // what they typed when answering counts as their own words
    [master.source_text ?? '', answerDetailText(answers)].join('\n'),
    claimableSkills(answers),
  );
  // Code decides this line, never the model.
  cleaned.workingKnowledge = workingKnowledge(answers, job.description, cleaned.skills);
  // Projects and activities are copied from the master word for word: the verifier checks roles, not these.
  cleaned.extras = structured?.extras;
  // The posting's title under the name reads as a job they hold: keep only the master's own (owner's call 2026-12-22).
  cleaned.targetTitle = structured?.targetTitle;
  cleaned.design = structured?.design;
  if (audit.removedSkills.length || audit.unsupportedNumbers.length || audit.unsupportedEmployers.length) {
    console.warn('[tailor] audit', {
      removedSkills: audit.removedSkills,
      unsupportedNumbers: audit.unsupportedNumbers,
      unsupportedEmployers: audit.unsupportedEmployers,
      bulletsDropped: audit.bulletsDropped,
      bulletsRestored: audit.bulletsRestored,
    });
  }

  // The prose note and the audit travel together: the note says what the model
  // claims it did, the audit says what it actually did.
  const note = JSON.stringify({ note: proseBefore(reply), audit });

  const id = randomUUID();
  await q`
    INSERT INTO resumes (id, sid, title, content, parent_id, job_id, source_text)
    VALUES (${id}, ${sid}, ${`${job.company} — ${job.role}`},
            ${JSON.stringify(cleaned)}, ${master.id}, ${job.id}, ${note})`;

  if (analysis) {
    await q`UPDATE jobs SET analysis = ${JSON.stringify(analysis)} WHERE id = ${job.id} AND sid = ${sid}`;
  }
  return { ok: true, id };
}
