import { z } from 'zod';
import { hasNumber, numbersIn } from './verify-tailoring';
import { newNames } from './review-fixes';
import type { Letter } from './letter-schema';

/** Cold emails and LinkedIn rewrites: model output shapes and the checks run on them. */

export const SITUATIONS = {
  'after-applying': 'I applied and want to reach the team',
  referral: 'Ask someone there for a referral',
  recruiter: 'Follow up with a recruiter',
  'no-posting': 'No job posted, ask about the team',
} as const;
export type Situation = keyof typeof SITUATIONS;
export const isSituation = (s: string): s is Situation => Object.hasOwn(SITUATIONS, s);

export const EmailSchema = z.object({
  subject: z.string().min(1),
  paragraphs: z.array(z.string().min(1)).min(1),
  facts: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
});

const Current = z.string().default('');

export const LinkedInSchema = z.object({
  identity: z.string().default(''),
  audit: z
    .array(z.object({ area: z.string().default('other'), problem: z.string().min(1), quote: Current }))
    .default([]),
  headline: z.object({ current: Current, suggested: z.array(z.string().min(1)).min(1) }),
  about: z.object({ current: Current, suggested: z.string().min(1) }),
  experience: z
    .array(z.object({ title: z.string(), company: z.string(), bullets: z.array(z.string()).default([]) }))
    .default([]),
  skills: z.array(z.string()).default([]),
});

export type Email = z.infer<typeof EmailSchema>;
export type LinkedIn = z.infer<typeof LinkedInSchema>;

/** What is stored: the model's output plus what the code checked. */
export type StoredEmail = Email & {
  situation: Situation;
  greeting: string;
  name: string;
  unsupportedNumbers: string[];
};
export type StoredLinkedIn = LinkedIn & {
  fromLinkedIn: boolean;
  unsupportedNumbers: string[];
  removedSkills: string[];
  removedRoles: string[];
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Numbers in the text that the person's own material never states. Flagged, never rewritten. */
export function unsupportedNumbers(texts: string[], source: string): string[] {
  const src = source.toLowerCase();
  return [...new Set(texts.flatMap(numbersIn))].filter((n) => !hasNumber(src, n));
}

/** The app writes the greeting so the model can never invent a name: only the first word the person typed. */
export function greetingFor(to: string): string {
  const first = to.trim().split(/[\s,(]/)[0]?.replace(/[^\p{L}'-]/gu, '');
  return first ? `Hi ${first},` : 'Hello,';
}

/** "DANA OKAFOR" → "Dana Okafor"; a name already in mixed case is left alone. */
export function displayName(name: string): string {
  return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : name;
}

export function emailWords(e: Pick<Email, 'paragraphs'>): number {
  return e.paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
}

/**
 * Enforced in code, not left to the prompt: skills and roles absent from the person's material
 * are removed, audit quotes that are not in their LinkedIn text are dropped (it must quote them,
 * not paraphrase), and numbers they never stated are flagged.
 */
export function verifyLinkedIn(
  out: LinkedIn,
  resumeSource: string,
  linkedinText: string,
): Omit<StoredLinkedIn, 'fromLinkedIn'> {
  const src = norm(`${resumeSource}\n${linkedinText}`);
  const li = norm(linkedinText);
  const removedSkills = out.skills.filter((s) => !src.includes(norm(s)));
  // Both the title and the employer must be the person's own: "CEO, Acme" is not supported by "Engineer, Acme".
  const real = (r: { title: string; company: string }) => src.includes(norm(r.company)) && src.includes(norm(r.title));
  const removedRoles = out.experience.filter((r) => !real(r)).map((r) => `${r.title}, ${r.company}`);
  const experience = out.experience.filter(real);
  const audit = out.audit.map((a) => (a.quote && !li.includes(norm(a.quote)) ? { ...a, quote: '' } : a));
  // "Current" text shown back to the person must really be theirs.
  const headline = { ...out.headline, current: li.includes(norm(out.headline.current)) ? out.headline.current : '' };
  const about = { ...out.about, current: li.includes(norm(out.about.current)) ? out.about.current : '' };

  // Numbers are checked against the résumé alone: a profile claim the résumé never makes gets flagged, not amplified.
  const written = [out.identity, ...out.audit.map((a) => a.problem), ...headline.suggested, about.suggested, ...experience.flatMap((r) => r.bullets)];
  return {
    ...out,
    audit,
    headline,
    about,
    experience,
    skills: out.skills.filter((s) => src.includes(norm(s))),
    unsupportedNumbers: unsupportedNumbers(written, resumeSource),
    removedSkills,
    removedRoles,
  };
}

/** What is stored for a cover letter: the model's text plus what the code checked. */
export type StoredLetter = Letter & { unsupportedNumbers: string[]; unsupportedNames: string[] };

/**
 * Cover letters go to employers, so the code checks them like everything else: numbers and
 * names the person's material never states are flagged (never rewritten), the signature is the
 * résumé's name, and a greeting naming anyone the posting doesn't is replaced. The posting's
 * description never counts as source for the letter body: that is where stuffed skills come from.
 */
const NEGATION = /\b(not|no|never|without|lack|lacks|yet to)\b|n't\b/i;

/**
 * Blanks clauses that say the person lacks something ("I have not used Kafka"), so naming a
 * gap honestly, as core/cover-letter.md allows, isn't flagged as a claim. Clauses split at
 * ; , dashes, "but", "though" and sentence ends, so "not SAP, but I ran Kafka" still flags Kafka.
 * A negation carries over commas only into short list items ("not Kafka, Kubernetes, or Terraform").
 * Letters become 'x' and punctuation stays, so newNames still sees where sentences start.
 */
export function withoutDisclaimers(text: string): string {
  const blank = (piece: string) => piece.replace(/[\p{L}\p{N}]/gu, 'x');
  const listItem = (piece: string) => piece.trim().split(/\s+/).length <= 4 && !/\b(I|we|my)\b/.test(piece);
  let negating = false;
  return text
    .split(/([;,\u2014\u2013]|\bbut\b|\bthough\b|(?<=[.!?])\s)/i)
    .map((piece, i, all) => {
      if (i % 2 === 1) {
        if (piece !== ',') negating = false; // any other boundary can change polarity
        return piece;
      }
      if (NEGATION.test(piece) && !/\bnot only\b/i.test(piece)) negating = true;
      else if (!(negating && listItem(piece))) negating = false;
      return negating ? blank(piece) : piece;
    })
    .join('');
}

export function verifyLetter(
  letter: Letter,
  source: string,
  job: { company: string; role: string; description: string },
  personName: string,
): StoredLetter {
  const posting = `${job.company}\n${job.role}`;
  const greetingSource = `${posting}\n${job.description}\nhiring team manager recruiter committee to whom it may concern`.toLowerCase();
  // Every capitalised word but the salutation and a title must come from the posting ("Ms." would hide "Patel" from newNames).
  const greetingNames = letter.greeting.replace(/^\s*(dear|hi|hello)\b/i, '').match(/\p{Lu}[\p{L}'-]*/gu) ?? [];
  const greetingOk = greetingNames.every((w) => /^(Mr|Ms|Mrs|Mx|Dr)$/.test(w) || greetingSource.includes(w.toLowerCase()));
  const greeting = greetingOk ? letter.greeting : `Dear ${job.company} Hiring Team,`;
  const bodySource = `${source}\n${posting}`.toLowerCase();
  const names = new Set(letter.paragraphs.flatMap((p) => newNames(bodySource, withoutDisclaimers(p))));
  // No name on file: keep the model's signature (the schema needs one) but flag it unless the source has it.
  const name = displayName(personName.trim()) || letter.name;
  if (!personName.trim() && !bodySource.includes(name.toLowerCase().trim())) names.add(name);
  return {
    ...letter,
    greeting,
    name,
    unsupportedNumbers: unsupportedNumbers(letter.paragraphs, source),
    unsupportedNames: [...names],
  };
}
