import { randomUUID } from 'node:crypto';
import { sql } from './db';
import { wantedTitle } from './apply';
import { loadAnswers } from './answers';
import { viewMatch, type MatchView } from './match';
import { activeMaster, computeMatch } from './run-match';
import { isOutOfCredit } from './provider';
import { notify } from './notifications';
import { hasDescription, jobFromPosting, questionsNote, type SavablePosting } from './save-posting';
import { tailorJob } from './tailor';
import { readSearchProfile, wantedRoles } from './search-profile';
import type { Ats } from './job-sources';

/**
 * Daily auto-tailoring of new openings, for people who turned it on.
 *
 * Every step that costs AI credit is capped, because the AI account is prepaid and an
 * empty balance stops every AI feature for everyone:
 * - only openings whose title fits the roles the person wants are checked (no AI),
 * - each check is one fit check; only a strong fit (score at or above the bar, no
 *   must-have hard filter missing) is saved as a job and tailored,
 * - a person gets at most `perDay` checks a day, and one run does at most `perRun`,
 * - a posting is checked once, ever; jobs already saved are skipped,
 * - the first out-of-credit answer stops the whole run.
 *
 * The person still reviews and applies themselves (lib/apply.ts).
 */

export type AutoTailorConfig = { perDay: number; perRun: number; minScore: number; maxAgeDays: number };

const int = (v: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** From the environment. AUTO_TAILOR_PER_DAY=0 turns the feature off for everyone. */
export function autoTailorConfig(env: Record<string, string | undefined> = process.env): AutoTailorConfig {
  return {
    perDay: int(env.AUTO_TAILOR_PER_DAY, 3, 0, 20),
    perRun: int(env.AUTO_TAILOR_PER_RUN, 10, 0, 100),
    minScore: int(env.AUTO_TAILOR_MIN_SCORE, 75, 50, 100),
    maxAgeDays: 3,
  };
}

/** Strong enough to spend a tailoring on: at or above the bar, and no must-have screen (years, degree, visa…) missing. */
export function isStrongFit(view: Pick<MatchView, 'score' | 'hardWarnings'>, minScore: number): boolean {
  return view.score !== null && view.score >= minScore && view.hardWarnings.length === 0;
}

export type Candidate = SavablePosting & { first_seen: string };

const key = (company: string, role: string) => `${company.trim().toLowerCase()}|${role.trim().toLowerCase()}`;

/**
 * Which new postings are worth a fit check, newest first: a title the person wants
 * (no roles set means none, so nothing is spent on guesses), a description to read,
 * and no job of theirs already for the same company and role.
 */
export function pickCandidates(
  postings: Candidate[],
  roles: string[],
  savedJobs: { company: string; role: string }[],
  limit: number,
): Candidate[] {
  if (roles.length === 0 || limit <= 0) return [];
  const saved = new Set(savedJobs.map((j) => key(j.company, j.role)));
  return postings
    .filter((p) => wantedTitle(p.title, roles) && hasDescription(p) && !saved.has(key(p.company, p.title)))
    .sort((a, b) => b.first_seen.localeCompare(a.first_seen))
    .slice(0, limit);
}

/** One from each person in turn, so nobody's long list uses up the run. */
export function interleave<T>(lists: T[][], max: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) {
    for (const l of lists) if (i < l.length && out.length < max) out.push(l[i]);
  }
  return out;
}

type Task = { sid: string; posting: Candidate };
export type RunSummary = { people: number; checked: number; tailored: number; weak: number; failed: number; outOfCredit: boolean };

/** The tasks for one run: per person, their remaining daily checks' worth of candidates. */
async function planRun(cfg: AutoTailorConfig): Promise<{ tasks: Task[]; people: number }> {
  const q = sql();
  const people = (await q`
    SELECT p.sid, p.target_role, p.preferences, p.search_profile,
      (SELECT count(*)::int FROM auto_tailor_runs r WHERE r.sid = p.sid AND r.created_at > now() - interval '1 day') AS used
    FROM profiles p
    WHERE p.auto_tailor = true
      AND EXISTS (SELECT 1 FROM resumes m WHERE m.sid = p.sid AND m.parent_id IS NULL)`) as {
    sid: string;
    target_role: string | null;
    preferences: unknown;
    search_profile: unknown;
    used: number;
  }[];

  const lists: Task[][] = [];
  for (const person of people) {
    const left = cfg.perDay - person.used;
    if (left <= 0) continue;
    const roles = wantedRoles(readSearchProfile(person.search_profile), {
      target_role: person.target_role,
      preferences: person.preferences as never,
    });
    if (roles.length === 0) continue;
    // Only the first 80 characters of each description here: enough for hasDescription, light
    // enough to scan every new posting so unrelated ones cannot crowd out a wanted title.
    // A posting is skipped once checked, except a failed check or a claim left by a run that died.
    const postings = (await q`
      SELECT p.id, p.title, left(btrim(p.description), 80) AS description, p.url, p.external_id,
             p.first_seen::text AS first_seen, c.name AS company, c.ats, c.token
      FROM postings p JOIN companies c ON c.id = p.company_id AND c.sid = ${person.sid}
      WHERE p.sid = ${person.sid} AND p.job_id IS NULL
        AND p.first_seen > now() - make_interval(days => ${cfg.maxAgeDays})
        AND NOT EXISTS (
          SELECT 1 FROM auto_tailor_runs r WHERE r.sid = ${person.sid} AND r.posting_id = p.id
            AND r.outcome <> 'failed' AND NOT (r.outcome = 'checking' AND r.created_at < now() - interval '1 hour'))
      ORDER BY p.first_seen DESC LIMIT 5000`) as (Candidate & { ats: Ats })[];
    const saved = (await q`SELECT company, role FROM jobs WHERE sid = ${person.sid}`) as { company: string; role: string }[];
    const picked = pickCandidates(postings, roles, saved, left);
    if (picked.length === 0) continue;
    const full = (await q`
      SELECT id, description FROM postings
      WHERE sid = ${person.sid} AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(picked.map((p) => p.id))}::jsonb))`) as {
      id: string;
      description: string;
    }[];
    const text = new Map(full.map((r) => [r.id, r.description]));
    lists.push(
      picked.filter((p) => text.has(p.id)).map((p) => ({ sid: person.sid, posting: { ...p, description: text.get(p.id)! } })),
    );
  }
  return { tasks: interleave(lists, cfg.perRun), people: people.length };
}

type Outcome = 'tailored' | 'weak' | 'failed' | 'no_credit' | 'skipped';

/** One posting for one person: fit check, and for a strong fit, save it and tailor. */
async function runTask({ sid, posting: p }: Task, cfg: AutoTailorConfig): Promise<Outcome> {
  const q = sql();
  // Claim it first: the row both prevents a second check and counts toward today's limit.
  // A failed check, or a claim from a run that died, may be claimed again (each retry counts too).
  const claimed = (await q`
    INSERT INTO auto_tailor_runs (id, sid, posting_id, outcome) VALUES (${randomUUID()}, ${sid}, ${p.id}, 'checking')
    ON CONFLICT (sid, posting_id) DO UPDATE SET outcome = 'checking', score = NULL, created_at = now()
      WHERE auto_tailor_runs.outcome = 'failed'
         OR (auto_tailor_runs.outcome = 'checking' AND auto_tailor_runs.created_at < now() - interval '1 hour')
    RETURNING id`) as { id: string }[];
  if (claimed.length === 0) return 'skipped'; // another run got there first
  const runId = claimed[0].id;
  const finish = (outcome: Outcome, score: number | null, jobId: string | null = null) =>
    q`UPDATE auto_tailor_runs SET outcome = ${outcome}, score = ${score}, job_id = ${jobId} WHERE id = ${runId} AND sid = ${sid}`;

  const master = await activeMaster(sid);
  if (!master) {
    await finish('failed', null);
    return 'failed';
  }

  let view: MatchView;
  try {
    const match = await computeMatch(master, { company: p.company, role: p.title, description: p.description });
    if (!match) {
      await finish('failed', null);
      return 'failed';
    }
    view = viewMatch(match, await loadAnswers(sid));
    if (!isStrongFit(view, cfg.minScore)) {
      await finish('weak', view.score);
      return 'weak';
    }
    // A strong fit becomes one of their jobs, with the match it was judged on.
    const { jobId, yours } = await jobFromPosting(sid, p);
    await q`UPDATE jobs SET match = ${JSON.stringify(match)} WHERE id = ${jobId} AND sid = ${sid}`;

    const tailored = await tailorJob(sid, { id: jobId, company: p.company, role: p.title, description: p.description }, master);
    if (tailored.ok) {
      await notify(
        sid,
        `Tailored résumé ready: ${p.title} at ${p.company}, ${view.score}% fit. Review it, then apply${questionsNote(yours)}`,
        `/jobs/${jobId}`,
      );
      await finish('tailored', view.score, jobId);
      return 'tailored';
    }
    await notify(sid, `Strong fit saved: ${p.title} at ${p.company}, ${view.score}% fit. Tailor it from the job page.`, `/jobs/${jobId}`);
    if (tailored.reason === 'provider' && isOutOfCredit(tailored.error)) {
      await finish('no_credit', view.score, jobId);
      return 'no_credit';
    }
    await finish('failed', view.score, jobId);
    return 'failed';
  } catch (err) {
    if (isOutOfCredit(err)) {
      // Nothing was spent: release the posting so a later run checks it after a top-up.
      await q`DELETE FROM auto_tailor_runs WHERE id = ${runId} AND sid = ${sid}`;
      return 'no_credit';
    }
    console.error('[auto-tailor] failed', err);
    await finish('failed', null);
    return 'failed';
  }
}

/** Tells the admins (ADMIN_EMAILS) once a day that the AI account is out of credit. */
async function warnAdmins(): Promise<void> {
  const emails = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (emails.length === 0) return;
  const q = sql();
  const admins = (await q`SELECT id FROM "user" WHERE lower(email) IN (SELECT jsonb_array_elements_text(${JSON.stringify(emails)}::jsonb))`) as { id: string }[];
  const text = 'The AI account is out of credit. Auto-tailoring stopped, and tailoring, reviews and chats will fail until it is topped up.';
  for (const a of admins) {
    const recent = (await q`
      SELECT 1 FROM notifications WHERE sid = ${a.id} AND text = ${text} AND created_at > now() - interval '1 day'`) as unknown[];
    if (recent.length === 0) await notify(a.id, text, '/admin');
  }
}

/**
 * The daily run. `deadline` (epoch ms) stops new work from starting late in the
 * request's time limit; work already started finishes.
 */
export async function runAutoTailor(deadline: number, cfg = autoTailorConfig()): Promise<RunSummary> {
  const summary: RunSummary = { people: 0, checked: 0, tailored: 0, weak: 0, failed: 0, outOfCredit: false };
  if (cfg.perDay <= 0 || cfg.perRun <= 0) return summary;

  const { tasks, people } = await planRun(cfg);
  summary.people = people;

  // A few at a time: each check takes ~20s and a tailoring ~50s.
  let next = 0;
  const worker = async () => {
    while (next < tasks.length && !summary.outOfCredit && Date.now() < deadline) {
      const outcome = await runTask(tasks[next++], cfg);
      if (outcome === 'no_credit') {
        summary.outOfCredit = true;
        break;
      }
      if (outcome === 'skipped') continue;
      summary.checked++;
      summary[outcome]++;
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  if (summary.outOfCredit) {
    console.error('[auto-tailor] the AI account is out of credit; stopped');
    await warnAdmins();
  }
  return summary;
}
