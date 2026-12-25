'use client';

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { DESIGNS, extraGroups, resumeClass, type Design, type Entry, type Resume, type Role } from '@/lib/resume-schema';
import { moveBullet } from '@/lib/resume-edit';
import { APPLY_EVENT, applyFixes, type ApplyRequest } from '@/lib/review-fixes';
import { EDIT_EVENT, type EditRequest } from '@/lib/resume-addition';
import { DOCUMENT_CSS } from '@/styles/document';
import { bulletTips, moveRole, newRole, splitIntoBullets } from '@/lib/garage';
import EditableText from './EditableText';
import MarkedText from './MarkedText';

type Education = Resume['education'][number];
type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'error'; message: string };

const replaceAt = <T,>(xs: T[], i: number, v: T) => xs.map((x, j) => (j === i ? v : x));
const removeAt = <T,>(xs: T[], i: number) => xs.filter((_, j) => j !== i);
const confirmRemove = (what: string) => window.confirm(`Delete this ${what}?`);

/** A small edit control. Hidden in print, so the PDF matches the export. */
function Ctl({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="edit-ctl edit-only" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/** "+ Add …" that becomes an empty field; an empty commit adds nothing. */
function AddText({ label, multiline, onAdd }: { label: string; multiline?: boolean; onAdd: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) return <Ctl label={label} onClick={() => setOpen(true)}>+ {label}</Ctl>;
  return (
    <EditableText
      value=""
      label={label}
      multiline={multiline}
      startEditing
      onCommit={(v) => {
        setOpen(false);
        if (v) onAdd(v);
      }}
      onCancel={() => setOpen(false)}
    />
  );
}

type Draft = { title: string; company: string; location: string; start: string; end: string; did: string };
const emptyDraft: Draft = { title: '', company: '', location: '', start: '', end: '', did: '' };

/**
 * Adds a role from the person's own description. "Use my words" splits it into
 * bullets as written; "Tidy into bullets" asks the model, whose bullets the server
 * has already checked against the description. Either way the person sees and can
 * change every bullet before the role goes in.
 */
function AddExperience({
  skills,
  startOpen,
  onAdd,
}: {
  skills: string[];
  startOpen: boolean;
  onAdd: (role: Role, atTop: boolean, newSkills: string[]) => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [f, setF] = useState<Draft>(emptyDraft);
  const [bullets, setBullets] = useState<string[] | null>(null);
  const [found, setFound] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [atTop, setAtTop] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (startOpen) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [startOpen]);

  if (!open) {
    return (
      <button type="button" className="btn btn-primary edit-only garage-add" onClick={() => setOpen(true)}>
        + Add experience
      </button>
    );
  }

  const basics = Boolean(f.title.trim() && f.company.trim());
  const reset = () => {
    setF(emptyDraft);
    setBullets(null);
    setFound([]);
    setPicked([]);
    setNote(null);
    setOpen(false);
  };
  const field = (k: keyof Draft, label: string, hint?: string) => (
    <label className="edit-form-row">
      {label}
      <input className="edit-field" value={f[k]} placeholder={hint} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );

  async function tidy() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/garage/experience', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: f.title, company: f.company, end: f.end, did: f.did, skills }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok !== true) throw new Error(data.error ?? 'That did not go through. Try again.');
      setBullets(data.bullets);
      const s: string[] = data.skills ?? [];
      setFound(s);
      setPicked(s);
      if (data.dropped > 0) setNote(`${data.dropped} suggested ${data.dropped === 1 ? 'bullet was' : 'bullets were'} left out because ${data.dropped === 1 ? 'it' : 'they'} claimed something you did not write.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const ready = basics && bullets !== null && bullets.some((b) => b.trim());
  return (
    <div className="garage-panel edit-only" ref={ref}>
      <h3>Add experience</h3>
      <div className="garage-grid">
        {field('title', 'Job title')}
        {field('company', 'Company or organisation')}
        {field('start', 'Started', 'Mar 2024')}
        {field('end', 'Finished', 'or Present')}
        {field('location', 'Location (optional)')}
      </div>
      <label className="edit-form-row">
        What did you do there?
        <textarea
          className="edit-field"
          rows={4}
          value={f.did}
          placeholder="Your own words are fine. One thing per line works best. Include numbers you know: how many, how much, how often."
          onChange={(e) => setF({ ...f, did: e.target.value })}
        />
      </label>
      <div className="garage-actions">
        <button type="button" className="btn btn-primary" disabled={!basics || f.did.trim().length < 10 || busy} onClick={tidy}>
          {busy ? 'Writing bullets…' : 'Tidy into bullets'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!basics || !f.did.trim() || busy}
          onClick={() => {
            setBullets(splitIntoBullets(f.did));
            setFound([]);
            setPicked([]);
            setNote(null);
          }}
        >
          Use my words
        </button>
        <button type="button" className="btn" onClick={reset}>
          Cancel
        </button>
      </div>
      {note && <p className="hint">{note}</p>}

      {bullets && (
        <div className="garage-preview">
          <p className="hint">Check each bullet. Nothing is added until you press Add to résumé.</p>
          <ul>
            {bullets.map((b, i) => (
              <li key={i}>
                <textarea
                  className="edit-field"
                  aria-label={`New bullet ${i + 1}`}
                  rows={Math.max(1, Math.ceil(b.length / 70))}
                  value={b}
                  onChange={(e) => setBullets(bullets.map((x, j) => (j === i ? e.target.value : x)))}
                />
                <Ctl label={`Remove new bullet ${i + 1}`} onClick={() => setBullets(bullets.filter((_, j) => j !== i))}>
                  ×
                </Ctl>
              </li>
            ))}
          </ul>
          <Ctl label="Add a bullet" onClick={() => setBullets([...bullets, ''])}>
            + Bullet
          </Ctl>
          {found.length > 0 && (
            <fieldset className="garage-skills">
              <legend className="hint">Skills you named. Add them to your Skills line?</legend>
              {found.map((s) => (
                <label key={s} className="chip">
                  <input
                    type="checkbox"
                    checked={picked.includes(s)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, s] : picked.filter((x) => x !== s))}
                  />
                  {s}
                </label>
              ))}
            </fieldset>
          )}
          <label className="chip">
            <input type="checkbox" checked={atTop} onChange={(e) => setAtTop(e.target.checked)} />
            Put it first (most recent)
          </label>
          <div className="garage-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ready}
              onClick={() => {
                onAdd(newRole(f, bullets), atTop, picked);
                reset();
              }}
            >
              Add to résumé
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AddEducation({ onAdd }: { onAdd: (e: Education) => void }) {
  const empty = { degree: '', school: '', year: '' };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  if (!open) return <Ctl label="Add education" onClick={() => setOpen(true)}>+ Add education</Ctl>;
  const ready = Boolean(f.degree.trim() && f.school.trim());
  const field = (k: keyof typeof empty, label: string) => (
    <label className="edit-form-row">
      {label}
      <input className="edit-field" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="edit-form edit-only">
      {field('degree', 'Degree')}
      {field('school', 'School')}
      {field('year', 'Year')}
      <div>
        <button
          type="button"
          className="edit-ctl"
          disabled={!ready}
          onClick={() => {
            onAdd({ degree: f.degree.trim(), school: f.school.trim(), ...(f.year.trim() ? { year: f.year.trim() } : {}) });
            setF(empty);
            setOpen(false);
          }}
        >
          Add education
        </button>
        <button type="button" className="edit-ctl" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The résumé as it prints, editable in place. Shares DOCUMENT_CSS with the export
 * renderer so what is on screen is what prints. Every change sends the whole
 * résumé; the server validates it. Saves run one at a time, and only the latest
 * waiting one is sent.
 */
export default function EditableResume({
  id,
  initial,
  version,
  flags: initialFlags,
  openAdd = false,
}: {
  id: string;
  initial: Resume;
  /** updated_at the page was rendered from; each save must match it, so a stale tab can't overwrite. */
  version?: string;
  flags: string[];
  openAdd?: boolean;
}) {
  const router = useRouter();
  const [resume, setResume] = useState(initial);
  const [flags, setFlags] = useState(initialFlags);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const inFlight = useRef(false);
  const queued = useRef<Resume | null>(null);
  const base = useRef(version);

  async function save(next: Resume) {
    if (inFlight.current) {
      queued.current = next;
      return;
    }
    inFlight.current = true;
    setStatus({ kind: 'saving' });
    try {
      const res = await fetch(`/api/resumes/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: next, base: base.current }),
      });
      const data = await res.json().catch(() => ({}));
      if (!(res.ok && data.ok === true)) {
        // a proxy redirect to /agree or /login answers 200 HTML, so ok alone isn't proof of a save
        setStatus({ kind: 'error', message: data.error ?? (res.redirected ? 'Sign in again to save.' : "That change couldn't be saved.") });
      } else {
        base.current = data.updatedAt;
        setFlags(data.unsupportedNumbers ?? []);
        setStatus({ kind: 'saved' });
        router.refresh(); // side panels (missing numbers, filler phrases) read the saved text
      }
    } catch {
      setStatus({ kind: 'error', message: "Couldn't reach the server." });
    } finally {
      inFlight.current = false;
      const waiting = queued.current;
      queued.current = null;
      if (waiting) void save(waiting);
    }
  }

  // Undo history: whole résumés, newest last. Each undo or redo is saved like any edit.
  const past = useRef<Resume[]>([]);
  const future = useRef<Resume[]>([]);
  const [, bump] = useState(0);

  function change(next: Resume) {
    past.current = [...past.current.slice(-49), resume];
    future.current = [];
    setResume(next);
    void save(next);
  }

  function step(back: boolean) {
    const from = back ? past : future;
    const to = back ? future : past;
    const target = from.current.at(-1);
    if (!target) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, resume];
    setResume(target);
    bump((n) => n + 1);
    void save(target);
  }

  // Ctrl/Cmd+Z outside a text box; inside one the browser's own undo still works.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y')) return;
      e.preventDefault();
      step(!(e.shiftKey || k === 'y'));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Drag to reorder: bullets within their role, and whole roles.
  type Drag = { kind: 'bullet'; role: number; index: number } | { kind: 'role'; index: number };
  const drag = useRef<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dragProps = (d: Drag, key: string) => ({
    onDragOver: (e: DragEvent) => {
      const cur = drag.current;
      if (!cur || cur.kind !== d.kind || (cur.kind === 'bullet' && d.kind === 'bullet' && cur.role !== d.role)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      const cur = drag.current;
      drag.current = null;
      setOver(null);
      if (!cur || cur.kind !== d.kind) return;
      e.preventDefault();
      e.stopPropagation();
      if (cur.kind === 'role') change(moveRole(resume, cur.index, d.index));
      else if (d.kind === 'bullet' && cur.role === d.role) change(moveBullet(resume, d.role, cur.index, d.index));
    },
  });
  const handle = (d: Drag, label: string) => (
    <span
      className="drag-handle edit-only"
      draggable
      title={`Drag to move ${label}`}
      aria-hidden="true"
      onDragStart={(e) => {
        drag.current = d;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', label);
      }}
      onDragEnd={() => {
        drag.current = null;
        setOver(null);
      }}
    >
      ⠿
    </span>
  );

  // One bullet at a time can have its coach open: tips from code, rewrites from the model.
  type Coach = { role: number; bullet: string; state: 'idle' | 'loading' | 'ready' | 'error'; options: string[]; message?: string };
  const [coach, setCoach] = useState<Coach | null>(null);

  async function suggest(role: number, bullet: string) {
    setCoach({ role, bullet, state: 'loading', options: [] });
    try {
      const res = await fetch('/api/garage/rewrite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, resume, role, bullet }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok !== true) throw new Error(data.error ?? (res.redirected ? 'Sign in again.' : 'No suggestions this time.'));
      setCoach((c) =>
        c && c.bullet === bullet
          ? {
              ...c,
              state: 'ready',
              options: data.options,
              message: data.options.length
                ? undefined
                : 'Every suggestion added something your bullet does not say, so none are shown. Try again, or edit it yourself.',
            }
          : c,
      );
    } catch (err) {
      setCoach((c) => (c && c.bullet === bullet ? { ...c, state: 'error', options: [], message: err instanceof Error ? err.message : 'Try again.' } : c));
    }
  }

  // Fixes applied from the review panel go through the same state and save queue as typing.
  useEffect(() => {
    function onApply(e: Event) {
      const { fixes, done } = (e as CustomEvent<ApplyRequest>).detail;
      const r = applyFixes(resume, fixes);
      if (r.applied.some(Boolean)) change(r.resume);
      done(r.applied);
    }
    window.addEventListener(APPLY_EVENT, onApply);
    return () => window.removeEventListener(APPLY_EVENT, onApply);
  });

  // Additions from the "Add something else" panel: same state, undo and save queue.
  useEffect(() => {
    function onEdit(e: Event) {
      const { edit, done } = (e as CustomEvent<EditRequest>).detail;
      const next = edit(resume);
      if (next !== resume) change(next); // an unchanged résumé is a read, not an edit
      done();
    }
    window.addEventListener(EDIT_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_EVENT, onEdit);
  });

  const setRole = (i: number, patch: Partial<Role>) =>
    change({ ...resume, experience: replaceAt(resume.experience, i, { ...resume.experience[i], ...patch }) });
  const marked = (t: string) => <MarkedText text={t} numbers={flags} />;

  const c = resume.contact;
  const contactFields = [
    ['location', 'Location'],
    ['phone', 'Phone'],
    ['email', 'Email'],
    ['linkedin', 'LinkedIn'],
  ] as const;
  const firstFilled = contactFields.findIndex(([k]) => c[k]);
  const certs = resume.certifications ?? [];

  const skillsSection = (
        <section id="sec-skills" className={resume.skills.length ? undefined : 'edit-only'}>
          <h2>Skills</h2>
          <p>
            {resume.skills.map((s, i) => (
              <span key={i}>
                {i > 0 && ', '}
                <EditableText
                  value={s}
                  label={`Skill ${i + 1}`}
                  onCommit={(v) => change({ ...resume, skills: replaceAt(resume.skills, i, v) })}
                />
                <Ctl label={`Remove skill ${s}`} onClick={() => change({ ...resume, skills: removeAt(resume.skills, i) })}>
                  ×
                </Ctl>
              </span>
            ))}
            <AddText label="Add a skill" onAdd={(v) => change({ ...resume, skills: [...resume.skills, v] })} />
          </p>
          {resume.workingKnowledge && resume.workingKnowledge.length > 0 && (
            <p>
              Working knowledge:{' '}
              {resume.workingKnowledge.map((s, i, all) => (
                <span key={i}>
                  {i > 0 && ', '}
                  {s}
                  <Ctl
                    label={`Remove ${s} from working knowledge`}
                    onClick={() => change({ ...resume, workingKnowledge: removeAt(all, i) })}
                  >
                    ×
                  </Ctl>
                </span>
              ))}
            </p>
          )}
        </section>
  );
  const experienceSection = (
        <section id="sec-experience" className={resume.experience.length ? undefined : 'edit-only'}>
          <h2>Experience</h2>
          {resume.experience.map((role, i) => (
            <div className={over === `r${i}` ? 'role drop-target' : 'role'} key={i} {...dragProps({ kind: 'role', index: i }, `r${i}`)}>
              <div className="role-line">
                <span className="role-title">
                  {handle({ kind: 'role', index: i }, `${role.title} at ${role.company}`)}
                  <EditableText value={role.title} label={`Role ${i + 1} title`} onCommit={(v) => setRole(i, { title: v })} />
                </span>
                <span className="role-meta">
                  <EditableText
                    value={role.start}
                    label={`Role ${i + 1} start date`}
                    placeholder="+ Start"
                    onCommit={(v) => setRole(i, { start: v })}
                  />
                  {role.start && role.end ? ' – ' : ' '}
                  <EditableText
                    value={role.end}
                    label={`Role ${i + 1} end date`}
                    placeholder="+ End"
                    onCommit={(v) => setRole(i, { end: v })}
                  />
                </span>
              </div>
              <div className="role-line">
                <span className="company">
                  <EditableText value={role.company} label={`Role ${i + 1} company`} onCommit={(v) => setRole(i, { company: v })} />
                </span>
                <span className="role-meta">
                  <EditableText
                    value={role.location ?? ''}
                    label={`Role ${i + 1} location`}
                    placeholder="+ Location"
                    onCommit={(v) => setRole(i, { location: v })}
                  />
                </span>
              </div>
              <ul>
                {role.bullets.map((b, j) => {
                  const tips = bulletTips(b);
                  const open = coach?.role === i && coach.bullet === b;
                  return (
                  <li key={j} className={over === `b${i}-${j}` ? 'drop-target' : undefined} {...dragProps({ kind: 'bullet', role: i, index: j }, `b${i}-${j}`)}>
                    {handle({ kind: 'bullet', role: i, index: j }, `bullet ${j + 1}`)}
                    <EditableText
                      multiline
                      value={b}
                      label={`Bullet ${j + 1}, ${role.title} at ${role.company}`}
                      render={marked}
                      onCommit={(v) => setRole(i, { bullets: replaceAt(role.bullets, j, v) })}
                    />
                    <Ctl label="Move bullet up" disabled={j === 0} onClick={() => change(moveBullet(resume, i, j, j - 1))}>
                      ↑
                    </Ctl>
                    <Ctl
                      label="Move bullet down"
                      disabled={j === role.bullets.length - 1}
                      onClick={() => change(moveBullet(resume, i, j, j + 1))}
                    >
                      ↓
                    </Ctl>
                    <Ctl
                      label="Delete bullet"
                      disabled={role.bullets.length === 1}
                      onClick={() => confirmRemove('bullet') && setRole(i, { bullets: removeAt(role.bullets, j) })}
                    >
                      ×
                    </Ctl>
                    <button
                      type="button"
                      className={tips.length ? 'edit-ctl coach-btn has-tips' : 'edit-ctl coach-btn'}
                      aria-expanded={open}
                      title={tips.length ? tips.join(' ') : 'Suggest better wording'}
                      onClick={() => setCoach(open ? null : { role: i, bullet: b, state: 'idle', options: [] })}
                    >
                      {tips.length ? `${tips.length} ${tips.length === 1 ? 'tip' : 'tips'}` : 'Improve'}
                    </button>
                    {open && coach && (
                      <div className="coach edit-only" role="region" aria-label="Bullet coach">
                        {tips.length > 0 && (
                          <ul className="coach-tips">
                            {tips.map((t) => (
                              <li key={t}>{t}</li>
                            ))}
                          </ul>
                        )}
                        {coach.state === 'idle' && (
                          <button type="button" className="btn btn-primary" onClick={() => void suggest(i, b)}>
                            Suggest better wording
                          </button>
                        )}
                        {coach.state === 'loading' && <p className="hint">Writing options… about 15 seconds</p>}
                        {coach.options.map((o) => (
                          <div key={o} className="coach-option">
                            <span>{marked(o)}</span>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => {
                                setRole(i, { bullets: replaceAt(role.bullets, j, o) });
                                setCoach(null);
                              }}
                            >
                              Use this
                            </button>
                          </div>
                        ))}
                        {coach.message && <p className="hint">{coach.message}</p>}
                        {coach.state === 'ready' && coach.options.length > 0 && (
                          <p className="hint">Each option says only what your bullet says. Undo brings the old one back.</p>
                        )}
                        <button type="button" className="edit-ctl" onClick={() => setCoach(null)}>
                          Close
                        </button>
                      </div>
                    )}
                  </li>
                  );
                })}
                <li className="edit-only">
                  <AddText label="Add a bullet" multiline onAdd={(v) => setRole(i, { bullets: [...role.bullets, v] })} />
                </li>
              </ul>
              <Ctl label="Move role up" disabled={i === 0} onClick={() => change(moveRole(resume, i, i - 1))}>
                ↑ Role
              </Ctl>
              <Ctl
                label="Move role down"
                disabled={i === resume.experience.length - 1}
                onClick={() => change(moveRole(resume, i, i + 1))}
              >
                ↓ Role
              </Ctl>
              <Ctl
                label={`Delete role ${role.title} at ${role.company}`}
                disabled={resume.experience.length === 1}
                onClick={() => confirmRemove('role') && change({ ...resume, experience: removeAt(resume.experience, i) })}
              >
                Delete role
              </Ctl>
            </div>
          ))}
          <AddExperience
            skills={resume.skills}
            startOpen={openAdd}
            onAdd={(r, atTop, newSkills) =>
              change({
                ...resume,
                experience: atTop ? [r, ...resume.experience] : [...resume.experience, r],
                skills: [...resume.skills, ...newSkills],
              })
            }
          />
        </section>
  );
  const extrasSection = extraGroups(resume.extras).map((g) => (
      <section key={g.section} className="sec-extra">
        <h2>{g.section}</h2>
        {g.items.map(({ entry: e, index: k }) => {
          const all = resume.extras ?? [];
          const set = (patch: Partial<Entry>) => change({ ...resume, extras: replaceAt(all, k, { ...e, ...patch }) });
          return (
            <div className="role" key={k}>
              <div className="role-line">
                <span className="role-title">
                  <EditableText value={e.title} label={`${g.section} entry title`} onCommit={(v) => set({ title: v })} />
                </span>
                <span className="role-meta">
                  <EditableText value={e.start} label={`${e.title} start date`} placeholder="+ Start" onCommit={(v) => set({ start: v })} />
                  {e.start && e.end ? ' – ' : ' '}
                  <EditableText value={e.end} label={`${e.title} end date`} placeholder="+ End" onCommit={(v) => set({ end: v })} />
                </span>
              </div>
              <div className={e.org ? 'role-line' : 'role-line edit-only'}>
                <span className="company">
                  <EditableText value={e.org ?? ''} label={`${e.title} organisation or kind`} placeholder="+ Organisation" onCommit={(v) => set({ org: v })} />
                </span>
              </div>
              <ul>
                {e.bullets.map((b, j) => (
                  <li key={j}>
                    <EditableText
                      multiline
                      value={b}
                      label={`Bullet ${j + 1}, ${e.title}`}
                      render={marked}
                      onCommit={(v) => set({ bullets: replaceAt(e.bullets, j, v) })}
                    />
                    <Ctl
                      label="Delete bullet"
                      disabled={e.bullets.length === 1}
                      onClick={() => confirmRemove('bullet') && set({ bullets: removeAt(e.bullets, j) })}
                    >
                      ×
                    </Ctl>
                  </li>
                ))}
                <li className="edit-only">
                  <AddText label="Add a bullet" multiline onAdd={(v) => set({ bullets: [...e.bullets, v] })} />
                </li>
              </ul>
              <Ctl
                label={`Delete ${e.title}`}
                onClick={() => confirmRemove('entry') && change({ ...resume, extras: removeAt(all, k) })}
              >
                Delete entry
              </Ctl>
            </div>
          );
        })}
      </section>
    ));
  const educationSection = (
        <section id="sec-education" className={resume.education.length ? undefined : 'edit-only'}>
          <h2>Education</h2>
          {resume.education.map((e, i) => {
            const set = (patch: Partial<Education>) =>
              change({ ...resume, education: replaceAt(resume.education, i, { ...e, ...patch }) });
            return (
              <p key={i}>
                <strong>
                  <EditableText value={e.degree} label={`Degree ${i + 1}`} onCommit={(v) => set({ degree: v })} />
                </strong>
                {', '}
                <EditableText value={e.school} label={`School ${i + 1}`} onCommit={(v) => set({ school: v })} />
                <span className={e.year ? undefined : 'edit-only'}>
                  {', '}
                  <EditableText value={e.year ?? ''} label={`Year ${i + 1}`} placeholder="+ Year" onCommit={(v) => set({ year: v })} />
                </span>
                <Ctl
                  label={`Delete ${e.degree}`}
                  onClick={() => confirmRemove('education entry') && change({ ...resume, education: removeAt(resume.education, i) })}
                >
                  ×
                </Ctl>
              </p>
            );
          })}
          <AddEducation onAdd={(e) => change({ ...resume, education: [...resume.education, e] })} />
        </section>
  );

  return (
    <>
      <div className="edit-toolbar edit-only">
        <button type="button" className="edit-ctl" onClick={() => step(true)} disabled={past.current.length === 0} title="Undo (Ctrl+Z)">
          ↶ Undo
        </button>
        <button type="button" className="edit-ctl" onClick={() => step(false)} disabled={future.current.length === 0} title="Redo (Ctrl+Shift+Z)">
          ↷ Redo
        </button>
        <label className="edit-design">
          Design{' '}
          <select
            className="edit-ctl"
            value={resume.design ?? 'modern'}
            onChange={(e) => change({ ...resume, design: e.target.value as Design })}
          >
            {DESIGNS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      <p className="edit-status" aria-live="polite">
        {status.kind === 'idle' && 'Click any text to edit it. Drag ⠿ to reorder. Changes save when you click away.'}
        {status.kind === 'saving' && 'Saving…'}
        {status.kind === 'saved' && 'Saved'}
        {status.kind === 'error' && (
          <>
            {`Couldn't save: ${status.message}`}
            <button type="button" className="edit-ctl" onClick={() => void save(resume)}>
              Retry
            </button>
          </>
        )}
      </p>
      </div>

      <article className={resumeClass(resume)}>
        <style>{DOCUMENT_CSS}</style>
        <h1>
          <EditableText value={resume.name} label="Name" onCommit={(v) => change({ ...resume, name: v })} />
        </h1>
        <p className={resume.targetTitle ? 'target' : 'target edit-only'}>
          <EditableText
            value={resume.targetTitle ?? ''}
            label="Target title"
            placeholder="+ Target title"
            onCommit={(v) => change({ ...resume, targetTitle: v })}
          />
        </p>
        <p className="contact">
          {contactFields.map(([k, label], i) => {
            const v = c[k] ?? '';
            return (
              <span key={k} className={v ? undefined : 'edit-only'}>
                {v ? (i > firstFilled ? ' | ' : '') : ' '}
                <EditableText
                  value={v}
                  label={label}
                  placeholder={`+ ${label}`}
                  onCommit={(nv) => change({ ...resume, contact: { ...c, [k]: nv } })}
                />
              </span>
            );
          })}
        </p>

        <section id="sec-summary" className={resume.summary ? undefined : 'edit-only'}>
          <h2>Summary</h2>
          <p>
            <EditableText
              multiline
              value={resume.summary}
              label="Summary"
              placeholder="+ Add a summary"
              render={marked}
              onCommit={(v) => change({ ...resume, summary: v })}
            />
          </p>
        </section>

        {resume.sectionOrder === 'education-first' ? (
          <>
            {educationSection}
            {skillsSection}
            {extrasSection}
            {experienceSection}
          </>
        ) : (
          <>
            {skillsSection}
            {experienceSection}
            {extrasSection}
            {educationSection}
          </>
        )}

        <section id="sec-certifications" className={certs.length ? undefined : 'edit-only'}>
          <h2>Certifications</h2>
          <ul>
            {certs.map((x, i) => (
              <li key={i}>
                <EditableText
                  value={x}
                  label={`Certification ${i + 1}`}
                  onCommit={(v) => change({ ...resume, certifications: replaceAt(certs, i, v) })}
                />
                <Ctl label={`Remove ${x}`} onClick={() => change({ ...resume, certifications: removeAt(certs, i) })}>
                  ×
                </Ctl>
              </li>
            ))}
            <li className="edit-only">
              <AddText label="Add a certification" onAdd={(v) => change({ ...resume, certifications: [...certs, v] })} />
            </li>
          </ul>
        </section>
      </article>
    </>
  );
}
