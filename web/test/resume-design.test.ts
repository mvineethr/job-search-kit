import { describe, expect, it } from 'vitest';
import { ResumeSchema, resumeClass } from '../lib/resume-schema';
import { renderResumeHtml } from '../lib/render-resume';
import priya from './fixtures/priya.json';

describe('résumé design', () => {
  it('defaults to Modern and keeps a picked design', () => {
    expect(resumeClass({})).toBe('resume design-modern');
    expect(resumeClass({ design: 'compact' })).toBe('resume design-compact');
  });

  it('an unknown design falls back instead of failing the parse', () => {
    const r = ResumeSchema.safeParse({ ...priya, design: 'fancy' });
    expect(r.success).toBe(true);
    expect(r.success && r.data.design).toBeUndefined();
  });

  it('the exported HTML carries the design class', () => {
    expect(renderResumeHtml({ ...ResumeSchema.parse(priya), design: 'classic' })).toContain('class="resume design-classic"');
  });
});
