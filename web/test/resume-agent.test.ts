import { describe, it, expect } from 'vitest';
import priyaJson from './fixtures/priya.json';
import { ResumeSchema, type Resume } from '@/lib/resume-schema';
import { loadPrompt } from '@/lib/prompts';
import {
  agentMessage,
  applyAgentEdits,
  estimatePages,
  keepAgentEdits,
  labelledResume,
  linesOver,
  parseId,
  personWords,
  suggestPages,
} from '@/lib/resume-agent';

const priya = ResumeSchema.parse(priyaJson);
const today = new Date('2026-12-22');

/** Priya with a third, older role of three bullets, so there is something to cut. */
const long: Resume = {
  ...priya,
  experience: [
    ...priya.experience,
    {
      title: 'Systems Administrator',
      company: 'Brightline Hosting',
      location: 'Chennai',
      start: 'Jul 2015',
      end: 'May 2019',
      bullets: [
        'Ran backups for 200 customer servers.',
        'Wrote shell scripts to rotate logs.',
        'Answered the night support queue.',
      ],
    },
  ],
};

describe('the prompt and the message', () => {
  it('has a prompt in core/', () => {
    expect(loadPrompt('resume-agent')).toContain('You are **editing, not adding**');
  });

  it('labels every line the model may touch', () => {
    const m = labelledResume(long);
    expect(m).toContain('[S] SUMMARY: Site reliability engineer');
    expect(m).toContain('[K0] Kubernetes');
    expect(m).toContain('[R2] Systems Administrator at Brightline Hosting (Jul 2015 – May 2019)');
    expect(m).toContain('[R2.1] (1 line) Wrote shell scripts to rotate logs.');
    expect(m).toContain('[C0] Certified Kubernetes Administrator');
    expect(m).toContain('EDUCATION (do not edit)');
  });

  it('gives the page goal and lines to cut, and a first-look request when the person has not asked anything', () => {
    const m = agentMessage({ resume: long, pagesNow: 1.4, target: 1, chat: [], today });
    expect(m).toContain('PAGES NOW: about 1.4');
    expect(m).toContain('PAGE GOAL: 1');
    expect(m).toContain(`LINES TO CUT: ${linesOver(1.4, 1)}`);
    expect(m).toContain('MY REQUEST:\nFirst look');
    expect(m).toContain('JOB POSTING:\n(none)');
  });

  it("puts the person's latest line as the request and earlier turns as history", () => {
    const m = agentMessage({
      resume: priya,
      pagesNow: 1,
      target: 1,
      chat: [
        { who: 'me', text: 'Make it shorter' },
        { who: 'ai', text: 'Cut two bullets.' },
        { who: 'me', text: 'Put the Kubernetes work first' },
      ],
      today,
    });
    expect(m).toContain('CONVERSATION SO FAR:\nME: Make it shorter\nYOU: Cut two bullets.');
    expect(m).toContain('MY REQUEST:\nPut the Kubernetes work first');
  });

  it("counts only the person's own lines as their words", () => {
    expect(personWords('note', [{ who: 'me', text: 'a' }, { who: 'ai', text: 'b' }])).toBe('note\na');
  });
});

describe('page length', () => {
  it('estimates a short résumé under a page and grows with bullets', () => {
    expect(estimatePages(priya)).toBeLessThan(1);
    const padded = { ...priya, experience: priya.experience.map((r) => ({ ...r, bullets: Array(12).fill('x'.repeat(150)) })) };
    expect(estimatePages(padded)).toBeGreaterThan(1.5);
  });
  it('suggests one page under ten years and two from ten', () => {
    expect(suggestPages(priya, today)).toBe(1); // Jun 2019 → 7 years
    expect(suggestPages(long, today)).toBe(2); // Jul 2015 → 11 years
  });
  it('asks for no cuts when it fits', () => {
    expect(linesOver(0.9, 1)).toBe(0);
    expect(linesOver(2, 1)).toBeGreaterThan(45);
  });
});

describe('parseId', () => {
  it('reads ids and rejects ones that name nothing', () => {
    expect(parseId(long, 'R2.1')).toEqual({ s: 'bullet', i: 2, j: 1 });
    expect(parseId(long, '[r0]')).toEqual({ s: 'role', i: 0 });
    expect(parseId(long, 'S')).toEqual({ s: 'summary' });
    expect(parseId(long, 'R9.0')).toBeNull();
    expect(parseId(long, 'X0')).toBeNull();
    expect(parseId(long, 'K99')).toBeNull();
    expect(parseId(long, 'Q1')).toBeNull();
  });
});

describe('keepAgentEdits', () => {
  it('keeps cuts, faithful rewrites, merges and moves', () => {
    const out = keepAgentEdits(
      long,
      {
        read: 'An SRE aiming at senior SRE roles.',
        reply: 'Trimmed the oldest job.',
        edits: [
          { do: 'cut', id: 'R2.2', why: 'Old' },
          { do: 'rewrite', id: 'R2.0', text: 'Ran backups for 200 customer servers', why: 'Tighter' },
          { do: 'merge', ids: ['R0.0', 'R0.1'], text: 'Rebuilt the deployment pipeline across 40 services, cutting median deploy time from 34 minutes to 6; led incident response for the 2024 regional outage.', why: 'Same work' },
          { do: 'move', id: 'R1.1', to: 0, why: 'Most relevant' },
          { do: 'cut', id: 'K6', why: 'Generic' },
        ],
      },
      '',
      today,
    );
    expect(out.edits.map((e) => e.kind)).toEqual(['cut', 'rewrite', 'merge', 'move', 'cut']);
    expect(out.dropped).toBe(0);
    expect(out.read).toBe('An SRE aiming at senior SRE roles.');
    expect(out.edits[0]).toMatchObject({ before: ['Answered the night support queue.'], where: 'Systems Administrator · Brightline Hosting' });
  });

  it('drops edits that add a number, a name or an outcome', () => {
    const out = keepAgentEdits(
      long,
      {
        edits: [
          { do: 'rewrite', id: 'R2.1', text: 'Wrote Python scripts to rotate logs.', why: '' },
          { do: 'rewrite', id: 'R2.0', text: 'Ran backups for 250 customer servers.', why: '' },
          { do: 'rewrite', id: 'R2.1', text: 'Wrote shell scripts to rotate logs, reducing disk alerts.', why: '' },
          { do: 'rewrite', id: 'S', text: 'Site reliability engineer with 15 years running production infrastructure.', why: '' },
        ],
      },
      '',
      today,
    );
    expect(out.edits).toEqual([]);
    expect(out.dropped).toBe(4);
  });

  it('lets the summary claim years the dates support', () => {
    const out = keepAgentEdits(
      long,
      { edits: [{ do: 'rewrite', id: 'S', text: 'Site reliability engineer with 11 years running production infrastructure.' }] },
      '',
      today,
    );
    expect(out.edits).toHaveLength(1);
  });

  it("uses the person's chat words as source for their own role, not another", () => {
    const words = 'At Brightline I also set up Nagios monitoring for the customer servers.';
    const out = keepAgentEdits(
      long,
      {
        edits: [
          { do: 'add', id: 'R2', text: 'Set up Nagios monitoring for the customer servers.' },
          { do: 'add', id: 'R0', text: 'Set up Nagios monitoring for the customer servers.' },
          { do: 'add', id: 'R1', text: 'Built a Datadog dashboard.' },
        ],
      },
      words,
      today,
    );
    expect(out.edits).toHaveLength(1);
    expect(out.edits[0]).toMatchObject({ kind: 'add', at: { s: 'bullet' }, where: 'Systems Administrator · Brightline Hosting' });
  });

  it('never empties a role, removes the last role, or touches a line twice', () => {
    const out = keepAgentEdits(
      priya,
      {
        edits: [
          { do: 'cut', id: 'R0.0' },
          { do: 'cut', id: 'R0.1' }, // would empty role 0
          { do: 'cut', id: 'R1' },
          { do: 'cut', id: 'R0' }, // would leave no role
          { do: 'rewrite', id: 'R0.0', text: 'Rebuilt the deployment pipeline across 40 services.' }, // already cut
          { do: 'move', id: 'R1.1', to: 1 }, // same place
          { do: 'merge', ids: ['R0.1', 'R1.0'], text: 'x' }, // two roles
        ],
      },
      '',
      today,
    );
    expect(out.edits.map((e) => `${e.kind}:${e.before[0]}`)).toEqual([
      `cut:${priya.experience[0].bullets[0]}`,
      'cut:Site Reliability Engineer at Halcyon Payments',
    ]);
    expect(out.dropped).toBe(5);
  });

  it('survives junk', () => {
    expect(keepAgentEdits(priya, null, '').edits).toEqual([]);
    expect(keepAgentEdits(priya, { edits: [null, 3, { do: 'explode', id: 'S' }] }, '').dropped).toBe(3);
  });
});

describe('applyAgentEdits', () => {
  it('applies by content, so edits land after the person reorders roles', () => {
    const { edits } = keepAgentEdits(
      long,
      {
        edits: [
          { do: 'cut', id: 'R2.2' },
          { do: 'move', id: 'R1.1', to: 0 },
          { do: 'merge', ids: ['R2.0', 'R2.1'], text: 'Ran backups for 200 customer servers and wrote shell scripts to rotate logs.' },
          { do: 'cut', id: 'K6' },
          { do: 'rewrite', id: 'S', text: 'Site reliability engineer running production infrastructure for payments and logistics platforms.' },
        ],
      },
      '',
      today,
    );
    expect(edits).toHaveLength(5);
    const reordered = { ...long, experience: [...long.experience].reverse() };
    const { resume, applied } = applyAgentEdits(reordered, edits);
    expect(applied).toEqual([true, true, true, true, true]);
    const brightline = resume.experience.find((r) => r.company === 'Brightline Hosting')!;
    expect(brightline.bullets).toEqual(['Ran backups for 200 customer servers and wrote shell scripts to rotate logs.']);
    expect(resume.experience.find((r) => r.company === 'Halcyon Payments')!.bullets[0]).toMatch(/^Introduced error-budget/);
    expect(resume.skills).not.toContain('CI/CD');
    expect(resume.summary).toMatch(/^Site reliability engineer running/);
    expect(ResumeSchema.safeParse(resume).success).toBe(true);
  });

  it('skips an edit whose line has changed', () => {
    const { edits } = keepAgentEdits(long, { edits: [{ do: 'cut', id: 'R2.0' }] }, '', today);
    const edited = { ...long, experience: long.experience.map((r, i) => (i === 2 ? { ...r, bullets: ['Changed.', ...r.bullets.slice(1)] } : r)) };
    expect(applyAgentEdits(edited, edits).applied).toEqual([false]);
  });

  it('cuts a whole role and the last certification cleanly', () => {
    const { edits } = keepAgentEdits(long, { edits: [{ do: 'cut', id: 'R2' }, { do: 'cut', id: 'C0' }] }, '', today);
    const { resume } = applyAgentEdits(long, edits);
    expect(resume.experience).toHaveLength(2);
    expect(resume.certifications).toBeUndefined();
  });
});
