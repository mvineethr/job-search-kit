import { METRIC_NEEDED, type Entry, type Resume } from './resume-schema';
import { addsNothing, badHoles, careerYears } from './review-fixes';
import { evidenceFor, keepAddition, roleKey, saysMostly } from './resume-addition';
import { hasNumber, sourceText } from './verify-tailoring';

/**
 * The résumé assistant: reads what this person and this job need, then proposes edits that
 * fit the résumé to one or two pages, and takes further requests in a chat. The model only
 * proposes; code keeps an edit when it adds nothing the résumé (or the person's own words in
 * the chat) does not say, and the editor applies what the person picks, so undo and saving
 * work as for typing. Cutting is always allowed; inventing never is.
 */

/** Where an edit lands. Roles and entries are named by identity, so an edit still finds its line after others moved things. */
export type Loc =
  | { s: 'summary' }
  | { s: 'skill' }
  | { s: 'cert' }
  | { s: 'bullet'; role: string }
  | { s: 'xbullet'; entry: string }
  | { s: 'role'; role: string }
  | { s: 'entry'; entry: string }
  | { s: 'sections'; order: 'education-first' | 'standard' };

export type EditKind = 'cut' | 'rewrite' | 'merge' | 'move' | 'add' | 'order';

export type AgentEdit = {
  kind: EditKind;
  at: Loc;
  /** The lines it changes, word for word (a role or entry is named by its label). Empty for an add. */
  before: string[];
  /** The new text; empty for a cut or a move. */
  after: string;
  /** For a move: the bullet's new position in its role, from 0. */
  to?: number;
  /** For an added project, volunteer or campus entry: the whole entry, checked like "Add something else". */
  entry?: Entry;
  /** Where it is, in words: "Senior SRE · Meridian Freight". */
  where: string;
  why: string;
};

/** `re` is the question a person's line answers. It is the model's wording, so it never counts as their words. */
export type ChatTurn = { who: 'me' | 'ai'; text: string; re?: string };

export type AgentReply = { read: string; reply: string; asks: string[]; edits: AgentEdit[]; dropped: number };

export const MAX_TURN_CHARS = 1500;
export const MAX_NOTES_CHARS = 2000;
export const MAX_POSTING_CHARS = 12000;
const MAX_TURNS = 10;
const MAX_EDITS = 30;

/* ---------------- page budget ---------------- */

/**
 * Letter paper with half-inch margins in DOCUMENT_CSS's 11pt/1.45 type: a 7.5 × 10 inch
 * text block holds about 45 lines of about 95 characters (bullets lose their indent).
 */
export const LINES_PER_PAGE = 45;
export const CHARS_PER_LINE = 90; // measured: about 95 fit in Modern at 7.16in, so 90 leaves room

export const linesOf = (s: string) => Math.max(1, Math.ceil(s.length / CHARS_PER_LINE));

/**
 * Rough printed length in pages, from text alone. The page measures the rendered résumé
 * when it can; this is the fallback, and what tests use.
 */
export function estimatePages(r: Resume): number {
  let lines = 4; // name, title, contact, gap
  const section = 2; // heading + spacing
  if (r.summary.trim()) lines += section + linesOf(r.summary);
  if (r.skills.length) lines += section + linesOf(r.skills.join(', ')) + (r.workingKnowledge?.length ? 1 : 0);
  if (r.experience.length) lines += section;
  for (const role of r.experience) lines += 2.6 + role.bullets.reduce((n, b) => n + linesOf(b), 0);
  const groups = new Set((r.extras ?? []).map((e) => e.section));
  lines += groups.size * section;
  for (const e of r.extras ?? []) lines += 2.6 + e.bullets.reduce((n, b) => n + linesOf(b), 0);
  if (r.education.length) lines += section + r.education.length;
  if (r.certifications?.length) lines += section + r.certifications.reduce((n, c) => n + linesOf(c), 0);
  return Math.round((lines / LINES_PER_PAGE) * 10) / 10;
}

export type Stage = 'student' | 'new grad' | 'no work history yet' | 'early career' | 'mid career' | 'long career';

/** The latest year in the education lines, and whether one is still under way ("Expected 2027", a future year, "Present"). */
function schooling(r: Resume, today: Date): { last: number | null; studying: boolean } {
  let last: number | null = null;
  let studying = false;
  for (const e of r.education) {
    const y = e.year ?? '';
    const years = (y.match(/\b(19|20)\d{2}\b/g) ?? []).map(Number);
    if (years.length) last = Math.max(last ?? 0, ...years);
    if (/expected|present|current|ongoing|anticipated/i.test(y) || years.some((n) => n > today.getUTCFullYear())) studying = true;
  }
  return { last, studying };
}

/**
 * Where the person is, from the dates alone: the model gets it as a fact and confirms or
 * corrects it from what the person says (a career switch, a return to work).
 */
export function careerStage(r: Resume, today = new Date()): Stage {
  const years = careerYears(r, today);
  const school = schooling(r, today);
  if (school.studying) return 'student';
  const sinceSchool = school.last === null ? null : today.getUTCFullYear() - school.last;
  if (sinceSchool !== null && sinceSchool <= 1 && (years === null || years < 2)) return 'new grad';
  if (!r.experience.length) return 'no work history yet';
  if (years === null || years < 3) return 'early career';
  return years >= 10 ? 'long career' : 'mid career';
}

/** The usual advice: one page under ten years of work, two from ten years on. */
export function suggestPages(r: Resume, today = new Date()): 1 | 2 {
  return careerStage(r, today) === 'long career' ? 2 : 1;
}

/** Lines to lose to reach the goal; 0 when it already fits. */
export function linesOver(pages: number, target: number): number {
  return pages <= target ? 0 : Math.ceil((pages - target) * LINES_PER_PAGE) + 2;
}

/* ---------------- the message ---------------- */

const entryKey = (e: { section: string; title: string }) => `${e.section}\u0000${e.title}`.toLowerCase();
const span = (a: string, b: string) => (a || b ? ` (${[a, b].filter(Boolean).join(' – ')})` : '');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** The résumé with an id on every line the model may touch, and how many printed lines each takes. */
export function labelledResume(r: Resume): string {
  const out: string[] = [];
  out.push(`NAME: ${r.name}${r.targetTitle ? ` (${r.targetTitle})` : ''}`);
  out.push(`SECTION ORDER: ${r.sectionOrder === 'education-first' ? 'education-first (Education, Skills, Projects, Experience)' : 'standard (Skills, Experience, Projects, Education)'}`);
  out.push(`[S] SUMMARY: ${r.summary.trim() || '(none)'}`);
  out.push(`SKILLS: ${r.skills.map((s, i) => `[K${i}] ${s}`).join(', ') || '(none)'}`);
  if (r.workingKnowledge?.length) out.push(`WORKING KNOWLEDGE (fixed, do not edit): ${r.workingKnowledge.join(', ')}`);
  out.push(r.experience.length ? 'EXPERIENCE:' : 'EXPERIENCE: (no jobs yet)');
  r.experience.forEach((role, i) => {
    out.push(`[R${i}] ${role.title} at ${role.company}${span(role.start, role.end)}`);
    role.bullets.forEach((b, j) => out.push(`  [R${i}.${j}] (${linesOf(b)} line${linesOf(b) > 1 ? 's' : ''}) ${b}`));
  });
  if (r.extras?.length) {
    out.push('OTHER SECTIONS:');
    r.extras.forEach((e, i) => {
      out.push(`[X${i}] ${e.section}: ${e.title}${e.org ? `, ${e.org}` : ''}${span(e.start, e.end)}`);
      e.bullets.forEach((b, j) => out.push(`  [X${i}.${j}] (${linesOf(b)} line${linesOf(b) > 1 ? 's' : ''}) ${b}`));
    });
  }
  out.push(`EDUCATION (do not edit): ${r.education.map((e) => `${e.degree}, ${e.school}${e.year ? `, ${e.year}` : ''}`).join('; ') || '(none)'}`);
  out.push(`CERTIFICATIONS: ${(r.certifications ?? []).map((c, i) => `[C${i}] ${c}`).join(', ') || '(none)'}`);
  return out.join('\n');
}

export type AgentInput = {
  resume: Resume;
  pagesNow: number;
  target: 1 | 2;
  posting?: string;
  targetRole?: string;
  /** What the person picked on their profile: years of experience, where they are in the search. */
  profile?: { years?: string | null; status?: string | null };
  notes?: string;
  chat: ChatTurn[];
  today?: Date;
};

const re = (t: ChatTurn) => (t.re ? ` (answering your question "${clip(t.re, 200)}")` : '');

/** The user message for core/resume-agent.md. */
export function agentMessage(x: AgentInput): string {
  const today = (x.today ?? new Date()).toISOString().slice(0, 10);
  const turns = x.chat.slice(-MAX_TURNS);
  const last = turns.at(-1);
  const request = last?.who === 'me' ? last.text : '';
  const history = request ? turns.slice(0, -1) : turns;
  return [
    `TODAY: ${today}`,
    `PAGES NOW: about ${x.pagesNow.toFixed(1)}`,
    `PAGE GOAL: ${x.target}`,
    `LINES TO CUT: ${linesOver(x.pagesNow, x.target)}`,
    `ONE LINE HOLDS: about ${CHARS_PER_LINE} characters`,
    `STAGE (from the dates): ${careerStage(x.resume, x.today ?? new Date())}`,
    `PROFILE: years of experience ${x.profile?.years || '(not given)'}; search ${x.profile?.status || '(not given)'}`,
    `TARGET ROLE: ${x.targetRole?.trim() || '(not given)'}`,
    `JOB POSTING:\n${x.posting?.trim() ? clip(x.posting.trim(), MAX_POSTING_CHARS) : '(none)'}`,
    `ABOUT ME:\n${x.notes?.trim() ? clip(x.notes.trim(), MAX_NOTES_CHARS) : '(nothing)'}`,
    '',
    `RÉSUMÉ:\n${labelledResume(x.resume)}`,
    '',
    `CONVERSATION SO FAR:\n${history.length ? history.map((t) => `${t.who === 'me' ? `ME${re(t)}` : 'YOU'}: ${clip(t.text, MAX_TURN_CHARS)}`).join('\n') : '(none)'}`,
    '',
    `MY REQUEST${last && request ? re(last) : ''}:\n${request ? clip(request, MAX_TURN_CHARS) : `First look: tell me what you read, then fit it to ${x.target} ${x.target === 1 ? 'page' : 'pages'}.`}`,
  ].join('\n');
}

/** Everything the person typed: their notes and their chat lines. Their own words count as source. */
export function personWords(notes: string | undefined, chat: ChatTurn[]): string {
  return [notes ?? '', ...chat.filter((t) => t.who === 'me').map((t) => t.text)].join('\n').trim();
}

/* ---------------- checking what the model proposed ---------------- */

type Ref =
  | { s: 'summary' }
  | { s: 'skill'; i: number }
  | { s: 'cert'; i: number }
  | { s: 'role'; i: number }
  | { s: 'bullet'; i: number; j: number }
  | { s: 'entry'; i: number }
  | { s: 'xbullet'; i: number; j: number };

/** "R1.2" → bullet 2 of role 1; null when the id names nothing on this résumé. */
/** Line ids are for the model; the person sees the role, line or skill named in words. */
export function plainIds(r: Resume, text: string): string {
  // Digits required, so words like "C++", "R" or "S&OP" stay as written.
  return text.replace(/\[S\]|\[?\b([KCRX])(\d+)(?:\.(\d+))?\b\]?/g, (m, t?: string, a?: string, b?: string) => {
    const at = t ? parseId(r, `${t}${a}${b === undefined ? '' : `.${b}`}`) : parseId(r, 'S');
    if (!at) return m;
    if (at.s === 'summary') return 'the summary';
    if (at.s === 'skill') return r.skills[at.i];
    if (at.s === 'cert') return r.certifications![at.i];
    if (at.s === 'role') return `the ${r.experience[at.i].title} role`;
    if (at.s === 'bullet') return `a line in the ${r.experience[at.i].title} role`;
    if (at.s === 'entry') return `the ${r.extras![at.i].title} entry`;
    if (at.s === 'xbullet') return `a line in the ${r.extras![at.i].title} entry`;
    return m;
  });
}

export function parseId(r: Resume, id: unknown): Ref | null {
  if (typeof id !== 'string') return null;
  const m = id.trim().toUpperCase().match(/^\[?([SKCRX])(\d*)(?:\.(\d+))?\]?$/);
  if (!m) return null;
  const [, t, a, b] = m;
  const i = a === '' ? -1 : Number(a);
  const j = b === undefined ? -1 : Number(b);
  if (t === 'S') return a === '' ? { s: 'summary' } : null;
  if (t === 'K') return r.skills[i] !== undefined && j < 0 ? { s: 'skill', i } : null;
  if (t === 'C') return r.certifications?.[i] !== undefined && j < 0 ? { s: 'cert', i } : null;
  if (t === 'R') {
    const role = r.experience[i];
    if (!role) return null;
    if (j < 0) return { s: 'role', i };
    return role.bullets[j] !== undefined ? { s: 'bullet', i, j } : null;
  }
  const e = r.extras?.[i];
  if (!e) return null;
  if (j < 0) return { s: 'entry', i };
  return e.bullets[j] !== undefined ? { s: 'xbullet', i, j } : null;
}

const refKey = (x: Ref) => JSON.stringify(x);

function locOf(r: Resume, x: Ref): { at: Loc; where: string; line: string } {
  switch (x.s) {
    case 'summary':
      return { at: { s: 'summary' }, where: 'Summary', line: r.summary };
    case 'skill':
      return { at: { s: 'skill' }, where: 'Skills', line: r.skills[x.i] };
    case 'cert':
      return { at: { s: 'cert' }, where: 'Certifications', line: r.certifications![x.i] };
    case 'role':
    case 'bullet': {
      const role = r.experience[x.i];
      const where = `${role.title} · ${role.company}`;
      return x.s === 'role'
        ? { at: { s: 'role', role: roleKey(role) }, where, line: `${role.title} at ${role.company}` }
        : { at: { s: 'bullet', role: roleKey(role) }, where, line: role.bullets[x.j] };
    }
    case 'entry':
    case 'xbullet': {
      const e = r.extras![x.i];
      const where = `${e.section} · ${e.title}${e.org ? `, ${e.org}` : ''}`;
      return x.s === 'entry'
        ? { at: { s: 'entry', entry: entryKey(e) }, where, line: e.title }
        : { at: { s: 'xbullet', entry: entryKey(e) }, where, line: e.bullets[x.j] };
    }
  }
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** What a rewritten line may draw on: its own words, its role, and what the person said about that role. */
function bulletSource(r: Resume, x: Ref & { i: number }, before: string[], words: string): string {
  if (x.s === 'xbullet' || x.s === 'entry') {
    const e = r.extras![x.i];
    return [...before, e.title, e.org ?? '', words].join(' \n ').toLowerCase();
  }
  const role = r.experience[x.i];
  return [...before, role.title, role.company, words ? evidenceFor(r, x.i, words) : ''].join(' \n ').toLowerCase();
}

/** The summary sums up the whole résumé, and may say "N years" when the dates span at least N. */
function summaryOk(r: Resume, after: string, words: string, today: Date): boolean {
  const years = careerYears(r, today);
  const checked = after
    .replaceAll(METRIC_NEEDED, ' ')
    .replace(/\b(\d+)\+?\s*(?:years|yrs)\b/gi, (m, n) => (years !== null && Number(n) <= years ? 'years' : m));
  return addsNothing(`${sourceText(r)} \n ${words.toLowerCase()}`, after, checked);
}

/**
 * Keeps the edits code can stand behind. Each line is touched by at most one edit; a cut never
 * empties a role or removes the last role; a rewrite, merge or add claims no number, name or
 * outcome its source lacks. The posting is never a source: a skill it asks for is not one
 * the person has.
 */
/** Words that join two facts as cause and effect; a merge may not add one its lines lack. */
const LINK = /\b(reduc(?:ing|ed)|increas(?:ing|ed)|improv(?:ing|ed)|cutting|saving|resulting in|leading to|driving|enabling|thereby|which (?:cut|reduced|increased|improved|saved))\b/gi;

/** True when a merge says one line caused another's result: a link word neither line had. */
export function addsLink(lines: string[], merged: string): boolean {
  const had = new Set(lines.join(' ').toLowerCase().match(LINK) ?? []);
  return (merged.toLowerCase().match(LINK) ?? []).some((w) => !had.has(w));
}

/**
 * flags: a tailored copy's numbers its audit could not find in the source. Saving a changed line
 * that still holds one clears its flag, so no suggestion may write one into new text.
 */
const NOUN: Record<EditKind, [string, string]> = {
  cut: ['cut', 'cuts'],
  rewrite: ['rewording', 'rewordings'],
  merge: ['merge', 'merges'],
  move: ['move', 'moves'],
  add: ['addition', 'additions'],
  order: ['section reorder', 'section reorders'],
};

/** A plain account of the kept edits: how many of each kind, and where. */
export function describeEdits(edits: AgentEdit[]): string {
  if (!edits.length) return 'I have no changes I can stand behind for that.';
  const counts = new Map<EditKind, number>();
  edits.forEach((e) => counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1));
  const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const kinds = list([...counts].map(([k, n]) => `${n} ${NOUN[k][n === 1 ? 0 : 1]}`));
  const places = [...new Set(edits.map((e) => e.where.split(' · ')[0]))];
  const where = places.length <= 4 ? ` in ${list(places)}` : '';
  return `Here ${edits.length === 1 ? 'is' : 'are'} ${kinds}${where}.`;
}

export function keepAgentEdits(r: Resume, raw: unknown, words: string, today = new Date(), flags: string[] = []): AgentReply {
  const out = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const used = new Set<string>();
  const left = new Map<string, number>(); // bullets left per role/entry after this batch's cuts
  const bulletsLeft = (x: Ref & { i: number }) => {
    const k = `${x.s === 'bullet' ? 'R' : 'X'}${x.i}`;
    if (!left.has(k)) left.set(k, x.s === 'bullet' ? r.experience[x.i].bullets.length : r.extras![x.i].bullets.length);
    return k;
  };
  let itemsLeft = r.experience.length + (r.extras?.length ?? 0); // a résumé keeps one role or entry
  const edits: AgentEdit[] = [];
  let dropped = 0;

  const items = (Array.isArray(out.edits) ? out.edits : []).slice(0, MAX_EDITS * 2) as Record<string, unknown>[];
  for (const e of items) {
    if (edits.length >= MAX_EDITS) break;
    if (!e || typeof e !== 'object') {
      dropped++;
      continue;
    }
    const kind = clean(e?.do).toLowerCase() as EditKind | 'entry';
    const why = plainIds(r, clean(e?.why)).slice(0, 300);
    const text = clean(e?.text);
    const kept = keepOne(kind, e, text, why);
    if (kept) edits.push(kept);
    else dropped++;
  }

  function claim(x: Ref): boolean {
    const k = refKey(x);
    if (used.has(k)) return false;
    used.add(k);
    return true;
  }

  function keepOne(kind: EditKind | 'entry', e: Record<string, unknown>, text: string, why: string): AgentEdit | null {
    const written = [text, ...(Array.isArray(e.bullets) ? e.bullets.filter((b): b is string => typeof b === 'string') : [])].join(' \n ');
    if (kind !== 'cut' && kind !== 'move' && kind !== 'order' && flags.some((n) => hasNumber(written, n))) return null;
    if (kind === 'merge') {
      const refs = (Array.isArray(e.ids) ? e.ids : []).map((id) => parseId(r, id));
      if (refs.length < 2 || refs.some((x) => !x || (x.s !== 'bullet' && x.s !== 'xbullet'))) return null;
      const xs = refs as (Ref & { i: number; j: number })[];
      if (xs.some((x) => x.s !== xs[0].s || x.i !== xs[0].i)) return null; // one role only
      if (new Set(xs.map((x) => x.j)).size !== xs.length || xs.some((x) => used.has(refKey(x)))) return null;
      const before = xs.map((x) => locOf(r, x).line);
      if (!text || badHoles(text) || !addsNothing(bulletSource(r, xs[0], before, words), text) || addsLink(before, text)) return null;
      xs.forEach(claim);
      const k = bulletsLeft(xs[0]);
      left.set(k, left.get(k)! - (xs.length - 1));
      const { at, where } = locOf(r, xs[0]);
      return { kind, at, before, after: text, where, why };
    }

    if (kind === 'order') {
      const order = clean(e.order).toLowerCase() === 'education-first' ? 'education-first' : clean(e.order).toLowerCase() === 'standard' ? 'standard' : null;
      if (!order || used.has('order') || order === (r.sectionOrder ?? 'standard')) return null;
      used.add('order');
      return { kind, at: { s: 'sections', order }, before: [], after: '', where: 'Section order', why };
    }

    // New skills, certifications and entries come only from the person's words, checked as in "Add something else".
    if (kind === 'add' && /^\[?[KC]\]?$/i.test(clean(e.id))) {
      const skill = /k/i.test(clean(e.id));
      const kept = keepAddition(r, words, skill ? { skills: [text] } : { certifications: [text] });
      const after = (skill ? kept.skills : kept.certifications)[0];
      if (!after || used.has(`add:${after.toLowerCase()}`)) return null;
      used.add(`add:${after.toLowerCase()}`);
      return { kind, at: { s: skill ? 'skill' : 'cert' }, before: [], after, where: skill ? 'Skills' : 'Certifications', why };
    }
    if (kind === 'entry') {
      const entry = keepAddition(r, words, { entries: [e] }).entries[0];
      if (!entry || used.has(`entry:${entryKey(entry)}`)) return null;
      used.add(`entry:${entryKey(entry)}`);
      return { kind: 'add', at: { s: 'entry', entry: entryKey(entry) }, before: [], after: entry.title, entry, where: entry.section, why };
    }

    const x = parseId(r, e.id);
    if (!x) return null;

    if (kind === 'add') {
      if (x.s !== 'role' && x.s !== 'entry') return null;
      if (!words || !text || badHoles(text)) return null;
      const evidence = x.s === 'role' ? evidenceFor(r, x.i, words) : words;
      const where = locOf(r, x).where;
      const at: Loc = x.s === 'role' ? { s: 'bullet', role: roleKey(r.experience[x.i]) } : { s: 'xbullet', entry: entryKey(r.extras![x.i]) };
      const owner = x.s === 'role' ? [r.experience[x.i].title, r.experience[x.i].company] : [r.extras![x.i].title, r.extras![x.i].org ?? ''];
      if (!addsNothing([evidence, ...owner].join(' \n ').toLowerCase(), text) || !saysMostly(evidence, text)) return null;
      const k = bulletsLeft({ ...x, s: x.s === 'role' ? 'bullet' : 'xbullet', j: 0 } as Ref & { i: number });
      left.set(k, left.get(k)! + 1);
      return { kind, at, before: [], after: text, where, why };
    }

    if (used.has(refKey(x))) return null;
    const { at, where, line } = locOf(r, x);

    if (kind === 'cut') {
      if (x.s === 'summary' && !r.summary.trim()) return null;
      if (x.s === 'role' || x.s === 'entry') {
        if (itemsLeft <= 1) return null;
        itemsLeft--;
      }
      if (x.s === 'bullet' || x.s === 'xbullet') {
        const k = bulletsLeft(x);
        if (left.get(k)! <= 1) return null; // a role needs a bullet; cut the role instead
        left.set(k, left.get(k)! - 1);
      }
      claim(x);
      return { kind, at, before: [line], after: '', where, why };
    }

    if (kind === 'rewrite') {
      if (x.s !== 'summary' && x.s !== 'bullet' && x.s !== 'xbullet') return null;
      if (!text || text === line.trim() || badHoles(text)) return null;
      const ok = x.s === 'summary' ? summaryOk(r, text, words, today) : addsNothing(bulletSource(r, x, [line], words), text);
      if (!ok) return null;
      claim(x);
      return { kind, at, before: [line], after: text, where, why };
    }

    if (kind === 'move') {
      if (x.s !== 'bullet' && x.s !== 'xbullet') return null;
      const to = Number(e.to);
      if (!Number.isInteger(to) || to < 0 || to === x.j) return null;
      claim(x);
      return { kind, at, before: [line], after: '', to, where, why };
    }
    return null;
  }

  const asks = (Array.isArray(out.asks) ? out.asks : []).map(clean).filter(Boolean).slice(0, 3).map((q) => q.slice(0, 200));
  return {
    read: plainIds(r, clean(out.read)).slice(0, 800),
    // The model wrote its reply about every edit it proposed; once the checker drops one, the
    // reply may describe a change that is not there, so the code says what is.
    reply: dropped ? describeEdits(edits) : plainIds(r, clean(out.reply)).slice(0, 1500),
    asks: asks.map((q) => plainIds(r, q)),
    edits,
    dropped,
  };
}

/* ---------------- applying ---------------- */

const same = (a: string, b: string) => a.trim() === b.trim();

function withBullets(r: Resume, at: Loc, f: (bullets: string[]) => string[] | null): Resume | null {
  if (at.s === 'bullet') {
    const i = r.experience.findIndex((x) => roleKey(x) === at.role);
    if (i < 0) return null;
    const next = f(r.experience[i].bullets);
    if (!next || next.length === 0) return null;
    return { ...r, experience: r.experience.map((x, k) => (k === i ? { ...x, bullets: next } : x)) };
  }
  if (at.s === 'xbullet') {
    const i = (r.extras ?? []).findIndex((x) => entryKey(x) === at.entry);
    if (i < 0) return null;
    const next = f(r.extras![i].bullets);
    if (!next || next.length === 0) return null;
    return { ...r, extras: r.extras!.map((x, k) => (k === i ? { ...x, bullets: next } : x)) };
  }
  return null;
}

/**
 * Applies one edit to the résumé as it is now. Lines are found by their words, so an edit
 * still lands after the person reorders things; null when its line has changed or gone.
 */
export function applyAgentEdit(r: Resume, e: AgentEdit): Resume | null {
  const { at } = e;
  const items = r.experience.length + (r.extras?.length ?? 0);
  switch (e.kind) {
    case 'order': {
      if (at.s !== 'sections') return null;
      const next: Resume = { ...r, sectionOrder: 'education-first' };
      if (at.order === 'standard') delete next.sectionOrder;
      return next;
    }
    case 'cut':
      if (at.s === 'summary') return same(r.summary, e.before[0]) ? { ...r, summary: '' } : null;
      if (at.s === 'skill') {
        const i = r.skills.findIndex((s) => same(s, e.before[0]));
        return i < 0 ? null : { ...r, skills: r.skills.filter((_, k) => k !== i) };
      }
      if (at.s === 'cert') {
        const cs = r.certifications ?? [];
        const i = cs.findIndex((s) => same(s, e.before[0]));
        if (i < 0) return null;
        const left = cs.filter((_, k) => k !== i);
        const next: Resume = { ...r, certifications: left };
        if (!left.length) delete next.certifications;
        return next;
      }
      if (at.s === 'role') {
        const i = r.experience.findIndex((x) => roleKey(x) === at.role);
        if (i < 0 || items <= 1) return null;
        return { ...r, experience: r.experience.filter((_, k) => k !== i) };
      }
      if (at.s === 'entry') {
        const xs = r.extras ?? [];
        const i = xs.findIndex((x) => entryKey(x) === at.entry);
        if (i < 0 || items <= 1) return null;
        const left = xs.filter((_, k) => k !== i);
        const next: Resume = { ...r, extras: left };
        if (!left.length) delete next.extras;
        return next;
      }
      return withBullets(r, at, (bs) => {
        const i = bs.findIndex((b) => same(b, e.before[0]));
        return i < 0 ? null : bs.filter((_, k) => k !== i);
      });
    case 'rewrite':
      if (at.s === 'summary') return same(r.summary, e.before[0]) ? { ...r, summary: e.after } : null;
      return withBullets(r, at, (bs) => {
        const i = bs.findIndex((b) => same(b, e.before[0]));
        return i < 0 ? null : bs.map((b, k) => (k === i ? e.after : b));
      });
    case 'merge':
      return withBullets(r, at, (bs) => {
        const idx = e.before.map((t) => bs.findIndex((b) => same(b, t)));
        if (idx.some((i) => i < 0)) return null;
        const first = Math.min(...idx);
        return bs.flatMap((b, k) => (k === first ? [e.after] : idx.includes(k) ? [] : [b]));
      });
    case 'move':
      return withBullets(r, at, (bs) => {
        const i = bs.findIndex((b) => same(b, e.before[0]));
        if (i < 0) return null;
        const rest = bs.filter((_, k) => k !== i);
        rest.splice(Math.min(e.to ?? 0, rest.length), 0, bs[i]);
        return rest;
      });
    case 'add':
      if (at.s === 'skill') return r.skills.some((x) => same(x, e.after)) ? null : { ...r, skills: [...r.skills, e.after] };
      if (at.s === 'cert') {
        const cs = r.certifications ?? [];
        return cs.some((x) => same(x, e.after)) ? null : { ...r, certifications: [...cs, e.after] };
      }
      if (at.s === 'entry') {
        if (!e.entry || (r.extras ?? []).some((x) => entryKey(x) === at.entry)) return null;
        return { ...r, extras: [...(r.extras ?? []), e.entry] };
      }
      return withBullets(r, at, (bs) => (bs.some((b) => same(b, e.after)) ? null : [...bs, e.after]));
  }
}

/** Applies edits in order; each sees the résumé the previous ones left. */
export function applyAgentEdits(r: Resume, edits: AgentEdit[]): { resume: Resume; applied: boolean[] } {
  const applied = edits.map((e) => {
    const next = applyAgentEdit(r, e);
    if (next) r = next;
    return Boolean(next);
  });
  return { resume: r, applied };
}
