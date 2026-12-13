'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Elapsed from './Elapsed';
import type { BuildAnswersInput } from '@/lib/build-answers';
import { splitIntoBullets } from '@/lib/garage';
import { renderResumeBody } from '@/lib/render-resume';
import type { Resume } from '@/lib/resume-schema';
import { DOCUMENT_CSS } from '@/styles/document';

type Role = { title: string; company: string; start: string; end: string; did: string };
type Edu = { degree: string; school: string; year: string };

const blankRole: Role = { title: '', company: '', start: '', end: '', did: '' };
const blankEdu: Edu = { degree: '', school: '', year: '' };
const STEPS = ['About you', 'Experience', 'Education and skills'];

function Field({
  label,
  value,
  onChange,
  hint,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  multiline?: boolean;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={5} />
      ) : (
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/**
 * The résumé as the answers stand, redrawn on every keystroke. Bullets are the
 * person's words split by line or sentence: exactly what "Use my words" saves.
 * Empty fields show what goes there, in brackets, so the shape is clear from the start.
 */
function preview(about: Record<string, string>, roles: Role[], education: Edu[], skills: string): Resume {
  const t = (v: string, fallback: string) => v.trim() || fallback;
  return {
    name: t(about.name, '[Your name]'),
    ...(about.targetTitle.trim() ? { targetTitle: about.targetTitle.trim() } : {}),
    contact: {
      location: about.location.trim() || undefined,
      phone: about.phone.trim() || undefined,
      email: about.email.trim() || undefined,
      linkedin: about.linkedin.trim() || undefined,
    },
    summary: '',
    skills: skills.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean),
    experience: roles.map((r) => {
      const bullets = splitIntoBullets(r.did);
      return {
        title: t(r.title, '[Job title]'),
        company: t(r.company, '[Company]'),
        start: r.start.trim(),
        end: r.end.trim(),
        bullets: bullets.length ? bullets : ['[What you did there]'],
      };
    }),
    education: education.map((e) => ({ degree: t(e.degree, '[Qualification]'), school: t(e.school, '[School]'), year: e.year.trim() || undefined })),
  };
}

export default function BuildForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [about, setAbout] = useState({ name: '', targetTitle: '', email: '', phone: '', location: '', linkedin: '' });
  const [roles, setRoles] = useState<Role[]>([{ ...blankRole }]);
  const [education, setEducation] = useState<Edu[]>([]);
  const [skills, setSkills] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRole = (i: number, patch: Partial<Role>) =>
    setRoles((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setEdu = (i: number, patch: Partial<Edu>) =>
    setEducation((es) => es.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  const stepOk = [
    about.name.trim().length > 0,
    roles.length > 0 && roles.every((r) => r.title.trim() && r.company.trim() && r.did.trim().length >= 10),
    education.every((e) => e.degree.trim() && e.school.trim()),
  ];

  const html = useMemo(() => renderResumeBody(preview(about, roles, education, skills)), [about, roles, education, skills]);

  async function submit(plain = false) {
    setBusy(true);
    setError(null);
    const body: BuildAnswersInput & { plain: boolean } = { ...about, roles, education, skills, plain };
    try {
      const res = await fetch('/api/profile/build', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong.');
      router.push(`/resume/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <div className="build-split">
    <div className="stack card-gap">
      <p className="notice tnum">
        Step {step + 1} of {STEPS.length} · {STEPS[step]}
      </p>

      {step === 0 && (
        <>
          <Field label="Your name" value={about.name} onChange={(name) => setAbout({ ...about, name })} />
          <Field
            label="The job title you are aiming for"
            value={about.targetTitle}
            onChange={(targetTitle) => setAbout({ ...about, targetTitle })}
            hint="Optional."
          />
          <Field label="Email" value={about.email} onChange={(email) => setAbout({ ...about, email })} />
          <Field label="Phone" value={about.phone} onChange={(phone) => setAbout({ ...about, phone })} />
          <Field label="Town or city" value={about.location} onChange={(location) => setAbout({ ...about, location })} />
          <Field label="LinkedIn URL" value={about.linkedin} onChange={(linkedin) => setAbout({ ...about, linkedin })} hint="Optional." />
        </>
      )}

      {step === 1 && (
        <>
          <p className="notice">
            Most recent first. Include part-time work, volunteering or placements. Write what you did
            the way you would say it out loud; it gets tidied into bullets, and nothing is added.
          </p>
          {roles.map((r, i) => (
            <div key={i} className="card card-body">
              <Field label="Job title" value={r.title} onChange={(title) => setRole(i, { title })} />
              <Field label="Company or organisation" value={r.company} onChange={(company) => setRole(i, { company })} />
              <div className="form-pair">
                <Field label="Started" value={r.start} onChange={(start) => setRole(i, { start })} hint="e.g. Mar 2022" />
                <Field label="Finished" value={r.end} onChange={(end) => setRole(i, { end })} hint="or Present" />
              </div>
              <Field
                label="What did you do there?"
                value={r.did}
                onChange={(did) => setRole(i, { did })}
                hint="Your own words are fine. Include any numbers you know: how many, how much, how often."
                multiline
              />
              {roles.length > 1 && (
                <button type="button" className="btn self-start" onClick={() => setRoles(roles.filter((_, j) => j !== i))}>
                  Remove this role
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn self-start" onClick={() => setRoles([...roles, { ...blankRole }])}>
            Add another role
          </button>
        </>
      )}

      {step === 2 && (
        <>
          {education.map((e, i) => (
            <div key={i} className="card card-body">
              <Field label="Qualification" value={e.degree} onChange={(degree) => setEdu(i, { degree })} />
              <Field label="School, college or university" value={e.school} onChange={(school) => setEdu(i, { school })} />
              <Field label="Year" value={e.year} onChange={(year) => setEdu(i, { year })} hint="Optional." />
              <button type="button" className="btn self-start" onClick={() => setEducation(education.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
          ))}
          <button type="button" className="btn self-start" onClick={() => setEducation([...education, { ...blankEdu }])}>
            Add education
          </button>
          <Field
            label="Skills and tools"
            value={skills}
            onChange={setSkills}
            hint="Separate with commas. Only ones you could talk about in an interview."
          />
        </>
      )}

      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}

      <div className="form-actions">
        {step > 0 && (
          <button type="button" className="btn" disabled={busy} onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn btn-primary" disabled={!stepOk[step]} onClick={() => setStep(step + 1)}>
            Next
          </button>
        ) : (
          <>
          <button
            type="button"
            className="btn"
            disabled={busy || !stepOk.every(Boolean)}
            onClick={() => submit(true)}
            title="Saves the preview as it is, with no AI. You can edit and polish it next."
          >
            Use my words as they are
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !stepOk.every(Boolean)} onClick={() => submit()}>
            {busy ? (
              <>
                Writing your résumé… about half a minute
                <Elapsed />
              </>
            ) : (
              'Write my résumé'
            )}
          </button>
          </>
        )}
      </div>
    </div>

    <aside className="build-preview" aria-label="Live preview">
      <p className="hint">Live preview. &ldquo;Write my résumé&rdquo; tidies your words into bullets; &ldquo;Use my words&rdquo; keeps them as shown.</p>
      <div className="paper">
        <style>{DOCUMENT_CSS}</style>
        {/* renderResumeBody escapes every field */}
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </aside>
    </div>
  );
}
