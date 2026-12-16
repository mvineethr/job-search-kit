import Link from 'next/link';
import { currentSid } from '@/lib/auth';
import { ensureSchema, sql, type JobRow, type ResumeRow } from '@/lib/db';
import { folderHref, folderName, groupResumes } from '@/lib/resume-groups';
import PageBar from '@/components/PageBar';

export const dynamic = 'force-dynamic';

export default async function ResumesPage() {
  const sid = await currentSid();
  if (!sid) return null;

  await ensureSchema();
  const q = sql();
  const resumes = (await q`
    SELECT id, title, content, parent_id, job_id, created_at, updated_at
    FROM resumes WHERE sid = ${sid} ORDER BY updated_at DESC`) as unknown as ResumeRow[];
  const jobs = (await q`
    SELECT id, company, role FROM jobs WHERE sid = ${sid} ORDER BY created_at DESC`) as unknown as JobRow[];
  const { masters, byJob } = groupResumes(resumes, jobs);
  // The active master is the most recently updated one with sections (see CLAUDE.md).
  const active = masters.find((m) => m.content);
  const titleOf = new Map(masters.map((m) => [m.id, m.title]));

  return (
    <>
      <PageBar crumbs={[{ label: 'Résumés' }]}>
        <Link href="/review" className="btn">Upload a résumé</Link>
      </PageBar>
      <div className="wrap resumes">
        <div className="page-head">
          <h1>Résumé garage</h1>
          <p className="sub">Build one, add what you did since, and tune every line. Your master is the one you edit; tailored copies are made from it for one job each and never change it.</p>
        </div>

        <section className="garage-tiles" aria-label="What do you want to do?">
          <Link href="/start/build" className="card garage-tile">
            <strong>Build from scratch</strong>
            <span>Answer a few questions in your own words. Watch the résumé take shape as you type.</span>
          </Link>
          {active ? (
            <Link href={`/resume/${active.id}?add=1`} className="card garage-tile">
              <strong>Add new experience</strong>
              <span>A new job, project or volunteer role. Describe it your way; we tidy it into bullets that say only what you wrote.</span>
            </Link>
          ) : (
            <div className="card garage-tile garage-tile-off" aria-disabled="true">
              <strong>Add new experience</strong>
              <span>Build or upload a résumé first.</span>
            </div>
          )}
          {active ? (
            <Link href={`/resume/${active.id}`} className="card garage-tile">
              <strong>Edit your résumé</strong>
              <span>Click any line to change it, drag to reorder, get tips and better wording for each bullet, undo anything.</span>
            </Link>
          ) : (
            <Link href="/review" className="card garage-tile">
              <strong>Start from a résumé you have</strong>
              <span>Paste or upload it. It is read into sections you can edit.</span>
            </Link>
          )}
        </section>

        <section className="stack">
          <h2 className="section-title">Master <span className="count tnum">{masters.length}</span></h2>
          {masters.length === 0 ? (
            <p className="notice">No master yet. <Link href="/review">Add your résumé</Link> to start.</p>
          ) : (
            masters.map((m) => (
              <Link key={m.id} href={`/resume/${m.id}`} className="card entry-row">
                <span className="tag tag-accent">Master</span>
                <strong>{m.title}</strong>
                <span className="entry-meta">{m.content ? 'Read into sections' : 'Plain text only'}</span>
              </Link>
            ))
          )}
        </section>

        {byJob.length > 0 && (
          <section className="stack">
            <h2 className="section-title">
              Job folders <span className="count tnum">{byJob.filter((g) => g.job).length}</span>
            </h2>
            <p className="hint">Each job you tailor for gets a folder with its résumés and cover letter. Open one to edit.</p>
            <div className="folder-grid">
              {byJob.map((g) =>
                g.job ? (
                  <Link key={g.job.id} href={folderHref(g.job.id)} className="card folder-tile">
                    <strong>{folderName(titleOf.get(g.copies[0].parent_id ?? ''), g.job.company)}</strong>
                    <span className="entry-meta">
                      {g.job.role} · {g.copies.length} {g.copies.length === 1 ? 'résumé' : 'résumés'}
                    </span>
                  </Link>
                ) : (
                  g.copies.map((c) => (
                    <Link key={c.id} href={`/resume/${c.id}`} className="card folder-tile">
                      <strong>{c.title}</strong>
                      <span className="entry-meta">Job deleted</span>
                    </Link>
                  ))
                ),
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
