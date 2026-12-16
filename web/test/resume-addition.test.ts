import { describe, it, expect } from 'vitest';
import priyaJson from './fixtures/priya.json';
import { ResumeSchema } from '@/lib/resume-schema';
import { additionMessage, applyAddition, keepAddition } from '@/lib/resume-addition';
import { loadPrompt } from '@/lib/prompts';

const priya = ResumeSchema.parse(priyaJson);
const words =
  'At Meridian I also wrote on-call runbooks for the payments team. I passed the AWS Certified Solutions Architect exam. I use Grafana daily.';

describe('additionMessage', () => {
  it('numbers the roles and lists what the résumé already has', () => {
    const m = additionMessage(priya, words);
    expect(m).toContain('0. Senior Site Reliability Engineer at Meridian Freight');
    expect(m).toContain('1. Site Reliability Engineer at Halcyon Payments');
    expect(m).toContain('CERTIFICATIONS: Certified Kubernetes Administrator');
    expect(m).toContain(`MY WORDS:\n${words}`);
  });
  it('has a prompt in core/', () => {
    expect(loadPrompt('resume-addition')).toContain('placing and rephrasing, not adding');
  });
});

describe('keepAddition', () => {
  it('keeps bullets, skills and certifications the words support', () => {
    const out = keepAddition(priya, words, {
      bullets: [{ role: 0, text: 'Wrote on-call runbooks for the payments team' }],
      skills: ['Grafana'],
      certifications: ['AWS Certified Solutions Architect'],
      unplaced: '',
    });
    expect(out.bullets).toEqual([{ role: 0, text: 'Wrote on-call runbooks for the payments team' }]);
    expect(out.skills).toEqual(['Grafana']);
    expect(out.certifications).toEqual(['AWS Certified Solutions Architect']);
    expect(out.dropped).toBe(0);
  });

  it('drops invented numbers, unknown roles and skills not in the words', () => {
    const out = keepAddition(priya, words, {
      bullets: [
        { role: 0, text: 'Wrote 12 on-call runbooks for the payments team' },
        { role: 7, text: 'Wrote on-call runbooks' },
        { role: '0', text: 'Wrote on-call runbooks' },
      ],
      skills: ['Datadog', 'Kubernetes'],
      certifications: [],
    });
    expect(out.bullets).toEqual([]);
    expect(out.skills).toEqual([]); // Datadog unsaid, Kubernetes already listed
    expect(out.dropped).toBe(4);
  });

  it('survives junk from the model', () => {
    expect(keepAddition(priya, words, null)).toEqual({ bullets: [], entries: [], skills: [], certifications: [], unplaced: '', dropped: 0 });
    expect(keepAddition(priya, words, { bullets: 'x', skills: [3], unplaced: 5 }).bullets).toEqual([]);
  });
});

describe('applyAddition', () => {
  it('appends to the right role and merges without duplicates', () => {
    const next = applyAddition(priya, {
      bullets: [{ role: 1, text: 'Wrote runbooks' }],
      skills: ['Grafana', 'aws'],
      certifications: ['AWS Certified Solutions Architect'],
    });
    expect(next.experience[1].bullets.at(-1)).toBe('Wrote runbooks');
    expect(next.experience[0]).toBe(priya.experience[0]);
    expect(next.skills).toEqual([...priya.skills, 'Grafana']);
    expect(next.certifications).toEqual(['Certified Kubernetes Administrator', 'AWS Certified Solutions Architect']);
    expect(priya.experience[1].bullets).not.toContain('Wrote runbooks');
  });
});

describe('evidenceFor', () => {
  it('backs a role only with sentences naming its company, when companies are named', () => {
    const w = 'At Meridian I wrote runbooks. At Halcyon I ran game days.';
    const out = keepAddition(priya, w, {
      bullets: [
        { role: 1, text: 'Wrote runbooks' },
        { role: 1, text: 'Ran game days' },
      ],
    });
    expect(out.bullets).toEqual([{ role: 1, text: 'Ran game days' }]);
  });
});

describe('entries (projects, campus, volunteer)', () => {
  const pasted = `CAPSTONE PROJECT
Airport Case Study (DFW)	January 2026 – May 2026
• Analyzed seven years of passenger, cargo and aircraft movement data to identify demand patterns.
• Built Excel-based analytical models using CAGR and forecasting techniques.
CAMPUS INVOLVEMENT
Indian Student Association (ISA) — Event Management & Operations  fall 2022-spring 2026
• Supported planning and execution of university events, coordinating logistics and volunteers.`;

  it('keeps entries the words support, in a fixed section, with their own bullets only', () => {
    const out = keepAddition(priya, pasted, {
      entries: [
        {
          section: 'projects',
          title: 'Airport Case Study (DFW)',
          org: 'Capstone project',
          start: 'January 2026',
          end: 'May 2026',
          bullets: [
            'Analyzed seven years of passenger, cargo and aircraft movement data to identify demand patterns',
            'Built Excel-based analytical models using CAGR and forecasting techniques',
            'Coordinated logistics and volunteers for university events', // belongs to the ISA entry
          ],
        },
        {
          section: 'Student Life',
          title: 'Indian Student Association (ISA)',
          org: 'Event Management & Operations',
          start: 'Fall 2022',
          end: 'Spring 2027',
          bullets: ['Supported planning and execution of university events, coordinating logistics and volunteers'],
        },
      ],
    });
    expect(out.entries).toHaveLength(2);
    const [cap, isa] = out.entries;
    expect(cap).toMatchObject({ section: 'Projects', org: 'Capstone project', start: 'January 2026', end: 'May 2026' });
    expect(cap.bullets).toHaveLength(2);
    expect(isa.section).toBe('Additional Experience'); // not in the list, so the catch-all
    expect(isa.end).toBe(''); // 2027 was never written
    expect(out.dropped).toBe(1);
  });

  it('drops an entry with an invented title or no surviving bullet', () => {
    const out = keepAddition(priya, pasted, {
      entries: [
        { section: 'Projects', title: 'Kaggle Competition', bullets: ['Won first place'] },
        { section: 'Projects', title: 'Airport Case Study (DFW)', bullets: ['Cut costs by 40%'] },
      ],
    });
    expect(out.entries).toEqual([]);
  });

  it('appends entries to extras', () => {
    const entry = { section: 'Projects' as const, title: 'Airport Case Study (DFW)', start: '', end: '', bullets: ['Built models'] };
    expect(applyAddition(priya, { bullets: [], skills: [], certifications: [], entries: [entry] }).extras).toEqual([entry]);
  });
});

describe('entry checks from review', () => {
  it('keeps Present only when the words say so', () => {
    const e = { section: 'Projects', title: 'Food bank', end: 'Present', bullets: ['Sorted donations'] };
    expect(keepAddition(priya, 'Food bank: sorted donations', { entries: [e] }).entries[0].end).toBe('');
    expect(keepAddition(priya, 'Food bank, 2024 to present: sorted donations', { entries: [e] }).entries[0].end).toBe('Present');
  });
  it('maps an unknown parsed heading to the catch-all', () => {
    const r = ResumeSchema.parse({ ...priyaJson, extras: [{ section: 'cool stuff', title: 'X', bullets: ['y'] }, { section: 'projects', title: 'Z', bullets: ['w'] }] });
    expect(r.extras?.map((x) => x.section)).toEqual(['Additional Experience', 'Projects']);
  });
});
