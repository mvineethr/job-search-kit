import { NAV } from './nav';

/** One row of the Ctrl K palette. */
export type Command = { group: 'Go to' | 'Jobs' | 'Résumés' | 'Openings'; label: string; hint?: string; href: string };

export type SearchData = {
  jobs: { id: string; role: string; company: string }[];
  resumes: { id: string; title: string; parent_id: string | null }[];
};

const PAGES: Command[] = [
  ...NAV.filter((n) => !n.soon).map((n) => ({ group: 'Go to' as const, label: n.label, href: n.href })),
  { group: 'Go to', label: 'Openings', href: '/jobs/openings' },
  { group: 'Go to', label: 'Notifications', href: '/notifications' },
  { group: 'Go to', label: 'Add a job to tailor for', href: '/jobs' },
  { group: 'Go to', label: 'Build a résumé from scratch', href: '/start/build' },
  { group: 'Go to', label: 'Check what an ATS sees', href: '/ats-check' },
  { group: 'Go to', label: 'Profile', href: '/start' },
  { group: 'Go to', label: 'Settings', href: '/settings' },
];

/** Every word typed must appear somewhere in the label or hint. */
const hits = (c: Command, words: string[]) => {
  const hay = `${c.label} ${c.hint ?? ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
};

export function commands(data: SearchData | null, query: string, max = 12): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all: Command[] = [
    ...PAGES,
    ...(data?.jobs ?? []).map((j) => ({ group: 'Jobs' as const, label: j.role, hint: j.company, href: `/jobs/${j.id}` })),
    ...(data?.resumes ?? []).map((r) => ({
      group: 'Résumés' as const,
      label: r.title,
      hint: r.parent_id ? 'Tailored' : 'Master',
      href: `/resume/${r.id}`,
    })),
  ];
  const found = words.length ? all.filter((c) => hits(c, words)) : all.filter((c) => c.group === 'Go to');
  const out = found.slice(0, max);
  if (words.length) {
    out.push({ group: 'Openings', label: `Search openings for “${query.trim()}”`, href: `/jobs/openings?q=${encodeURIComponent(query.trim())}` });
  }
  return out;
}
