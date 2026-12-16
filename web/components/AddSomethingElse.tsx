'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Resume } from '@/lib/resume-schema';
import { applyAddition, requestEdit, roleKey, MAX_ADDITION_CHARS, type Addition } from '@/lib/resume-addition';
import Elapsed from './Elapsed';

type Found = Addition & { dropped: number };

/**
 * "Add something else": a free-text box. The person writes anything the résumé leaves out;
 * the model places it and code keeps only what their words say. They tick what to add,
 * and the editor adds it (undo works as for typing).
 */
export default function AddSomethingElse({ id }: { id: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [keys, setKeys] = useState<string[]>([]); // role identity at suggestion time
  const [off, setOff] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState('');

  /** The editor's résumé, which may be ahead of the saved one. */
  function current(): Resume | null {
    let r: Resume | null = null;
    requestEdit((x) => ((r = x), x));
    return r;
  }

  async function suggest(e: React.FormEvent) {
    e.preventDefault();
    const resume = current();
    if (!resume || busy) return;
    setBusy(true);
    setError('');
    setAdded('');
    setFound(null);
    try {
      const res = await fetch('/api/garage/addition', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resume, text }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok !== true) throw new Error(data.error ?? (res.redirected ? 'Sign in again to continue.' : 'That did not go through. Try again.'));
      setFound(data as Found);
      setRoles(resume.experience.map((r) => `${r.title} · ${r.company}`));
      setKeys(resume.experience.map(roleKey));
      setOff(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function toggle(key: string, on: boolean) {
    setOff((s) => {
      const n = new Set(s);
      if (on) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  function add() {
    if (!found) return;
    const pick = {
      bullets: found.bullets.filter((_, i) => !off.has(`b${i}`)),
      skills: found.skills.filter((_, i) => !off.has(`s${i}`)),
      certifications: found.certifications.filter((_, i) => !off.has(`c${i}`)),
      entries: found.entries.filter((_, i) => !off.has(`e${i}`)),
    };
    const n = pick.bullets.length + pick.skills.length + pick.certifications.length + pick.entries.length;
    if (n === 0) return;
    // Roles may have been reordered or removed since; place each bullet by identity, not position.
    const place = (r: Resume) => ({
      ...pick,
      bullets: pick.bullets
        .map((b) => ({ role: r.experience.findIndex((x) => roleKey(x) === keys[b.role]), text: b.text }))
        .filter((b) => b.role >= 0),
    });
    if (!requestEdit((r) => applyAddition(r, place(r)))) {
      setError('Open the editor on this page, then add again.');
      return;
    }
    setFound(null);
    setText('');
    setAdded(`Added ${n} ${n === 1 ? 'item' : 'items'}. Press Ctrl+Z to undo.`);
  }

  const count = found ? found.bullets.length + found.entries.length + found.skills.length + found.certifications.length : 0;

  return (
    <div className="card">
      <div className="card-head">
        <h2>Add something else</h2>
      </div>
      <div className="card-body">
        <form onSubmit={suggest} className="stack">
          <div className="field">
            <label htmlFor={`addition-${id}`}>Anything your résumé leaves out, in your own words</label>
            <textarea
              id={`addition-${id}`}
              rows={4}
              maxLength={MAX_ADDITION_CHARS}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="A project, capstone, volunteer or campus role, something more you did at a job, a skill or a certification. Paste bullets if you have them."
            />
            <span className="hint">We work out where each thing goes and show it to you first. Nothing is added that you did not write.</span>
          </div>
          {error && (
            <p role="alert" className="notice notice-error">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-primary btn-sm self-start" disabled={busy || text.trim().length < 3}>
            {busy ? (
              <>
                Reading… <Elapsed />
              </>
            ) : (
              'Suggest where it goes'
            )}
          </button>
        </form>

        {added && <p className="notice notice-ok">{added}</p>}

        {found && (
          <div className="stack" aria-live="polite">
            {count === 0 && <p className="muted">Nothing here could go on the résumé as written.</p>}
            {found.bullets.length > 0 && (
              <fieldset className="stack">
                <legend className="hint">New bullets</legend>
                {found.bullets.map((b, i) => (
                  <label key={`b${i}`} className="chip">
                    <input type="checkbox" checked={!off.has(`b${i}`)} onChange={(e) => toggle(`b${i}`, e.target.checked)} />
                    <span>
                      {b.text} <span className="hint">({roles[b.role]})</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {found.entries.length > 0 && (
              <fieldset className="stack">
                <legend className="hint">New entries</legend>
                {found.entries.map((e, i) => (
                  <label key={`e${i}`} className="chip addition-entry">
                    <input type="checkbox" checked={!off.has(`e${i}`)} onChange={(ev) => toggle(`e${i}`, ev.target.checked)} />
                    <span className="stack">
                      <span>
                        <strong>{e.title}</strong>
                        {e.org ? ` · ${e.org}` : ''} <span className="hint">({e.section}{e.start || e.end ? `, ${[e.start, e.end].filter(Boolean).join(' – ')}` : ''})</span>
                      </span>
                      <ul>
                        {e.bullets.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {found.skills.length > 0 && (
              <fieldset className="garage-skills">
                <legend className="hint">Skills</legend>
                {found.skills.map((s, i) => (
                  <label key={`s${i}`} className="chip">
                    <input type="checkbox" checked={!off.has(`s${i}`)} onChange={(e) => toggle(`s${i}`, e.target.checked)} />
                    {s}
                  </label>
                ))}
              </fieldset>
            )}
            {found.certifications.length > 0 && (
              <fieldset className="garage-skills">
                <legend className="hint">Certifications</legend>
                {found.certifications.map((s, i) => (
                  <label key={`c${i}`} className="chip">
                    <input type="checkbox" checked={!off.has(`c${i}`)} onChange={(e) => toggle(`c${i}`, e.target.checked)} />
                    {s}
                  </label>
                ))}
              </fieldset>
            )}
            {found.unplaced && (
              <p className="hint">
                {found.unplaced} A new job goes in <Link href={`/resume/${id}?add=1`}>Add experience</Link>.
              </p>
            )}
            {found.dropped > 0 && (
              <p className="hint">
                {found.dropped} {found.dropped === 1 ? 'suggestion was' : 'suggestions were'} left out because they said more than you wrote.
              </p>
            )}
            {count > 0 && (
              <div className="row">
                <button type="button" className="btn btn-primary btn-sm" onClick={add}>
                  Add to résumé
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setFound(null)}>
                  Discard
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
