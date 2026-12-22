import { z } from 'zod';

/** The literal marker used wherever a real number is missing. Never invent one. */
export const METRIC_NEEDED = '[METRIC NEEDED]';

/**
 * Exact headings required by core/ats-rules.md. The UI must never let a user
 * rename a section — ATS parsers look for these literal strings.
 */
export const SECTION_HEADINGS = [
  'Summary',
  'Skills',
  'Experience',
  'Education',
  'Certifications',
] as const;

/**
 * Strict on what makes a résumé a résumé (a name, roles with bullets), lenient on
 * what real résumés genuinely omit. Many have no summary; some give no dates for a
 * role. Rejecting those made valid résumés fail to parse entirely, which then broke
 * tailoring downstream — so absent-but-legitimate fields default to empty instead.
 */
const RoleSchema = z.object({
  title: z.string().min(1),
  company: z.string().min(1),
  location: z.string().optional(),
  start: z.string().default(''), // "Mar 2022", or empty when the résumé gives none
  end: z.string().default(''), // "Present"
  bullets: z.array(z.string().min(1)).min(1),
});

/**
 * Sections beyond Experience, for projects, capstones, volunteering and campus work. The
 * headings come from this fixed list (core/ats-rules.md); the schema itself accepts any
 * heading so a model's odd spelling can't fail a whole parse, and code that adds entries
 * checks the list.
 */
export const EXTRA_SECTIONS = ['Projects', 'Volunteer Experience', 'Campus Involvement', 'Additional Experience'] as const;

const EntrySchema = z.object({
  // Any heading parses; one outside the list becomes the catch-all, so exports stay ATS-safe.
  section: z
    .string()
    .min(1)
    .transform((s) => EXTRA_SECTIONS.find((x) => x.toLowerCase() === s.trim().toLowerCase()) ?? 'Additional Experience'),
  title: z.string().min(1), // "Airport Case Study (DFW)", "Indian Student Association"
  org: z.string().optional(), // "Capstone project", "University of North Texas"
  start: z.string().default(''),
  end: z.string().default(''),
  bullets: z.array(z.string().min(1)).min(1),
});

const EducationSchema = z.object({
  degree: z.string().min(1),
  school: z.string().min(1),
  year: z.string().optional(),
});

export const ResumeSchema = z.object({
  name: z.string().min(1),
  targetTitle: z.string().optional(),
  contact: z.object({
    location: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    linkedin: z.string().optional(),
  }),
  summary: z.string().default(''), // many résumés have none
  skills: z.array(z.string().min(1)).default([]),
  /** Skills the person rated "tried it": shown only under this label, never as experience. Set by code, not the model. */
  workingKnowledge: z.array(z.string().min(1)).optional(),
  // Empty for a student or new grad with no jobs yet; then projects or campus work carry it (refined below).
  experience: z.array(RoleSchema).default([]),
  education: z.array(EducationSchema).default([]),
  certifications: z.array(z.string().min(1)).optional(),
  /** Projects, volunteering, campus involvement: shown after Experience, grouped by `section`. */
  extras: z.array(EntrySchema).optional(),
  /** The look the person picked; none = Modern. Lenient: an unknown value falls back rather than failing a parse. */
  design: z.enum(['modern', 'classic', 'compact']).optional().catch(undefined),
  /** Students and new grads lead with Education, then Skills and Projects, then Experience. None = the usual order. */
  sectionOrder: z.enum(['education-first']).optional().catch(undefined),
}).refine((r) => r.experience.length > 0 || (r.extras?.length ?? 0) > 0, {
  path: ['experience'],
  message: 'A résumé needs a role or a project, volunteer or campus entry.',
});

export type Resume = z.infer<typeof ResumeSchema>;
export type Design = NonNullable<Resume['design']>;
export const DESIGNS: { id: Design; label: string }[] = [
  { id: 'modern', label: 'Modern' },
  { id: 'classic', label: 'Classic' },
  { id: 'compact', label: 'Compact' },
];
/** The `.resume` element's classes: the design the person picked, else Modern. */
export const resumeClass = (r: Pick<Resume, 'design'>) => `resume design-${r.design ?? 'modern'}`;
export type Role = z.infer<typeof RoleSchema>;
export type Entry = z.infer<typeof EntrySchema>;

/** Extra entries grouped by section, in the order each section first appears. */
export function extraGroups<T extends { section: string }>(extras: T[] | undefined): { section: string; items: { entry: T; index: number }[] }[] {
  const groups: { section: string; items: { entry: T; index: number }[] }[] = [];
  (extras ?? []).forEach((entry, index) => {
    let g = groups.find((x) => x.section === entry.section);
    if (!g) groups.push((g = { section: entry.section, items: [] }));
    g.items.push({ entry, index });
  });
  return groups;
}
