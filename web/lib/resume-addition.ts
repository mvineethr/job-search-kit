import { EXTRA_SECTIONS, type Entry, type Resume } from './resume-schema';
import { addsNothing } from './review-fixes';
import { numbersIn } from './verify-tailoring';

/**
 * "Add something else": the person types anything their résumé leaves out, the model
 * places it (bullets under existing roles, new project/volunteer/campus entries, skills,
 * certifications), and code keeps only
 * what their words say. Nothing is saved until they pick what to add; the editor then
 * applies it through its normal save.
 */

export type AddedBullet = { role: number; text: string };
/**
 * True when the person's words name the skill as a whole word, not after "never", "not" or "no"
 * ("Go" is not in "going"; "I've never used Kubernetes" does not claim Kubernetes).
 */
export function saysSkill(said: string, skill: string): boolean {
  const esc = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\w+#.])${esc}(?![\\w+#])`, 'gi');
  for (const m of said.matchAll(re)) {
    const lead = said.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
    if (!/\b(never|not|no|without|haven't|hasn't|didn't|don't|can't|cannot)\b[^.;!?]*$/.test(lead)) return true;
  }
  return false;
}

export type Addition = { bullets: AddedBullet[]; entries: Entry[]; skills: string[]; certifications: string[]; unplaced: string };

export const MAX_ADDITION_CHARS = 8000; // a pasted capstone plus two clubs is ~2,700

/** The user message for core/resume-addition.md. */
export function additionMessage(resume: Resume, words: string): string {
  const roles = resume.experience.map(
    (r, i) => `${i}. ${r.title} at ${r.company}${r.start || r.end ? ` (${[r.start, r.end].filter(Boolean).join(' – ')})` : ''}`,
  );
  return [
    `ROLES:\n${roles.join('\n')}`,
    `SKILLS: ${resume.skills.join(', ') || '(none)'}`,
    `CERTIFICATIONS: ${(resume.certifications ?? []).join(', ') || '(none)'}`,
    '',
    `MY WORDS:\n${words.trim()}`,
  ].join('\n');
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Keeps what the person's words support. A bullet must name a real role and claim no
 * number, name or outcome that their words, that role's title and company lack; skills and
 * certifications must be written in their words and not already on the résumé.
 */
export function keepAddition(resume: Resume, words: string, raw: unknown): Addition & { dropped: number } {
  const out = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const said = words.toLowerCase();
  let dropped = 0;

  const bullets: AddedBullet[] = [];
  const seen = new Set(resume.experience.flatMap((r) => r.bullets.map((b) => b.toLowerCase())));
  for (const b of Array.isArray(out.bullets) ? out.bullets : []) {
    const role = (b as AddedBullet)?.role;
    const text = typeof (b as AddedBullet)?.text === 'string' ? clean((b as AddedBullet).text) : '';
    const target = Number.isInteger(role) ? resume.experience[role] : undefined;
    if (!target || !text || seen.has(text.toLowerCase())) {
      if (text) dropped++;
      continue;
    }
    const evidence = evidenceFor(resume, role, words);
    const source = [evidence, target.title, target.company].join(' \n ').toLowerCase();
    if (addsNothing(source, text) && saysMostly(evidence, text)) {
      seen.add(text.toLowerCase());
      bullets.push({ role, text });
    } else dropped++;
  }

  const pick = (xs: unknown, have: string[]) => {
    const already = new Set(have.map((s) => s.toLowerCase().trim()));
    const kept: string[] = [];
    for (const x of Array.isArray(xs) ? xs : []) {
      if (typeof x !== 'string') continue;
      const s = clean(x);
      const lower = s.toLowerCase();
      if (!s || already.has(lower)) continue;
      if (!saysSkill(said, lower)) {
        dropped++;
        continue;
      }
      already.add(lower);
      kept.push(s);
    }
    return kept;
  };
  const skills = pick(out.skills, [...resume.skills, ...(resume.workingKnowledge ?? [])]);
  const certifications = pick(out.certifications, resume.certifications ?? []);
  const unplaced = typeof out.unplaced === 'string' ? clean(out.unplaced).slice(0, 400) : '';

  const entries: Entry[] = [];
  const rawEntries = (Array.isArray(out.entries) ? out.entries : []).slice(0, 8) as Record<string, unknown>[];
  const titles = rawEntries.map((e) => (typeof e?.title === 'string' ? clean(e.title).toLowerCase() : ''));
  rawEntries.forEach((e, i) => {
    const kept = keepEntry(e, words, titles, i);
    dropped += kept.dropped;
    if (kept.entry) entries.push(kept.entry);
  });

  return { bullets: bullets.slice(0, 5), entries, skills, certifications, unplaced, dropped };
}

const str = (x: unknown) => (typeof x === 'string' ? clean(x) : '');

/**
 * One new project, volunteer or campus entry. Its title and org must say only what the
 * person wrote; its bullets are checked against the part of their words from its title to
 * the next entry's title, so one club's work can't pass as another's. An entry with no
 * bullet left is dropped (a résumé entry needs one); a date is kept only if its numbers
 * are ones they wrote.
 */
function keepEntry(e: Record<string, unknown>, words: string, titles: string[], i: number): { entry?: Entry; dropped: number } {
  const said = words.toLowerCase();
  const fine = (t: string) => Boolean(t) && addsNothing(said, t) && saysMostly(words, t);
  const title = str(e?.title);
  const raw = Array.isArray(e?.bullets) ? e.bullets : [];
  if (!fine(title)) return { dropped: 1 };

  const at = said.indexOf(title.toLowerCase());
  const next = at < 0 ? -1 : Math.min(...titles.map((t, j) => (j !== i && t ? said.indexOf(t, at + 1) : -1)).filter((n) => n > at), said.length);
  const evidence = at < 0 ? words : words.slice(at, next);

  const org = str(e?.org);
  const source = [evidence, title, org].join(' \n ').toLowerCase();
  const seen = new Set<string>();
  const bullets: string[] = [];
  let dropped = 0;
  for (const b of raw) {
    const text = str(b);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    if (addsNothing(source, text) && saysMostly(evidence, text)) bullets.push(text);
    else dropped++;
  }
  if (bullets.length === 0) return { dropped: dropped + 1 };

  const had = new Set(numbersIn(words));
  const date = (x: unknown) => {
    const d = str(x).slice(0, 40);
    if (/^present$/i.test(d)) return /\b(present|current(ly)?|now|ongoing)\b/i.test(evidence) ? 'Present' : '';
    const ns = numbersIn(d);
    return ns.length && ns.every((n) => had.has(n)) ? d : '';
  };
  const section = EXTRA_SECTIONS.find((s) => s.toLowerCase() === str(e?.section).toLowerCase()) ?? 'Additional Experience';
  return {
    entry: { section, title, ...(org && fine(org) ? { org } : {}), start: date(e?.start), end: date(e?.end), bullets: bullets.slice(0, 8) },
    dropped,
  };
}

/**
 * True when most of a bullet's longer words (compared by their first 4 letters, so
 * "runbooks" matches "runbook") appear in the evidence: addsNothing checks numbers and names, not whether the
 * work itself was described for this role.
 */
export function saysMostly(evidence: string, bullet: string): boolean {
  const stems = (t: string) => (t.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((w) => w.slice(0, 4));
  const have = new Set(stems(evidence));
  const want = stems(bullet.replaceAll('[METRIC NEEDED]', ' '));
  return want.length === 0 || want.filter((w) => have.has(w)).length * 2 >= want.length;
}

/** A role's identity, so a suggestion still finds its role after the person reorders roles. */
export const roleKey = (r: { title: string; company: string }) => `${r.title}\u0000${r.company}`.toLowerCase();

/** The first word of a company name that is long enough to recognise ("Meridian" for "Meridian Freight"). */
const companyWord = (company: string) => company.toLowerCase().split(/[^\p{L}\p{N}]+/u).find((w) => w.length >= 3) ?? company.toLowerCase();

/**
 * The part of the person's words that can back a bullet for one role. When their sentences
 * name companies, a role gets only the sentences naming it, so work at one employer can't
 * pass as work at another; when no sentence names any, every word counts.
 */
export function evidenceFor(resume: Resume, role: number, words: string): string {
  const sentences = words.split(/(?<=[.!?\n])\s+/).filter((x) => x.trim());
  const names = (s: string, i: number) => s.toLowerCase().includes(companyWord(resume.experience[i].company));
  const tagged = sentences.filter((s) => resume.experience.some((_, i) => names(s, i)));
  if (tagged.length === 0) return words;
  return sentences.filter((s) => names(s, role)).join(' ');
}

/** Adds the picked items. Bullets go at the end of their role; nothing is reordered or removed. */
export function applyAddition(resume: Resume, add: Pick<Addition, 'bullets' | 'skills' | 'certifications'> & { entries?: Entry[] }): Resume {
  const experience = resume.experience.map((r, i) => {
    const extra = add.bullets.filter((b) => b.role === i).map((b) => b.text);
    return extra.length ? { ...r, bullets: [...r.bullets, ...extra] } : r;
  });
  const merge = (have: string[], more: string[]) => {
    const lower = new Set(have.map((s) => s.toLowerCase()));
    return [...have, ...more.filter((s) => !lower.has(s.toLowerCase()))];
  };
  const certifications = merge(resume.certifications ?? [], add.certifications);
  const extras = [...(resume.extras ?? []), ...(add.entries ?? [])];
  return {
    ...resume,
    experience,
    skills: merge(resume.skills, add.skills),
    ...(certifications.length ? { certifications } : {}),
    ...(extras.length ? { extras } : {}),
  };
}

/**
 * The side panel and the editor are siblings; the panel hands the editor a change through
 * this window event so undo and the save queue stay in one place (like review fixes).
 */
export const EDIT_EVENT = 'resume:apply-edit';
export type EditRequest = { edit: (r: Resume) => Resume; done: () => void };

/** True when an editor on the page took the change. */
export function requestEdit(edit: (r: Resume) => Resume): boolean {
  let taken = false;
  const detail: EditRequest = { edit, done: () => (taken = true) };
  window.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail })); // listeners run synchronously
  return taken;
}
