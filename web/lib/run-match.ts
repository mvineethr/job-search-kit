import { sql, type ResumeRow } from './db';
import { loadPrompt } from './prompts';
import { completeText } from './provider';
import { extractJsonObject } from './extract-json';
import { ResumeSchema } from './resume-schema';
import { MatchOutputSchema, matchSource, verifyEvidence, type StoredMatch } from './match';
import { matchMessage } from './messages';
export { matchMessage };

type JobText = { company: string; role: string; description: string };

/** The active master: the most recently updated one (see CLAUDE.md). */
export async function activeMaster(sid: string): Promise<Pick<ResumeRow, 'id' | 'content' | 'source_text'> | null> {
  const rows = (await sql()`
    SELECT id, content, source_text FROM resumes
    WHERE sid = ${sid} AND parent_id IS NULL
    ORDER BY updated_at DESC LIMIT 1`) as unknown as ResumeRow[];
  return rows[0] ?? null;
}

/**
 * Asks the model for the requirements and verifies its evidence against the résumé.
 * Stores nothing. Null when the output cannot be used; a provider error is thrown,
 * so a caller can tell an empty balance from a bad answer.
 */
export async function computeMatch(master: Pick<ResumeRow, 'content' | 'source_text'>, job: JobText): Promise<StoredMatch | null> {
  const parsedResume = ResumeSchema.safeParse(master.content);
  const resume = parsedResume.success ? parsedResume.data : null;
  const resumeText = resume ? JSON.stringify(resume, null, 2) : (master.source_text ?? '');

  const { text } = await completeText({
    system: loadPrompt('job-match'),
    tier: 'primary', // the fast model over-claims matches (see CLAUDE.md, tailoring)
    messages: [{ role: 'user', content: matchMessage(resumeText, `${job.company} — ${job.role}`, job.description) }],
  });

  const parsed = MatchOutputSchema.safeParse(extractJsonObject(text));
  if (!parsed.success) {
    console.error('[match] output did not match the schema');
    return null;
  }

  const { requirements, unverified } = verifyEvidence(parsed.data.requirements, matchSource(resume, master.source_text));
  if (unverified > 0) console.warn(`[match] ${unverified} evidence quotes not found in the résumé`);
  return { requirements, unverified, created_at: new Date().toISOString() };
}

/**
 * Matches the most recent master résumé against a posting and stores the
 * verified result on the job. Best effort: returns null (and stores nothing) if
 * there is no résumé yet or the model's output cannot be used — the job itself
 * is still usable without a match.
 */
export async function runMatch(sid: string, job: { id: string } & JobText): Promise<StoredMatch | null> {
  const master = await activeMaster(sid);
  if (!master) return null;
  try {
    const match = await computeMatch(master, job);
    if (match) await sql()`UPDATE jobs SET match = ${JSON.stringify(match)} WHERE id = ${job.id} AND sid = ${sid}`;
    return match;
  } catch (err) {
    console.error('[match] failed', err);
    return null;
  }
}
