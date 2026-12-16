import { describe, expect, it } from 'vitest';
import { commands } from '@/lib/command-search';
import { doneMessage, withDone } from '@/lib/toast';

const data = {
  jobs: [{ id: 'j1', role: 'Senior Data Engineer', company: 'Acme' }],
  resumes: [{ id: 'r1', title: 'Priya master', parent_id: null }],
};

describe('command palette', () => {
  it('shows pages when empty', () => {
    const list = commands(data, '');
    expect(list.every((c) => c.group === 'Go to')).toBe(true);
    expect(list.some((c) => c.href === '/jobs/openings')).toBe(true);
  });
  it('matches every word across label and hint, and offers an openings search', () => {
    const list = commands(data, 'data acme');
    expect(list[0]).toMatchObject({ group: 'Jobs', href: '/jobs/j1' });
    expect(list.at(-1)?.href).toBe('/jobs/openings?q=data%20acme');
    expect(commands(data, 'master')[0].href).toBe('/resume/r1');
  });
});

describe('toasts', () => {
  it('only known keys show text', () => {
    expect(doneMessage('tailored')).toMatch(/Tailored/);
    expect(doneMessage('<script>')).toBeNull();
    expect(doneMessage('toString')).toBeNull();
    expect(doneMessage(null)).toBeNull();
  });
  it('adds done to a path, keeping its query', () => {
    expect(withDone('/jobs/1', 'saved')).toBe('/jobs/1?done=saved');
    expect(withDone('/jobs/1?x=1', 'saved')).toBe('/jobs/1?x=1&done=saved');
  });
});
