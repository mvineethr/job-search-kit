import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import PageBar from '@/components/PageBar';
import Landing from '@/components/Landing';
import FitMeter from '@/components/FitMeter';
import CountUp from '@/components/CountUp';
import { ensureSchema, sql, type ResumeRow, type JobRow } from '@/lib/db';
import { loadAnswers } from '@/lib/answers';
import { readMatch, viewMatch, type MatchView } from '@/lib/match';
import { ResumeSchema } from '@/lib/resume-schema';
import { resumeChecklist } from '@/lib/garage';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await currentUser();
  if (!user) return <Landing />;
  const sid = user.id;

  await ensureSchema();
  const q = sql();

  const resumes = (await q`
    SELECT id, title, content, parent_id, job_id, created_at, updated_at, source_text
    FROM resumes WHERE sid = ${sid} ORDER BY updated_at DESC`) as unknown as ResumeRow[];
  const jobs = (await q`
    SELECT id, company, role, description, analysis, match, created_at
    FROM jobs WHERE sid = ${sid} ORDER BY created_at DESC`) as unknown as JobRow[];

  // Nothing to show without a résumé, so new accounts start with onboarding.
  if (resumes.length === 0) redirect('/start');

  const hasResume = resumes.length > 0;

  // Dashboard tiles: all computed here from the person's own rows.
  const [[fresh], [waiting], answers] = await Promise.all([
    q`SELECT count(*)::int AS n FROM postings WHERE sid = ${sid} AND first_seen > now() - interval '1 day'`,
    q`SELECT count(*)::int AS n FROM jobs j JOIN postings p ON p.job_id = j.id AND p.sid = ${sid}
      WHERE j.sid = ${sid} AND j.applied_at IS NULL`,
    loadAnswers(sid),
  ]) as [{ n: number }[], { n: number }[], Awaited<ReturnType<typeof loadAnswers>>];
  let best: { job: JobRow; view: MatchView } | null = null;
  for (const job of jobs) {
    const match = readMatch(job.match);
    const view = match && viewMatch(match, answers);
    if (view?.score != null && (!best || view.score > (best.view.score ?? 0))) best = { job, view };
  }
  const master = resumes.find((r) => !r.parent_id);
  const parsed = master ? ResumeSchema.safeParse(master.content) : null;
  const checklist = parsed?.success ? resumeChecklist(parsed.data) : null;
  const done = checklist?.filter((c) => c.done).length ?? 0;

  return (
    <>
      <PageBar crumbs={[{ label: 'Home' }]} />
      <div className="wrap">
        <div className="page-head">
          <h1>Your job search</h1>
          <p className="sub">
            Diagnose before rewriting, anchor everything to real job descriptions, and never
            invent a number. Where a metric is missing it says so rather than making one up.
          </p>
        </div>

        <div className="bento sec">
          <section className="card bento-tile bento-fit" aria-label="Best fit">
            {best ? (
              <>
                <FitMeter view={best.view} large />
                <div className="bento-fit-text">
                  <span className="bento-label">Your best fit so far</span>
                  <Link href={`/jobs/${best.job.id}`} className="bento-title">
                    {best.job.role}
                  </Link>
                  <span className="bento-meta">{best.job.company}</span>
                </div>
              </>
            ) : (
              <div className="bento-fit-text">
                <span className="bento-label">Fit score</span>
                <p>Add a job posting to see how well your résumé shows what it asks for.</p>
                <Link href="/jobs" className="btn btn-sm btn-primary">
                  Add a job
                </Link>
              </div>
            )}
          </section>

          <Link href="/jobs/openings" className="card bento-tile bento-stat">
            <span className="bento-label">New openings today</span>
            <strong className="bento-num">
              <CountUp to={fresh?.n ?? 0} />
            </strong>
            <span className="bento-meta">At companies you follow</span>
          </Link>

          <Link href="/notifications" className="card bento-tile bento-stat">
            <span className="bento-label">Waiting for you to apply</span>
            <strong className="bento-num">
              <CountUp to={waiting?.n ?? 0} />
            </strong>
            <span className="bento-meta">Saved jobs not yet applied to</span>
          </Link>

          {checklist && master && (
            <Link href={`/resume/${master.id}`} className="card bento-tile bento-check">
              <span className="bento-row">
                <span className="bento-label">Résumé checklist</span>
                <strong className="tnum">
                  {done} of {checklist.length} done
                </strong>
              </span>
              <span className="bento-bar" aria-hidden="true">
                <span style={{ width: `${Math.round((100 * done) / checklist.length)}%` }} />
              </span>
              <span className="bento-todo">
                {checklist
                  .filter((c) => !c.done)
                  .slice(0, 2)
                  .map((c) => (
                    <span key={c.label}>To do: {c.label}</span>
                  ))}
                {done === checklist.length && <span>All done</span>}
              </span>
            </Link>
          )}
        </div>

        <div className="sec">
          <div className="sec-head">
            <h2>Start something</h2>
          </div>

          <div className="entries">
            <Link href="/review" className="entry entry-lead">
              <strong>{hasResume ? 'Add another résumé' : 'Add my résumé'}</strong>
              <span>
                Paste or upload it. It gets read into sections so it can be reviewed, tailored
                and exported.
              </span>
            </Link>

            <Link href="/jobs" className="entry">
              <strong>Tailor to a job</strong>
              <span>Add a posting and aim a copy of your résumé at it, keyword for keyword.</span>
            </Link>

            <Link href="/ats-check" className="entry">
              <strong>Check what an ATS sees</strong>
              <span>Upload a résumé PDF and see the plain text a tracking system pulls out of it.</span>
            </Link>

            <Link href="/email" className="entry">
              <strong>Write a cold email</strong>
              <span>A short, specific note to a hiring manager or someone who could refer you.</span>
            </Link>

            <Link href="/linkedin" className="entry">
              <strong>Fix my LinkedIn</strong>
              <span>An audit of your profile, then a headline, About section and experience bullets to paste back.</span>
            </Link>
          </div>
        </div>

        <div className="home-recent sec">
          <div>
            <div className="sec-head">
              <h2>Recent résumés</h2>
              <span className="count">{resumes.length}</span>
            </div>
            <div className="stack">
              {resumes.slice(0, 3).map((r) => (
                <Link key={r.id} href={`/resume/${r.id}`} className="card entry-row">
                  <span className={r.parent_id ? 'tag' : 'tag tag-accent'}>
                    {r.parent_id ? 'Tailored' : 'Master'}
                  </span>
                  <span className="entry-title">
                    <strong>{r.title}</strong>
                    <span className="entry-meta">
                      {r.content ? 'Read into sections' : 'Plain text only'}
                    </span>
                  </span>
                </Link>
              ))}
              <Link href="/resumes">See all résumés</Link>
            </div>
          </div>

          <div>
            <div className="sec-head">
              <h2>Recent jobs</h2>
              <span className="count">{jobs.length}</span>
            </div>
            {jobs.length === 0 ? (
              <p className="notice col-640">
                No jobs yet. Add a posting and aim a copy of your résumé at it.
              </p>
            ) : (
              <div className="stack">
                {jobs.slice(0, 3).map((j) => (
                  <Link key={j.id} href={`/jobs/${j.id}`} className="card entry-row">
                    <span className="entry-title">
                      <strong>{j.role}</strong>
                      <span className="entry-meta">{j.company}</span>
                    </span>
                  </Link>
                ))}
                <Link href="/jobs">See all jobs</Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
