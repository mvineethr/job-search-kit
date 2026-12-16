import type { Resume } from './resume-schema';
import { addsNothing } from './review-fixes';

/**
 * "Add something else": the person types anything their résumé leaves out, the model
 * places it (bullets under existing roles, skills, certifications), and code keeps only
 * what their words say. Nothing is saved until they pick what to add; the editor then
 * applies it through its normal save.
 */

export type AddedBullet = { role: number; text: string };
export type Addition = { bullets: AddedBullet[]; skills: string[]; certifications: string[]; unplaced: string };

export const MAX_ADDITION_CHARS = 4000;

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
    const source = [words, target.title, target.company].join(' \n ').toLowerCase();
    if (addsNothing(source, text)) {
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
      if (!said.includes(lower)) {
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

  return { bullets: bullets.slice(0, 5), skills, certifications, unplaced, dropped };
}

/** Adds the picked items. Bullets go at the end of their role; nothing is reordered or removed. */
export function applyAddition(resume: Resume, add: Pick<Addition, 'bullets' | 'skills' | 'certifications'>): Resume {
  const experience = resume.experience.map((r, i) => {
    const extra = add.bullets.filter((b) => b.role === i).map((b) => b.text);
    return extra.length ? { ...r, bullets: [...r.bullets, ...extra] } : r;
  });
  const merge = (have: string[], more: string[]) => {
    const lower = new Set(have.map((s) => s.toLowerCase()));
    return [...have, ...more.filter((s) => !lower.has(s.toLowerCase()))];
  };
  const certifications = merge(resume.certifications ?? [], add.certifications);
  return {
    ...resume,
    experience,
    skills: merge(resume.skills, add.skills),
    ...(certifications.length ? { certifications } : {}),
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
