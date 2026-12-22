'use client';

import { useEffect, useState } from 'react';
import MarkedText from '@/components/MarkedText';

// A scripted tour of the app on a fictional person and fictional postings. No model call, no
// database read: signed-out visitors cost nothing, and nothing here is anyone's real data.
// Every screen shows something the app does today; keep it that way when editing.

const STEPS = [
  { key: 'find', label: 'Find' },
  { key: 'match', label: 'Match' },
  { key: 'tailor', label: 'Tailor' },
  { key: 'apply', label: 'Apply' },
] as const;
type Key = (typeof STEPS)[number]['key'];

const OPENINGS = [
  { role: 'Product Analyst', company: 'Northwind Labs', place: 'Remote, US', pay: '$95k – $120k', score: 88 },
  { role: 'Data Analyst, Growth', company: 'Contoso Health', place: 'Austin, TX', pay: null, score: 68 },
  { role: 'Business Analyst', company: 'Fabrikam', place: 'New York, NY', pay: '$88k – $105k', score: 47 },
];

function tone(score: number) {
  return score >= 75 ? 'ok' : score >= 50 ? 'warn' : 'danger'; // same bands as band() in lib/match.ts
}

function Ring({ score }: { score: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const t = tone(score);
  return (
    <svg className="show-ring" viewBox="0 0 56 56" width="48" height="48" aria-label={`Fit ${score} out of 100`}>
      <circle cx="28" cy="28" r={r} className="show-track" />
      <circle
        cx="28" cy="28" r={r}
        className={`show-arc stroke-${t}`}
        strokeDasharray={c}
        strokeDashoffset={(1 - score / 100) * c}
        transform="rotate(-90 28 28)"
      />
      <text x="28" y="28" textAnchor="middle" dominantBaseline="central" className="show-ring-num">{score}</text>
    </svg>
  );
}

function Find() {
  return (
    <div className="show-pane">
      <div className="show-toolbar">
        <span className="chip">Remote</span>
        <span className="chip">Austin</span>
        <span className="chip">New York</span>
        <span className="show-muted">Checked this morning from the companies you follow</span>
      </div>
      <ul className="show-list">
        {OPENINGS.map((o) => (
          <li key={o.role} className="show-row">
            <Ring score={o.score} />
            <div className="show-row-text">
              <strong>{o.role}</strong>
              <span>{o.company} · {o.place}</span>
            </div>
            <span className="tag">{o.pay ?? 'Pay not listed'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Match() {
  const rows = [
    { text: 'SQL', kind: 'Must-have', ok: true, why: '“Wrote SQL reports for the support team”' },
    { text: '3+ years in analytics', kind: 'Must-have', ok: true, why: 'Jun 2021 – Present, from your dates' },
    { text: 'Tableau', kind: 'Nice-to-have', ok: false, why: 'Not on your résumé. Tell us if you have used it.' },
    { text: 'A/B testing', kind: 'Nice-to-have', ok: true, why: '“Ran pricing-page tests with the growth team”' },
  ];
  return (
    <div className="show-pane show-match">
      <div className="show-score">
        <Ring score={88} />
        <div>
          <strong className="fit-ok">Strong fit</strong>
          <span className="show-muted">Both must-haves shown, each with a quote</span>
        </div>
      </div>
      <ul className="show-reqs">
        {rows.map((r) => (
          <li key={r.text}>
            <span className={r.ok ? 'tag tag-ok' : 'tag tag-warn'}>{r.ok ? 'Shown' : 'Not shown'}</span>
            <div>
              <strong>{r.text}</strong> <span className="show-muted">{r.kind}</span>
              <p>{r.why}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tailor() {
  return (
    <div className="show-pane">
      <div className="show-doc">
        <p className="show-doc-name">Priya Raman</p>
        <p className="show-doc-head">Experience</p>
        <p className="show-doc-role">Support Operations Analyst · Harbor &amp; Pine</p>
        <ul>
          <li>Wrote SQL reports that showed where tickets stalled, used by the support team every week.</li>
          <li><MarkedText text="Ran pricing-page tests with the growth team, raising sign-ups by [METRIC NEEDED]." numbers={[]} /></li>
        </ul>
      </div>
      <div className="show-audit">
        <p className="show-audit-title">What the check changed</p>
        <p><span className="tag tag-danger">Removed</span> Tableau, Looker: in the posting, not in your résumé</p>
        <p><span className="tag tag-accent">Left blank</span> the sign-up lift. Only you know the number.</p>
      </div>
    </div>
  );
}

function Apply() {
  return (
    <div className="show-pane">
      <ul className="show-list">
        <li className="show-row">
          <span className="tag tag-ok">Ready</span>
          <div className="show-row-text">
            <strong>Product Analyst · Northwind Labs</strong>
            <span>Tailored résumé and cover letter in its folder</span>
          </div>
        </li>
        <li className="show-row">
          <span className="tag tag-warn">Needs you</span>
          <div className="show-row-text">
            <strong>Data Analyst, Growth · Contoso Health</strong>
            <span>2 form questions only you can answer</span>
          </div>
        </li>
      </ul>
      <p className="show-note">The app prepares everything. You press submit on the company’s own page.</p>
    </div>
  );
}

const PANES: Record<Key, () => React.ReactElement> = { find: Find, match: Match, tailor: Tailor, apply: Apply };

export default function AppShowcase() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setI((n) => (n + 1) % STEPS.length), 5000);
    return () => clearInterval(id);
  }, [paused]);

  const Pane = PANES[STEPS[i].key];
  return (
    <div
      className="show"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
    >
      <div className="show-chrome" aria-hidden="true">
        <span /><span /><span />
        <em>Example data · fictional person and companies</em>
      </div>
      <div className="show-tabs" role="tablist" aria-label="A tour of the app">
        {STEPS.map((s, n) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={n === i}
            className={n === i ? 'show-tab is-on' : 'show-tab'}
            onClick={() => { setI(n); setPaused(true); }}
          >
            <span className="tnum">{n + 1}</span> {s.label}
          </button>
        ))}
      </div>
      <div key={STEPS[i].key} role="tabpanel" className="show-body">
        <Pane />
      </div>
    </div>
  );
}
