import { describe, it, expect } from 'vitest';
import { autoTailorConfig, interleave, isStrongFit, pickCandidates, type Candidate } from '@/lib/auto-tailor';

const desc = 'We are hiring someone to build and run data pipelines for our analytics team, working with Python and SQL daily.';
const posting = (over: Partial<Candidate>): Candidate => ({
  id: 'p1',
  title: 'Senior Data Engineer',
  description: desc,
  url: 'https://example.com/jobs/1',
  external_id: '1',
  company: 'Acme',
  ats: 'greenhouse',
  token: 'acme',
  first_seen: '2026-12-13 11:00:00+00',
  ...over,
});

describe('autoTailorConfig', () => {
  it('has small defaults', () => {
    expect(autoTailorConfig({})).toMatchObject({ perDay: 3, perRun: 10, minScore: 75 });
  });

  it('reads the environment, with 0 turning it off', () => {
    expect(autoTailorConfig({ AUTO_TAILOR_PER_DAY: '0' }).perDay).toBe(0);
    expect(autoTailorConfig({ AUTO_TAILOR_PER_DAY: '5', AUTO_TAILOR_MIN_SCORE: '80' })).toMatchObject({ perDay: 5, minScore: 80 });
  });

  it('clamps nonsense', () => {
    expect(autoTailorConfig({ AUTO_TAILOR_PER_DAY: '9999', AUTO_TAILOR_MIN_SCORE: '10' })).toMatchObject({ perDay: 20, minScore: 50 });
    expect(autoTailorConfig({ AUTO_TAILOR_PER_DAY: 'lots' }).perDay).toBe(3);
  });
});

describe('isStrongFit', () => {
  it('needs the bar and no missing hard filter', () => {
    expect(isStrongFit({ score: 80, hardWarnings: [] }, 75)).toBe(true);
    expect(isStrongFit({ score: 74, hardWarnings: [] }, 75)).toBe(false);
    expect(isStrongFit({ score: 90, hardWarnings: [{} as never] }, 75)).toBe(false);
    expect(isStrongFit({ score: null, hardWarnings: [] }, 75)).toBe(false);
  });
});

describe('pickCandidates', () => {
  it('keeps wanted titles with a description, newest first, up to the limit', () => {
    const list = [
      posting({ id: 'old', first_seen: '2026-12-11 11:00:00+00' }),
      posting({ id: 'new', first_seen: '2026-12-13 11:00:00+00' }),
      posting({ id: 'sales', title: 'Account Executive' }),
      posting({ id: 'short', description: 'Data engineer.' }),
    ];
    expect(pickCandidates(list, ['data engineer'], [], 5).map((p) => p.id)).toEqual(['new', 'old']);
    expect(pickCandidates(list, ['data engineer'], [], 1).map((p) => p.id)).toEqual(['new']);
  });

  it('spends nothing without roles or budget', () => {
    expect(pickCandidates([posting({})], [], [], 5)).toEqual([]);
    expect(pickCandidates([posting({})], ['data engineer'], [], 0)).toEqual([]);
  });

  it('skips a job already saved for the same company and role', () => {
    expect(pickCandidates([posting({})], ['data engineer'], [{ company: 'acme', role: 'senior data engineer ' }], 5)).toEqual([]);
  });
});

describe('interleave', () => {
  it('takes one from each person in turn, up to the cap', () => {
    expect(interleave([['a1', 'a2', 'a3'], ['b1']], 3)).toEqual(['a1', 'b1', 'a2']);
    expect(interleave([[], ['b1']], 5)).toEqual(['b1']);
  });
});
