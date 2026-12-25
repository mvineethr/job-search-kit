import { METRIC_NEEDED, type Resume, type Role } from './resume-schema';
import { addsNothing, checkFix } from './review-fixes';
import { numbersIn } from './verify-tailoring';

/**
 * The résumé garage: pure helpers behind the editor's reorder, tips, checklist and
 * AI suggestions. Nothing here calls a model; everything a model writes passes
 * through `keepRewrites` or `keepNewBullets` before the person sees it.
 */

/** Moves one item. Out-of-range moves return the same array. */
export function moveItem<T>(xs: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= xs.length || to >= xs.length) return xs;
  const next = [...xs];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function moveRole(resume: Resume, from: number, to: number): Resume {
  const experience = moveItem(resume.experience, from, to);
  return experience === resume.experience ? resume : { ...resume, experience };
}

/** Openers that describe a duty rather than what the person did. */
const WEAK_OPENER = /^(responsible for|responsibilities included|helped|assisted|worked on|worked with|in charge of|duties included|tasked with|involved in|participated in)\b/i;

/**
 * Plain-language hints for one bullet, worked out in code as the person types.
 * Never a number to use: "no number" only says one would help.
 */
export function bulletTips(bullet: string): string[] {
  const b = bullet.trim();
  const tips: string[] = [];
  if (!b) return tips;
  if (WEAK_OPENER.test(b)) tips.push('Starts with a duty. Lead with what you did, like "Built" or "Ran".');
  if (b.includes(METRIC_NEEDED)) tips.push('Has a gap for a number only you know.');
  else if (numbersIn(b).length === 0) tips.push('No number. If you know how many, how much or how often, add it.');
  const words = b.split(/\s+/).length;
  if (words > 40) tips.push('Long. Try one idea per bullet, under about 30 words.');
  else if (words < 5) tips.push('Short. Say what you did and what it was for.');
  return tips;
}

export type CheckItem = { label: string; done: boolean };

/** What a complete résumé has, ticked off as the person edits. */
export function resumeChecklist(r: Resume): CheckItem[] {
  const bullets = r.experience.flatMap((x) => x.bullets);
  const strong = bullets.filter((b) => bulletTips(b).length === 0).length;
  return [
    { label: 'Name and email', done: Boolean(r.name && r.contact.email) },
    { label: 'Phone or LinkedIn', done: Boolean(r.contact.phone || r.contact.linkedin) },
    { label: 'A short summary', done: r.summary.trim().length >= 40 },
    { label: 'At least 5 skills', done: r.skills.length >= 5 },
    { label: 'Dates on every role', done: r.experience.every((x) => x.start && x.end) },
    { label: 'Two or more bullets per role', done: r.experience.every((x) => x.bullets.length >= 2) },
    { label: 'No number gaps left', done: !bullets.some((b) => b.includes(METRIC_NEEDED)) },
    {
      label: `Most bullets need no tips (${strong} of ${bullets.length})`,
      done: bullets.length > 0 && strong * 2 >= bullets.length,
    },
    { label: 'Education', done: r.education.length > 0 },
  ];
}

/**
 * The person's own description, as bullets, with no model: one per line, or per
 * sentence when they wrote a paragraph. List markers ("-", "•", "1.") are removed.
 */
export function splitIntoBullets(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•‣–]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);
  // Not after a title or company suffix: "Worked with Dr. Smith" is one sentence.
  // shortcut: "Joined Acme Inc. Later…" stays one bullet; the person can split it in the preview.
  const sentenceEnd = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Inc|Ltd|Co|Corp|Jr|Sr|vs|etc|No|Dept|Univ)\.)(?<=[.!?])\s+(?=[A-Z])/;
  const parts = lines.length > 1 ? lines : lines.flatMap((l) => l.split(sentenceEnd));
  return parts
    .map((p) => p.trim().replace(/\.$/, ''))
    .filter((p) => p.length > 1)
    .map((p) => p[0].toUpperCase() + p.slice(1));
}

/** Suggested rewrites of one bullet that add nothing it does not say. At most three, no repeats. */
export function keepRewrites(resume: Resume, bullet: string, options: unknown[], flagged: string[] = []): string[] {
  const seen = new Set<string>([bullet.trim().toLowerCase()]);
  const kept: string[] = [];
  for (const o of options) {
    if (typeof o !== 'string') continue;
    const after = o.replace(/\s+/g, ' ').trim();
    const key = after.toLowerCase();
    if (!after || seen.has(key)) continue;
    seen.add(key);
    if (checkFix(resume, { before: bullet, after }, new Date(), flagged)) kept.push(after);
    if (kept.length === 3) break;
  }
  return kept;
}

export type NewRole = { title: string; company: string; did: string };

/**
 * Bullets a model wrote from the person's description of a new role. Each must
 * claim no number, name or outcome the description, title and company lack;
 * one that does is dropped, not repaired.
 */
export function keepNewBullets(role: NewRole, bullets: unknown[]): { kept: string[]; dropped: number } {
  const source = [role.did, role.title, role.company].join(' \n ').toLowerCase();
  let dropped = 0;
  const kept: string[] = [];
  for (const b of bullets) {
    if (typeof b !== 'string' || !b.trim()) continue;
    const text = b.replace(/\s+/g, ' ').trim();
    if (addsNothing(source, text)) kept.push(text);
    else dropped++;
  }
  return { kept: kept.slice(0, 6), dropped };
}

/** Skills a model picked out of the description: only ones written in it, as written there. */
export function keepNewSkills(role: NewRole, skills: unknown[], have: string[]): string[] {
  const source = role.did.toLowerCase();
  const already = new Set(have.map((s) => s.toLowerCase().trim()));
  const out: string[] = [];
  for (const s of skills) {
    if (typeof s !== 'string') continue;
    const skill = s.trim();
    const lower = skill.toLowerCase();
    if (!skill || already.has(lower) || !source.includes(lower)) continue;
    already.add(lower);
    out.push(skill);
  }
  return out;
}

/** A role from the add-experience form, ready to go into the résumé. */
export function newRole(f: { title: string; company: string; location?: string; start: string; end: string }, bullets: string[]): Role {
  const location = f.location?.trim();
  return {
    title: f.title.trim(),
    company: f.company.trim(),
    ...(location ? { location } : {}),
    start: f.start.trim(),
    end: f.end.trim(),
    bullets: bullets.map((b) => b.trim()).filter(Boolean),
  };
}
