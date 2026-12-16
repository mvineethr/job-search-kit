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
    expect(keepAddition(priya, words, null)).toEqual({ bullets: [], skills: [], certifications: [], unplaced: '', dropped: 0 });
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
