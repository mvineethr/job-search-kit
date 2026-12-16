import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentSid } from '@/lib/auth';
import { ensureSchema, sql, type JobRow, type ResumeRow } from '@/lib/db';
import { folderName } from '@/lib/resume-groups';
import PageBar from '@/components/PageBar';
import GenerateButton from '@/components/GenerateButton';

export const dynamic = 'force-dynamic';

/** One job's folder: its tailored résumés and cover letter, named "<master>_<company>". */
export default async function JobFolderPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const sid = await currentSid();
  if (!sid) return null;

  await ensureSchema();
  const q = sql();
  const job = ((await q`
    SELECT id, company, role FROM jobs WHERE id = ${jobId} AND sid = ${sid}`) as unknown as JobRow[])[0];
  if (!job) notFound();

  const copies = (await q`
    SELECT c.id, c.title, c.updated_at, m.title AS master_title
    FROM resumes c LEFT JOIN resumes m ON m.id = c.parent_id AND m.sid = ${sid}
    WHERE c.sid = ${sid} AND c.job_id = ${jobId} AND c.parent_id IS NOT NULL
    ORDER BY c.updated_at DESC`) as unknown as (Pick<ResumeRow, 'id' | 'title' | 'updated_at'> & { master_title: string | null })[];
  const letters = (await q`
    SELECT id, created_at FROM letters WHERE sid = ${sid} AND job_id = ${jobId} AND kind = 'cover'
    ORDER BY created_at DESC`) as unknown as { id: string; created_at: string }[];
  const master = ((await q`
    SELECT id, title FROM resumes WHERE sid = ${sid} AND parent_id IS NULL
    ORDER BY updated_at DESC LIMIT 1`) as unknown as Pick<ResumeRow, 'id' | 'title'>[])[0];

  const name = folderName(copies[0]?.master_title ?? master?.title, job.company);
  const day = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <>
      <PageBar crumbs={[{ href: '/resumes', label: 'Résumés' }, { label: name }]}>
        <Link href={`/jobs/${job.id}`} className="btn">Open the job</Link>
      </PageBar>
      <div className="wrap resumes">
        <div className="page-head">
          <h1>{name}</h1>
          <p className="sub">
            Everything made for {job.role} at {job.company}. Open a résumé to edit it; your master stays as it is.
          </p>
        </div>

        <section className="stack">
          <h2 className="section-title">Tailored résumés <span className="count tnum">{copies.length}</span></h2>
          {copies.length === 0 ? (
            master ? (
              <div className="row">
                <p className="notice">No tailored résumé for this job yet.</p>
                <GenerateButton action="/api/tailor" jobId={job.id} resumeId={master.id} label="Tailor my résumé" busyLabel="Tailoring… about a minute" />
              </div>
            ) : (
              <p className="notice">No master yet. <Link href="/review">Add your résumé</Link> first.</p>
            )
          ) : (
            copies.map((c) => (
              <Link key={c.id} href={`/resume/${c.id}`} className="card entry-row">
                <span className="tag">Tailored</span>
                <strong>{c.title}</strong>
                <span className="entry-meta">Edited {day(c.updated_at)}</span>
              </Link>
            ))
          )}
        </section>

        {letters.length > 0 && (
          <section className="stack">
            <h2 className="section-title">Cover letters <span className="count tnum">{letters.length}</span></h2>
            {letters.map((l) => (
              <Link key={l.id} href={`/letter/${l.id}`} className="card entry-row">
                <span className="tag">Letter</span>
                <strong>Cover letter · {job.company}</strong>
                <span className="entry-meta">{day(l.created_at)}</span>
              </Link>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
