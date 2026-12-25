import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentSid } from '@/lib/auth';
import { ensureSchema, sql, type ResumeRow } from '@/lib/db';
import { ResumeSchema } from '@/lib/resume-schema';
import EditableResume from '@/components/EditableResume';
import AssistantPanel from '@/components/AssistantPanel';
import AddSomethingElse from '@/components/AddSomethingElse';
import ResumeAgent from '@/components/ResumeAgent';
import { suggestPages } from '@/lib/resume-agent';
import PrintButton from '@/components/PrintButton';
import ConfirmButton from '@/components/ConfirmButton';
import PageBar from '@/components/PageBar';
import AiNotice from '@/components/AiNotice';
import GenericPhrases from '@/components/GenericPhrases';
import { resumeParts } from '@/lib/generic-phrases';
import TailoringAuditPanel from '@/components/TailoringAudit';
import { readNote } from '@/lib/resume-edit';
import { countMarkers } from '@/lib/metric-schema';
import { resumeChecklist } from '@/lib/garage';
import { folderHref, folderName } from '@/lib/resume-groups';

export const dynamic = 'force-dynamic';

export default async function ResumePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ filled?: string; left?: string; error?: string; add?: string }>;
}) {
  const { id } = await params;
  const { filled, left, error, add } = await searchParams;
  const sid = await currentSid();
  if (!sid) return null;

  await ensureSchema();
  const rows = (await sql()`
    SELECT id, title, source_text, content, parent_id, job_id, created_at, updated_at
    FROM resumes WHERE id = ${id} AND sid = ${sid}`) as unknown as ResumeRow[];

  const row = rows[0];
  if (!row) notFound();

  const parsed = ResumeSchema.safeParse(row.content);
  const resume = parsed.success ? parsed.data : null;
  const isTailored = Boolean(row.parent_id);
  const markers = resume ? countMarkers(resume) : 0;
  const { note, audit } = isTailored ? readNote(row.source_text) : { note: '', audit: null };

  // A tailored copy is checked against its posting, so the posting's own words are not flagged.
  const job = row.job_id
    ? ((await sql()`SELECT description, company, role FROM jobs WHERE id = ${row.job_id} AND sid = ${sid}`) as unknown as {
        description: string;
        company: string;
        role: string;
      }[])[0]
    : undefined;
  const posting = job?.description;
  // A master's assistant can aim at one of the person's saved jobs.
  const savedJobs = row.job_id
    ? []
    : ((await sql()`SELECT id, company, role FROM jobs WHERE sid = ${sid} ORDER BY created_at DESC LIMIT 30`) as unknown as {
        id: string;
        company: string;
        role: string;
      }[]);
  // A tailored copy lives in its job's folder, "<master>_<company>".
  const masterTitle = isTailored
    ? ((await sql()`SELECT title FROM resumes WHERE id = ${row.parent_id} AND sid = ${sid}`) as unknown as { title: string }[])[0]?.title
    : undefined;
  const folder = row.job_id && job ? { href: folderHref(row.job_id), label: folderName(masterTitle, job.company) } : null;

  // For the review panel: the structured version reads better than raw text. Empty
  // fields are dropped, or the review critiques "an empty array" the reader never sees.
  const forReview = resume
    ? JSON.stringify(resume, (_k, v) => ((Array.isArray(v) && v.length === 0) || v === '' ? undefined : v), 2)
    : (row.source_text ?? '');

  return (
    <>
      <PageBar
        crumbs={
          isTailored
            ? [{ href: '/resumes', label: 'Résumés' }, folder ?? { href: `/resume/${row.parent_id}`, label: 'Master' }, { label: row.title }]
            : [{ href: '/resumes', label: 'Résumés' }, { label: row.title }]
        }
      >
        {isTailored && <Link href="/jobs" className="btn">All jobs</Link>}
        <Link href="/ats-check" className="btn">
          Check what an ATS sees
        </Link>
        {resume && (
          <a href={`/api/resumes/${row.id}/docx`} className="btn">
            Download Word
          </a>
        )}
        <PrintButton fileName={resume ? `${resume.name} résumé` : row.title} />
        {isTailored && (
          <ConfirmButton
            action={`/api/resumes/${row.id}`}
            label="Delete this copy"
            confirm="Delete this tailored copy? Your master résumé and the job stay, so you can tailor again."
          />
        )}
        {markers > 0 && (
          <Link href={`/resume/${row.id}/metrics`} className="btn btn-primary">
            Fill in {markers} {markers === 1 ? 'number' : 'numbers'}
          </Link>
        )}
      </PageBar>

      <main className="canvas-split resume-split">
        <div id="printable">
          {resume ? (
            <div className="paper">
              <EditableResume id={row.id} initial={resume} version={new Date(row.updated_at).toISOString()} flags={audit?.unsupportedNumbers ?? []} openAdd={add === '1'} />
            </div>
          ) : (
            <article className="paper resume-plain">
              {row.source_text}
            </article>
          )}
        </div>

        <div className="stack">
          {isTailored && <AiNotice />}

          {error && (
            <p role="alert" className="notice notice-error">
              {error}
            </p>
          )}

          {filled && (
            <p className="notice notice-ok">
              Filled in {filled} {Number(filled) === 1 ? 'number' : 'numbers'} from what you told
              us.{' '}
              {Number(left) > 0
                ? `${left} still missing — you can come back to them.`
                : 'Nothing is missing now.'}
            </p>
          )}

          {markers > 0 && (
            <div className="card">
              <div className="card-head">
                <h2 className="tnum">
                  {markers} {markers === 1 ? 'bullet is' : 'bullets are'} missing a number
                </h2>
              </div>
              <div className="card-body">
                <p className="muted">
                  Nothing was invented to fill these, which is why they have holes. A bullet
                  without a number reads as a claim rather than a result — but a made-up number
                  is worse, so we asked instead of guessing.
                </p>
                <Link href={`/resume/${row.id}/metrics`} className="btn btn-primary self-start">
                  Tell us the numbers
                </Link>
              </div>
            </div>
          )}

          {resume && (
            <ResumeAgent
              id={row.id}
              suggested={suggestPages(resume)}
              hasJob={Boolean(job)}
              jobLabel={job ? `${job.role} at ${job.company}` : undefined}
              savedJobs={savedJobs.map((j) => ({ id: j.id, label: `${j.role} at ${j.company}` }))}
            />
          )}

          {resume && !isTailored && <Checklist items={resumeChecklist(resume)} />}

          {resume && <AddSomethingElse id={row.id} />}

          {resume && <GenericPhrases parts={resumeParts(resume)} posting={posting} />}

          {!resume && (
            <p className="notice">
              This one could not be read into sections, so it is shown as plain text. The
              review still works; the formatted document and PDF export need the structured
              version.
            </p>
          )}
          {audit && <TailoringAuditPanel audit={audit} />}
          {note && (
            <div className="card">
              <div className="card-head">
                <h2>What it says it changed</h2>
              </div>
              <div className="card-body">
                <p className="pre-wrap">{note}</p>
                <p className="notice">
                  Your master résumé is untouched. This is a separate copy for this job.
                </p>
              </div>
            </div>
          )}
          <AssistantPanel resumeText={forReview} resume={resume} flagged={audit?.unsupportedNumbers ?? []} />
        </div>
      </main>
    </>
  );
}

/** What a complete résumé has. Recomputed after every save, so ticks appear as you edit. */
function Checklist({ items }: { items: { label: string; done: boolean }[] }) {
  const done = items.filter((x) => x.done).length;
  return (
    <div className="card">
      <div className="card-head">
        <h2 className="tnum">
          Checklist {done} of {items.length}
        </h2>
      </div>
      <div className="card-body">
        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
          <span style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
        </div>
        <ul className="checklist">
          {items.map((x) => (
            <li key={x.label} className={x.done ? 'done' : undefined}>
              <span aria-hidden="true">{x.done ? '✓' : '○'}</span> {x.label}
              <span className="sr-only">{x.done ? ' (done)' : ' (to do)'}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
