import { METRIC_NEEDED, extraGroups, resumeClass, type Resume, type Role } from './resume-schema';
import { DOCUMENT_CSS } from '../styles/document';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape first, then wrap the metric marker so it is visible on screen but plain in print. */
function text(s: string): string {
  return escapeHtml(s)
    .split(escapeHtml(METRIC_NEEDED))
    .join(`<span class="metric-needed">${escapeHtml(METRIC_NEEDED)}</span>`);
}

/** "Mar 2022 – Present", or whichever half exists, or nothing. Never a lone dash. */
export function dateRange(start: string, end: string): string {
  if (start && end) return `${start} – ${end}`;
  return start || end || '';
}

function renderRole(role: Role): string {
  const loc = role.location ? text(role.location) : '';
  return `  <div class="role">
    <div class="role-line">
      <span class="role-title">${text(role.title)}</span>
      <span class="role-meta">${text(dateRange(role.start, role.end))}</span>
    </div>
${role.company || loc ? `    <div class="role-line">
      <span class="company">${text(role.company)}</span>
      <span class="role-meta">${loc}</span>
    </div>
` : ''}    <ul>
${role.bullets.map((b) => `      <li>${text(b)}</li>`).join('\n')}
    </ul>
  </div>`;
}

/** The résumé body. Section order and headings are fixed by core/ats-rules.md. */
export function renderResumeBody(resume: Resume): string {
  const c = resume.contact;
  const contactLine = [c.location, c.phone, c.email, c.linkedin]
    .filter(Boolean)
    .map((v) => text(String(v)))
    .join(' | ');

  // Empty sections are skipped: a bare heading reads as a missing section.
  const wk = resume.workingKnowledge ?? [];
  const skills =
    resume.skills.length || wk.length
      ? `  <h2>Skills</h2>\n${resume.skills.length ? `  <p>${resume.skills.map(text).join(', ')}</p>\n` : ''}${
          wk.length ? `  <p>Working knowledge: ${wk.map(text).join(', ')}</p>\n` : ''
        }\n`
      : '';

  const education = resume.education.length
    ? `
  <h2>Education</h2>
${resume.education
  .map(
    (e) =>
      `  <p><strong>${text(e.degree)}</strong>, ${text(e.school)}${
        e.year ? `, ${text(e.year)}` : ''
      }</p>`,
  )
  .join('\n')}`
    : '';

  const certs =
    resume.certifications && resume.certifications.length > 0
      ? `
  <h2>Certifications</h2>
  <ul>
${resume.certifications.map((x) => `    <li>${text(x)}</li>`).join('\n')}
  </ul>`
      : '';

  const experience = resume.experience.length ? `\n  <h2>Experience</h2>\n${resume.experience.map(renderRole).join('\n')}\n` : '';
  const extras = extraGroups(resume.extras)
    .map((g) => `\n  <h2>${text(g.section)}</h2>\n${g.items.map(({ entry: e }) => renderRole({ ...e, company: e.org ?? '' })).join('\n')}`)
    .join('');
  // Students and new grads lead with what they have most of: school, skills, projects.
  const body = resume.sectionOrder === 'education-first' ? `${education}\n${skills}${extras}\n${experience}` : `${skills}${experience}${extras}\n${education}`;

  return `<div class="${resumeClass(resume)}">
  <h1>${text(resume.name)}</h1>
  ${resume.targetTitle ? `<p class="target">${text(resume.targetTitle)}</p>` : ''}
  <p class="contact">${contactLine}</p>

${resume.summary.trim() ? `  <h2>Summary</h2>\n  <p>${text(resume.summary)}</p>\n` : ''}${body}${certs}
</div>`;
}

/** A complete standalone document, used for PDF export. */
export function renderResumeHtml(resume: Resume): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(resume.name)} — Resume</title>
<style>${DOCUMENT_CSS}</style>
</head>
<body>
${renderResumeBody(resume)}
</body>
</html>`;
}
