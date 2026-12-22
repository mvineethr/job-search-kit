/**
 * The résumé document's own styles.
 *
 * Kept as a string rather than a .css file because it is needed twice: as a
 * stylesheet on screen, and as text to inline inside the standalone HTML used
 * for PDF export. One source means screen and print cannot drift apart.
 *
 * Three designs (owner's pick, 2026-12-22): one column each, changing only type,
 * spacing and accent. The class `design-<name>` on `.resume` picks one; screen and
 * print use the same sizes, so what you see is how long it prints. `--pad-x`/`--pad-y`
 * are the page margins, for code that measures printed length.
 *
 * Contains no backticks or ${ — keep it that way, or escape them.
 */
export const DOCUMENT_CSS = `
.resume{
  --pad-x:0.67in; --pad-y:0.58in; --accent:#1c1b19;
  font-family:var(--font-sans, Arial, Helvetica, sans-serif);
  font-size:10.5pt; line-height:1.4; color:#1c1b19; background:#ffffff;
  max-width:8.5in; margin:0 auto; padding:var(--pad-y) var(--pad-x); box-sizing:border-box;
}
.resume h1{font-size:20pt; margin:0 0 2pt; font-weight:700; color:var(--accent)}
.resume .target{font-size:11pt; color:#444; margin:0 0 4pt}
.resume .contact{font-size:9.5pt; color:#444; margin:0 0 10pt}
.resume h2{
  font-size:10pt; text-transform:uppercase; letter-spacing:.08em; color:var(--accent);
  border-bottom:1px solid currentColor; padding-bottom:2pt; margin:12pt 0 5pt;
}
.resume p, .resume li{margin:0 0 3pt}
.resume ul{margin:3pt 0 0; padding-left:16pt}
.resume .role{margin-bottom:8pt}
.resume .role-line{display:flex; justify-content:space-between; gap:12pt; flex-wrap:wrap}
.resume .role-title{font-weight:700}
.resume .role-meta{color:#444; font-size:9.5pt; white-space:nowrap}
.resume .metric-needed{
  background:#fdf4e0; color:#8a6410; padding:0 3pt; border-radius:2pt; font-weight:600;
}
.resume .unsupported-number{
  background:#fbe9e9; color:#9b3030; padding:0 2pt; border-radius:2pt;
  text-decoration:underline wavy #9b3030; text-underline-offset:2pt;
}

/* Modern (the default): sans, navy name and headings. */
.resume.design-modern{--accent:#1e3a8a}
.resume.design-modern h1{font-size:21pt; letter-spacing:-.01em}
.resume.design-modern h2{border-bottom-width:2px}

/* Classic: serif, centred name, black rules. */
.resume.design-classic{
  --pad-x:0.75in; --pad-y:0.67in;
  font-family:var(--font-serif, Georgia, 'Times New Roman', serif); font-size:11pt;
}
.resume.design-classic h1{font-size:20pt; font-weight:600; letter-spacing:.02em; text-align:center}
.resume.design-classic .target, .resume.design-classic .contact{text-align:center}
.resume.design-classic .company{font-style:italic}

/* Compact: small type, tight spacing, for long careers on fewer pages. */
.resume.design-compact{--pad-x:0.5in; --pad-y:0.42in; font-size:9.5pt; line-height:1.3}
.resume.design-compact h1{font-size:15pt}
.resume.design-compact .contact{font-size:8.5pt; margin-bottom:6pt}
.resume.design-compact h2{font-size:9pt; margin:8pt 0 3pt}
.resume.design-compact p, .resume.design-compact li{margin-bottom:1pt}
.resume.design-compact .role{margin-bottom:5pt}
.resume.design-compact .role-meta{font-size:8.5pt}

/* Screen only: the print margin costs a quarter of a phone screen. */
@media screen and (max-width:640px){
  .resume{padding:24px 20px}
}

@media print{
  /* Zero page margins stop Chrome printing its date, title, URL and page numbers;
     the margin comes from padding, repeated on every page by clone. */
  @page{size:letter; margin:0}
  .resume{max-width:none; -webkit-box-decoration-break:clone; box-decoration-break:clone}
  .resume .metric-needed{background:none; color:#1c1b19; font-weight:400}
  .resume .unsupported-number{background:none; color:inherit; text-decoration:none}
  /* Long roles may split (a role that can't leaves blank half pages); a heading stays with what follows. */
  .resume .role-line, .resume h2{break-after:avoid}
  .resume li{break-inside:avoid}
}
`;
