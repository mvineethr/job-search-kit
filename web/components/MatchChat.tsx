'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LEVELS, LEVEL_LABEL, type Level } from '@/lib/question-schema';
import type { ChatSuggestion, OpenRequirement } from '@/lib/match-chat';
import Elapsed from './Elapsed';

type Turn = { from: 'app' | 'you'; text: string };

/**
 * "Tell us more": the person writes about their experience in their own words, and the
 * app asks about each requirement still open, must-haves first. What the model reads
 * from their words comes back as suggested answers; nothing is saved until the person
 * checks the level and presses Save, which posts to /api/answers like the questions page.
 */
export default function MatchChat({ jobId, open, masterId }: { jobId: string; open: OpenRequirement[]; masterId?: string }) {
  const [at, setAt] = useState(0);
  const [turns, setTurns] = useState<Turn[]>(() => [
    { from: 'app', text: 'Tell me anything your résumé leaves out, in your own words. I will match it to what this job asks for.' },
    ...(open[0] ? [{ from: 'app' as const, text: open[0].question }] : []),
  ]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<ChatSuggestion[]>([]);
  const asking = open[at];

  function next(say?: string) {
    const n = at + 1;
    setAt(n);
    const after: Turn[] = say ? [{ from: 'app', text: say }] : [];
    if (open[n]) after.push({ from: 'app', text: open[n].question });
    else after.push({ from: 'app', text: 'That is everything this job still asks for. Add anything else you like, or save what you have.' });
    setTurns((t) => [...t, ...after]);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const words = text.trim();
    if (words.length < 2 || busy) return;
    setBusy(true);
    setError('');
    setTurns((t) => [...t, { from: 'you', text: words }]);
    try {
      const res = await fetch(`/api/jobs/${jobId}/tell`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: words, focus: asking?.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok !== true) throw new Error(data.error ?? (res.redirected ? 'Sign in again to continue.' : 'That did not go through. Try again.'));
      const got = data.suggestions as ChatSuggestion[];
      setText('');
      if (got.length === 0) {
        next('That does not match anything this job still asks for, so nothing changes here.');
      } else {
        setFound((f) => [...f.filter((x) => !got.some((g) => g.id === x.id)), ...got]);
        const answeredFocus = got.some((g) => g.id === asking?.id);
        const said = `Got it: ${got.map((g) => g.skill).join(', ')}. Check how much you have used each one below, then save.`;
        if (answeredFocus || !asking) next(said);
        else setTurns((t) => [...t, { from: 'app', text: said }]);
      }
    } catch (err) {
      setTurns((t) => t.slice(0, -1));
      setError(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function setLevel(id: string, level: Level) {
    setFound((f) => f.map((x) => (x.id === id ? { ...x, level } : x)));
  }

  return (
    <div className="chat stack">
      <h3 className="chat-title">Tell us more</h3>
      <ol className="chat-log" aria-live="polite">
        {turns.map((t, i) => (
          <li key={i} className={`chat-turn chat-${t.from}`}>
            {t.text}
          </li>
        ))}
      </ol>

      <form onSubmit={send} className="stack">
        <div className="field">
          <label htmlFor="chat-text" className="sr-only">
            Your answer
          </label>
          <textarea
            id="chat-text"
            rows={3}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Built two internal tools in C# and .NET at my last job"
          />
          <span className="hint">Only what you have really done. Nothing is saved until you press Save below.</span>
        </div>
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        <div className="row">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || text.trim().length < 2}>
            {busy ? (
              <>
                Reading… <Elapsed />
              </>
            ) : (
              'Send'
            )}
          </button>
          {asking && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => next()}>
              Skip this one
            </button>
          )}
        </div>
      </form>

      {found.length > 0 && (
        <form method="post" action="/api/answers" className="stack chat-found">
          <input type="hidden" name="jobId" value={jobId} />
          {found.map((f) => (
            <fieldset key={f.id} className="chat-answer stack">
              <legend className="chat-answer-title">{f.skill}</legend>
              <input type="hidden" name={`skill__${f.id}`} value={f.skill} />
              <input type="hidden" name={`level__${f.id}`} value={f.level} />
              <div className="row" role="radiogroup" aria-label={`How much have you used ${f.skill}?`}>
                {LEVELS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={f.level === l}
                    className={`btn btn-sm ${f.level === l ? 'btn-primary' : ''}`}
                    onClick={() => setLevel(f.id, l)}
                  >
                    {LEVEL_LABEL[l]}
                  </button>
                ))}
              </div>
              <div className="field">
                <label htmlFor={`detail__${f.id}`}>Where you used it</label>
                <input id={`detail__${f.id}`} name={`detail__${f.id}`} type="text" defaultValue={f.detail} maxLength={300} />
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button type="submit" className="btn btn-primary">
              Save {found.length === 1 ? 'this answer' : `these ${found.length} answers`}
            </button>
            <span className="hint">Saved to you, not this job, so later jobs reuse them.</span>
          </div>
        </form>
      )}

      {masterId && (
        <p className="hint">
          Want it on your résumé itself? <Link href={`/resume/${masterId}?add=1`}>Add it as experience</Link>.
        </p>
      )}
    </div>
  );
}
