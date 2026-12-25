import { describe, it, expect } from 'vitest';
import priyaJson from './fixtures/priya.json';
import {
  bulletTips,
  keepNewBullets,
  keepNewSkills,
  keepRewrites,
  moveItem,
  moveRole,
  newRole,
  resumeChecklist,
  splitIntoBullets,
} from '@/lib/garage';
import { answersToResume, BuildAnswersSchema } from '@/lib/build-answers';
import { ResumeSchema, METRIC_NEEDED } from '@/lib/resume-schema';
import { loadPrompt } from '@/lib/prompts';
import { experienceMessage, rewriteMessage } from '@/lib/messages';

const priya = ResumeSchema.parse(priyaJson);
const pipeline = priya.experience[0].bullets[0];

describe('moveItem / moveRole', () => {
  it('moves an item and leaves the rest in order', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
  it('returns the same array for out-of-range or no-op moves', () => {
    const xs = ['a', 'b'];
    expect(moveItem(xs, 0, 0)).toBe(xs);
    expect(moveItem(xs, -1, 1)).toBe(xs);
    expect(moveItem(xs, 0, 5)).toBe(xs);
  });
  it('reorders roles without touching their bullets', () => {
    const moved = moveRole(priya, 0, 1);
    expect(moved.experience[1]).toEqual(priya.experience[0]);
    expect(moveRole(priya, 0, 0)).toBe(priya);
  });
});

describe('bulletTips', () => {
  it('has nothing to say about a strong bullet', () => {
    expect(bulletTips(pipeline)).toEqual([]);
  });
  it('flags duty openers, missing numbers and length', () => {
    const tips = bulletTips('Responsible for the build system');
    expect(tips.some((t) => t.startsWith('Starts with a duty'))).toBe(true);
    expect(tips.some((t) => t.startsWith('No number'))).toBe(true);
    expect(bulletTips('Did things')).toContainEqual(expect.stringMatching(/^Short/));
    expect(bulletTips(Array(45).fill('word').join(' ') + ' 3')).toContainEqual(expect.stringMatching(/^Long/));
  });
  it('names a gap instead of asking for a number twice', () => {
    const tips = bulletTips(`Cut review time by ${METRIC_NEEDED}`);
    expect(tips).toContainEqual(expect.stringMatching(/gap/));
    expect(tips.some((t) => t.startsWith('No number'))).toBe(false);
  });
});

describe('resumeChecklist', () => {
  it('ticks what a full résumé has and not what is missing', () => {
    const items = resumeChecklist(priya);
    expect(items.find((x) => x.label === 'Name and email')?.done).toBe(true);
    const bare = { ...priya, contact: {}, summary: '', education: [] };
    const after = resumeChecklist(bare);
    expect(after.find((x) => x.label === 'Name and email')?.done).toBe(false);
    expect(after.find((x) => x.label === 'A short summary')?.done).toBe(false);
    expect(after.find((x) => x.label === 'Education')?.done).toBe(false);
  });
});

describe('splitIntoBullets', () => {
  it('uses one bullet per line and strips list markers', () => {
    expect(splitIntoBullets('- ran the till\n• trained 3 new staff\n1. closed up.')).toEqual([
      'Ran the till',
      'Trained 3 new staff',
      'Closed up',
    ]);
  });
  it('splits a paragraph by sentence', () => {
    expect(splitIntoBullets('I ran the till. Then I trained 3 new staff.')).toEqual(['I ran the till', 'Then I trained 3 new staff']);
  });
  it('does not split after a title or company suffix', () => {
    expect(splitIntoBullets('Worked with Dr. Smith on trials. Joined Acme Inc. Later led a team.')).toEqual([
      'Worked with Dr. Smith on trials',
      'Joined Acme Inc. Later led a team',
    ]);
  });
  it('keeps decimals and abbreviations inside a sentence', () => {
    expect(splitIntoBullets('Cut load time to 1.5s on the e.g. home page')).toEqual(['Cut load time to 1.5s on the e.g. home page']);
  });
});

describe('keepRewrites', () => {
  it('keeps rewordings that add nothing', () => {
    const ok = 'Cut median deploy time from 34 minutes to 6 by rebuilding the pipeline across 40 services.';
    expect(keepRewrites(priya, pipeline, [ok])).toEqual([ok]);
  });
  it('drops rewrites with a new number, name or outcome, and repeats of the original', () => {
    const out = keepRewrites(priya, pipeline, [
      'Rebuilt the deployment pipeline across 45 services, cutting median deploy time from 34 minutes to 6.',
      'Rebuilt the Jenkins deployment pipeline across 40 services, cutting median deploy time from 34 minutes to 6.',
      'Rebuilt the deployment pipeline across 40 services, cutting median deploy time from 34 minutes to 6 and increasing release frequency.',
      pipeline,
      42,
    ]);
    expect(out).toEqual([]);
  });
  it('drops a rewording that keeps a number the tailoring audit flagged', () => {
    const ok = 'Cut median deploy time from 34 minutes to 6 by rebuilding the pipeline across 40 services.';
    expect(keepRewrites(priya, pipeline, [ok], ['40'])).toEqual([]);
    expect(keepRewrites(priya, pipeline, [ok], ['400'])).toEqual([ok]); // whole numbers only
  });
  it('returns at most three', () => {
    const base = 'Cut median deploy time from 34 minutes to 6 across 40 services';
    const opts = ['', ' by rebuilding the pipeline', ' with a rebuilt pipeline', ' through a pipeline rebuild'].map((x) => base + x + '.');
    expect(keepRewrites(priya, pipeline, opts)).toHaveLength(3);
  });
});

describe('keepNewBullets / keepNewSkills', () => {
  const role = { title: 'Shift Lead', company: 'Corner Café', did: 'Ran the morning shift for 6 people. Trained new staff on the Square till. Cut waste.' };
  it('keeps bullets built from the description and drops ones that add claims', () => {
    const { kept, dropped } = keepNewBullets(role, [
      'Ran the morning shift for a team of 6 at Corner Café',
      'Trained new staff on the Square till',
      `Cut waste by ${METRIC_NEEDED}`,
      'Ran the morning shift for 8 people',
      'Trained new staff on Toast and Square tills',
      'Increased sales on the morning shift',
      7,
    ]);
    expect(kept).toEqual([
      'Ran the morning shift for a team of 6 at Corner Café',
      'Trained new staff on the Square till',
      `Cut waste by ${METRIC_NEEDED}`,
    ]);
    expect(dropped).toBe(3);
  });
  it('keeps only skills written in the description, and none already listed', () => {
    expect(keepNewSkills(role, ['Square', 'Toast', 'square', 'Excel'], [])).toEqual(['Square']);
    expect(keepNewSkills(role, ['Square'], ['square'])).toEqual([]);
  });
  it('builds a role, dropping empty bullets and a blank location', () => {
    expect(newRole({ title: ' Lead ', company: 'Café', location: ' ', start: 'Jan 2024', end: 'Present' }, ['A', ' '])).toEqual({
      title: 'Lead',
      company: 'Café',
      start: 'Jan 2024',
      end: 'Present',
      bullets: ['A'],
    });
  });
});

describe('answersToResume (build with no AI)', () => {
  it('makes a valid résumé from the answers as written', () => {
    const a = BuildAnswersSchema.parse({
      name: 'Sam Lee',
      email: 'sam@example.com',
      roles: [{ title: 'Cashier', company: 'Grocer', start: '2023', end: 'Present', did: 'Served customers at the till\nCounted the float' }],
      skills: 'Customer service, cash handling',
    });
    const r = ResumeSchema.parse(answersToResume(a));
    expect(r.experience[0].bullets).toEqual(['Served customers at the till', 'Counted the float']);
    expect(r.skills).toEqual(['Customer service', 'cash handling']);
    expect(r.contact).toEqual({ email: 'sam@example.com' });
    expect(r.summary).toBe('');
  });
});

describe('garage prompts', () => {
  it('load with the ATS rules and send only the role and the person\'s words', () => {
    for (const name of ['bullet-rewrite', 'experience-add']) {
      const p = loadPrompt(name);
      expect(p).not.toContain('{{ATS_RULES}}');
      expect(p).toContain(METRIC_NEEDED);
    }
    expect(rewriteMessage({ title: 'SRE', company: 'Acme', end: 'Present' }, ' Did X ')).toBe('ROLE: SRE at Acme (until Present)\n\nBULLET:\nDid X');
    expect(experienceMessage({ title: 'SRE', company: 'Acme', end: '', did: 'Did X' })).toBe('ROLE: SRE at Acme\n\nWHAT I DID:\nDid X');
  });
});
