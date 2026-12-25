'use client';

import { useEffect, useRef, useState } from 'react';
import type { Resume } from '@/lib/resume-schema';
import { requestEdit } from '@/lib/resume-addition';
import { renderResumeBody } from '@/lib/render-resume';
import { applyAgentEdits, estimatePages, linesOf, MAX_NOTES_CHARS, MAX_POSTING_CHARS, MAX_TURN_CHARS, type AgentEdit, type ChatTurn } from '@/lib/resume-agent';
import Elapsed from './Elapsed';

type State = 'open' | 'applied' | 'skipped' | 'stale';
type Turn =
  | { who: 'me'; text: string; re?: string }
  | {
      who: 'ai';
      read: string;
      text: string;
      asks: string[];
      edits: AgentEdit[];
      state: State[];
      dropped: number;
      /** Pages if every open edit were applied, measured when the turn arrives or changes. */
      projected: number | null;
    };

/** The editor's résumé, which may be ahead of the saved one. */
function current(): Resume | null {
  let r: Resume | null = null;
  requestEdit((x) => ((r = x), x));
  return r;
}

/**
 * Printed length in pages: the résumé laid out off screen on a letter-width sheet with its
 * own styles and margins (each design sets its own padding), then paginated. Falls back to
 * an estimate from the text when the page cannot measure.
 */
export function measure(r: Resume): number {
  try {
    const box = document.createElement('div');
    box.className = 'measure-resume';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = renderResumeBody(r);
    document.body.appendChild(box);
    const doc = box.firstElementChild as HTMLElement | null;
    const pages = doc ? paginate(doc) : 0;
    box.remove();
    if (pages > 0) return Math.round(pages * 10) / 10;
  } catch {
    /* fall through */
  }
  return estimatePages(r);
}

const LETTER_PX = 1056; // 11in at 96px per inch

/** Headings and a role's title lines are kept with what follows; anything else may start a page. */
const KEEP_WITH_NEXT = (el: HTMLElement) => /^H[1-6]$/.test(el.tagName) || el.classList.contains('role-line');

/**
 * The lines print breaks between: top-level blocks, but a role or entry is opened up into its
 * title lines and bullets, since a role may run onto the next page and a bullet may not split.
 */
function atoms(doc: HTMLElement): HTMLElement[] {
  return ([...doc.children] as HTMLElement[]).flatMap((k) =>
    k.classList.contains('role')
      ? ([...k.children] as HTMLElement[]).flatMap((x) => (x.tagName === 'UL' ? ([...x.children] as HTMLElement[]) : [x]))
      : k.tagName === 'UL'
        ? ([...k.children] as HTMLElement[])
        : [k],
  );
}

/** Pages used by the laid-out résumé, the last one as a fraction. */
function paginate(doc: HTMLElement): number {
  const pad = parseFloat(getComputedStyle(doc).paddingTop) || 48;
  const pagePx = LETTER_PX - 2 * pad;
  const xs = atoms(doc);
  if (!xs.length) return 0;
  const top0 = xs[0].getBoundingClientRect().top;
  // Each atom runs from its top to the next one's top, so margins count.
  const tops = xs.map((x) => x.getBoundingClientRect().top - top0);
  tops.push(doc.getBoundingClientRect().bottom - pad - top0);
  let page = 0;
  let used = 0;
  xs.forEach((x, i) => {
    const h = tops[i + 1] - tops[i];
    if (used + h <= pagePx || used === 0) {
      used += h;
      return;
    }
    // Pull any kept-with-next lines just before this one onto the new page too.
    let j = i;
    while (j > 0 && KEEP_WITH_NEXT(xs[j - 1]) && tops[i] - tops[j - 1] < pagePx / 2) j--;
    page++;
    used = tops[i] - tops[j] + h;
  });
  return page + used / pagePx;
}

const LABEL: Record<AgentEdit['kind'], string> = {
  cut: 'Cut',
  rewrite: 'Reword',
  merge: 'Merge',
  move: 'Move up',
  add: 'Add',
  order: 'Reorder sections',
};
/** AI runs one "Fit it for me" click may spend; each run uses prepaid model credit. */
export const MAX_AUTO_RUNS = 3;
/** Kinds "Fit it for me" applies on its own; additions and section order wait for the person. */
const AUTO_KINDS: AgentEdit['kind'][] = ['cut', 'rewrite', 'merge', 'move'];

const pagesText = (n: number) => `about ${n.toFixed(1)} ${n <= 1.05 ? 'page' : 'pages'}`;

/** Printed lines before and after a reword or merge, counted the same way for both. */
function lineChange(e: AgentEdit): string {
  if (e.kind !== 'rewrite' && e.kind !== 'merge') return '';
  const before = e.before.reduce((n, b) => n + linesOf(b), 0);
  const after = linesOf(e.after);
  const l = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;
  if (before === after) return after > 1 ? `Still ${l(after)}` : '';
  return `${l(before)} → ${l(after)}`;
}

/** Pages the résumé would print to with these edits applied; null when nothing is left to apply. */
function project(edits: AgentEdit[], state: State[], base?: Resume | null): number | null {
  const r = base ?? current();
  const open = edits.filter((_, i) => state[i] === 'open');
  if (!r || !open.length) return null;
  return measure(applyAgentEdits(r, open).resume);
}

/**
 * The résumé assistant. It reads what the person needs (their target role, the job, how long
 * the résumé should be), proposes edits to fit one or two pages, and takes more requests in a
 * chat. Each edit is shown first; the editor applies the picked ones, so Ctrl+Z undoes them.
 */
export default function ResumeAgent({
  id,
  suggested,
  hasJob,
  jobLabel,
  savedJobs = [],
}: {
  id: string;
  suggested: 1 | 2;
  hasJob: boolean;
  jobLabel?: string;
  savedJobs?: { id: string; label: string }[];
}) {
  const [target, setTarget] = useState<1 | 2>(suggested);
  const [notes, setNotes] = useState('');
  const [posting, setPosting] = useState('');
  const [jobId, setJobId] = useState('');
  const [turns, setTurnsState] = useState<Turn[]>([]);
  // The newest turns, readable inside the "Fit it for me" loop where state from the render is stale.
  const log = useRef<Turn[]>([]);
  const setTurns = (next: Turn[]) => {
    log.current = next;
    setTurnsState(next);
  };
  const busyRef = useRef(false);
  const applied = useRef<Resume | null>(null);
  const [auto, setAuto] = useState('');
  const [ask, setAsk] = useState('');
  const [answering, setAnswering] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pages, setPages] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // After the editor mounts: it is a sibling, so it may not be listening yet on this render.
  useEffect(() => {
    const t = setTimeout(() => {
      const r = current();
      if (r) setPages(measure(r));
    }, 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns.length]);

  const started = turns.length > 0;

  /** Asks the model; returns the index of its new turn, or null when nothing came back. */
  async function send(request: string): Promise<number | null> {
    const resume = current();
    if (!resume || busyRef.current) {
      if (!resume) setError('Open the editor on this page, then try again.');
      return null;
    }
    const turns = log.current;
    const now = measure(resume);
    setPages(now);
    const next: Turn[] = request ? [...turns, { who: 'me', text: request, ...(answering ? { re: answering } : {}) }] : turns;
    // The model's own questions go back as part of its turn; the person's answer names the one it answers.
    const chat: ChatTurn[] = next.map((t) =>
      t.who === 'me' ? { who: 'me', text: t.text, ...(t.re ? { re: t.re } : {}) } : { who: 'ai', text: [t.text, ...t.asks.map((q) => `Question: ${q}`)].join('\n') },
    );
    setTurns(next);
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/resumes/${id}/agent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resume,
          pages: now,
          target,
          notes,
          posting: hasJob || jobId ? '' : posting,
          jobId: hasJob ? '' : jobId,
          chat,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok !== true) throw new Error(data.error ?? (res.redirected ? 'Sign in again to continue.' : 'That did not go through. Try again.'));
      const edits = data.edits as AgentEdit[];
      setTurns([
        ...next,
        {
          who: 'ai',
          read: data.read ?? '',
          asks: data.asks ?? [],
          text: data.reply || (edits.length ? '' : 'Nothing to change for that.'),
          edits,
          state: edits.map(() => 'open'),
          dropped: data.dropped ?? 0,
          projected: edits.length ? measure(applyAgentEdits(resume, edits).resume) : null,
        },
      ]);
      setAsk('');
      setAnswering('');
      return next.length;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not go through. Try again.');
      if (request) setAsk(request);
      setTurns(turns);
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const fitAsk = (p: number) => `Still ${pagesText(p)}. Fit it to ${target} ${target === 1 ? 'page' : 'pages'}.`;

  /**
   * "Fit it for me": asks, applies the cuts and rewordings, measures, and asks again while the
   * résumé is still over the goal, for at most MAX_AUTO_RUNS model calls. Each round is one undo step.
   */
  async function fitForMe() {
    const start = current();
    if (!start) return void setError('Open the editor on this page, then try again.');
    let now = measure(start);
    for (let run = 0; run < MAX_AUTO_RUNS; run++) {
      setAuto(`round ${run + 1} of up to ${MAX_AUTO_RUNS}`);
      const k = await send(log.current.length === 0 ? '' : fitAsk(now));
      const turn = k === null ? undefined : log.current[k];
      if (k === null || turn?.who !== 'ai') break;
      const which = turn.edits.flatMap((e, i) => (AUTO_KINDS.includes(e.kind) ? [i] : []));
      if (!which.length) break;
      const after = apply(k, which);
      if (after === null || after >= now - 0.02) break; // no progress: stop spending runs
      now = after;
      if (now <= target + 0.02) break;
      // The next round must read the applied résumé, so wait (up to 2s) for the editor to commit it.
      const want = JSON.stringify(applied.current);
      for (let i = 0; i < 40 && JSON.stringify(current()) !== want; i++) await new Promise((r) => setTimeout(r, 50));
    }
    setAuto('');
  }

  /** Applies the picked edits of one turn as a single change, so one Ctrl+Z undoes them all. Returns the new page count. */
  function apply(t: number, which: number[]): number | null {
    const turns = log.current;
    const turn = turns[t];
    if (turn?.who !== 'ai') return null;
    let results: boolean[] = [];
    let after: Resume | null = null;
    const taken = requestEdit((r) => {
      const out = applyAgentEdits(
        r,
        which.map((i) => turn.edits[i]),
      );
      results = out.applied;
      after = out.resume;
      return out.applied.some(Boolean) ? out.resume : r;
    });
    if (!taken) {
      setError('Open the editor on this page, then apply again.');
      return null;
    }
    const state = [...turn.state];
    which.forEach((i, k) => (state[i] = results[k] ? 'applied' : 'stale'));
    // The editor commits the applied résumé on its next render, so project from it, not from current().
    setTurns(turns.map((x, k) => (k === t ? { ...turn, state, projected: project(turn.edits, state, after) } : x)));
    if (!after) return null;
    applied.current = after;
    const n = measure(after);
    setPages(n);
    return n;
  }

  function skip(t: number, i: number) {
    const turns = log.current;
    const turn = turns[t];
    if (turn?.who !== 'ai') return;
    const state = [...turn.state];
    state[i] = 'skipped';
    setTurns(turns.map((x, k) => (k === t ? { ...turn, state, projected: project(turn.edits, state) } : x)));
  }

  const fits = pages !== null && pages <= target + 0.02;

  return (
    <div className="card agent">
      <div className="card-head">
        <h2>Résumé assistant</h2>
        {pages !== null && (
          <span className={`tag ml-auto ${fits ? 'tag-ok' : 'tag-warn'}`} title="How long it prints, measured on letter paper">
            {pagesText(pages)}
          </span>
        )}
      </div>
      <div className="card-body">
        {!started && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void send('');
            }}
          >
            <p className="muted">
              It works out where you are (student, new grad, career switch, long career) and what the role you want looks for, then suggests changes to fit the page length. You see every change first,
              and nothing new is claimed.
            </p>
            <fieldset className="field">
              <legend className="field-label">Length</legend>
              <div className="row seg" role="radiogroup">
                {([1, 2] as const).map((n) => (
                  <label key={n} className={`btn btn-sm ${target === n ? 'btn-primary' : ''}`}>
                    <input type="radio" name={`pages-${id}`} className="sr-only" checked={target === n} onChange={() => setTarget(n)} />
                    {n} {n === 1 ? 'page' : 'pages'}
                  </label>
                ))}
              </div>
              <span className="hint">{suggested === 1 ? 'One page suits students, new grads and anyone with under about ten years of work.' : 'Two pages suit ten or more years of work.'}</span>
            </fieldset>
            {hasJob ? (
              <p className="hint">Aimed at {jobLabel ?? 'this job'}.</p>
            ) : (
              <>
                {savedJobs.length > 0 && (
                  <div className="field">
                    <label htmlFor={`agent-job-${id}`}>Aim at a saved job (optional)</label>
                    <select id={`agent-job-${id}`} value={jobId} onChange={(e) => setJobId(e.target.value)}>
                      <option value="">No saved job</option>
                      {savedJobs.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {!jobId && (
                  <div className="field">
                    <label htmlFor={`agent-posting-${id}`}>{savedJobs.length ? 'Or paste a job posting (optional)' : 'Job posting (optional)'}</label>
                    <textarea
                      id={`agent-posting-${id}`}
                      rows={3}
                      maxLength={MAX_POSTING_CHARS}
                      value={posting}
                      onChange={(e) => setPosting(e.target.value)}
                      placeholder="Paste one to aim the edits at it."
                    />
                  </div>
                )}
              </>
            )}
            <div className="field">
              <label htmlFor={`agent-notes-${id}`}>Anything it should know (optional)</label>
              <textarea
                id={`agent-notes-${id}`}
                rows={2}
                maxLength={MAX_NOTES_CHARS}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Final-year student looking for internships. Switching into data roles. Keep the Halcyon job."
              />
            </div>
            <div className="row">
              <button className="btn btn-primary" disabled={busy}>
                {busy && !auto ? (
                  <>
                    Reading your résumé
                    <Elapsed />
                  </>
                ) : (
                  `Fit to ${target} ${target === 1 ? 'page' : 'pages'}`
                )}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => void fitForMe()}>
                Fit it for me
              </button>
            </div>
            <span className="hint">
              Fit to shows each change for you to pick. Fit it for me applies the cuts and rewordings itself, up to {MAX_AUTO_RUNS} rounds, and leaves anything it would add for you. Ctrl+Z undoes a
              round.
            </span>
          </form>
        )}

        {turns.map((t, k) =>
          t.who === 'me' ? (
            <p key={k} className="agent-me">
              {t.re && <span className="agent-re">{t.re}</span>}
              {t.text}
            </p>
          ) : (
            <div key={k} className="stack agent-ai">
              {t.read && <p className="agent-read">{t.read}</p>}
              {t.text && <p>{t.text}</p>}
              {t.asks.length > 0 && (
                <div className="stack agent-asks">
                  <p className="fix-note">It would help to know:</p>
                  {t.asks.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className={`btn btn-sm agent-q ${answering === q ? 'btn-primary' : ''}`}
                      onClick={() => {
                        setAnswering(q);
                        document.getElementById(`agent-ask-${id}`)?.focus();
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
              {t.state.includes('open') && (
                <div className="row">
                  {t.state.filter((s) => s === 'open').length > 1 && (
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() =>
                        apply(
                          k,
                          t.state.flatMap((s, i) => (s === 'open' ? [i] : [])),
                        )
                      }
                    >
                      Apply all {t.state.filter((s) => s === 'open').length}
                    </button>
                  )}
                  {t.projected !== null && (
                    <span className={`tag ${t.projected <= target + 0.02 ? 'tag-ok' : 'tag-warn'}`} title="Measured with these changes applied">
                      {t.state.filter((s) => s === 'open').length > 1 ? 'All of these' : 'This'}: {pagesText(t.projected)}
                    </span>
                  )}
                </div>
              )}
              {t.edits.map((e, i) =>
                t.state[i] === 'applied' || t.state[i] === 'skipped' ? (
                  <p key={i} className="fix-note">
                    {t.state[i] === 'applied' ? 'Applied' : 'Skipped'}: {LABEL[e.kind].toLowerCase()}, {e.where}
                  </p>
                ) : (
                  <div key={i} className="fix stack">
                    <p className="find-where">
                      <span className="tag">{LABEL[e.kind]}</span> {e.where}
                    </p>
                    {e.before.map((b, j) =>
                      e.kind === 'move' ? (
                        <p key={j}>{b}</p>
                      ) : (
                        <p key={j} className="fix-before">
                          {b}
                        </p>
                      ),
                    )}
                    {e.after && <p className="fix-after">{e.after}</p>}
                    {e.entry?.bullets.map((b, j) => (
                      <p key={j} className="fix-after">
                        • {b}
                      </p>
                    ))}
                    {e.at.s === 'sections' && (
                      <p className="fix-after">{e.at.order === 'education-first' ? 'Education first, then Skills, Projects and Experience' : 'Skills and Experience first, Education last'}</p>
                    )}
                    {(e.why || lineChange(e)) && <p className="fix-note">{[lineChange(e), e.why].filter(Boolean).join('. ')}</p>}
                    {t.state[i] === 'open' && (
                      <div className="row">
                        <button className="btn btn-sm btn-primary" onClick={() => apply(k, [i])}>
                          Apply
                        </button>
                        <button className="btn btn-sm" onClick={() => skip(k, i)}>
                          Skip
                        </button>
                      </div>
                    )}
                    {t.state[i] === 'stale' && <p className="fix-note">That line changed since, so this was not applied.</p>}
                  </div>
                ),
              )}
              {t.state.includes('applied') && <p className="fix-note">Ctrl+Z on the page undoes applied changes.</p>}
              {t.dropped > 0 && (
                <p className="fix-note">
                  {t.dropped} {t.dropped === 1 ? 'suggestion was' : 'suggestions were'} left out because {t.dropped === 1 ? 'it' : 'they'} added something your résumé and your words do not say.
                </p>
              )}
            </div>
          ),
        )}
        <div ref={end} />

        {started && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (ask.trim()) void send(ask.trim());
            }}
          >
            <div className="field">
              <label htmlFor={`agent-ask-${id}`}>{answering ? `Your answer: ${answering}` : 'Ask for another change'}</label>
              <textarea
                id={`agent-ask-${id}`}
                rows={2}
                maxLength={MAX_TURN_CHARS}
                value={ask}
                onChange={(e) => setAsk(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (ask.trim()) void send(ask.trim());
                  }
                }}
                placeholder="Shorter summary. Put the Python work first. Drop the 2014 job."
              />
            </div>
            <div className="row">
              <button className="btn btn-primary" disabled={busy || !ask.trim()}>
                {busy ? (
                  <>
                    Working
                    <Elapsed />
                  </>
                ) : (
                  'Send'
                )}
              </button>
              {!busy && !fits && pages !== null && (
                <>
                  <button type="button" className="btn" onClick={() => void send(fitAsk(pages))}>
                    Fit again
                  </button>
                  <button type="button" className="btn" onClick={() => void fitForMe()}>
                    Fit it for me
                  </button>
                </>
              )}
            </div>
          </form>
        )}

        {auto && (
          <p className="fix-note" role="status">
            Fitting for you, {auto}
            <Elapsed />
          </p>
        )}
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
