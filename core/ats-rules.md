# ATS Rules (shared reference)

Every résumé **and cover-letter** skill in this kit must follow these. ATS = Applicant Tracking System —
the software that parses your résumé into fields before a human ever sees it. A
beautiful résumé that parses badly gets auto-ranked to the bottom.

## Layout (non-negotiable)

- **Single column only.** No multi-column layouts, no sidebars. Parsers read
  left-to-right, top-to-bottom; columns get scrambled.
- **No tables, text boxes, headers/footers, or images** for content. ATS often skips
  them entirely. (A plain top block for name/contact is fine — it's not a Word "header".)
- **Standard fonts:** Arial, Helvetica, Calibri, or Georgia. 10–12pt body.
- **Real, selectable text** — never an exported image of text, never scanned.
- **Standard section headings, spelled exactly:** `Summary`, `Skills`, `Experience`,
  `Education`, `Certifications`. Projects, volunteering and campus work go under one of
  `Projects`, `Volunteer Experience`, `Campus Involvement`, `Additional Experience`.
  Don't get creative ("Where I've Made Impact").
- **Reverse-chronological** experience (most recent first).
- **One page** for <10 yrs experience; two pages max otherwise.
- **Dates** as `Mon YYYY – Mon YYYY` (or `– Present`), consistent everywhere.

## Theming (allowed variation — so everyone's output isn't identical)

The HTML template exposes a theme layer (CSS variables: accent color, font family, density)
with presets (Classic, Modern, Compact). Vary these freely — they don't affect parsing.
What must NOT change for ATS safety: single column, standard section headings, real
selectable text, no tables/columns/images, standard fonts. Theme the *look*, never the
*structure*.

## Content

- **Mirror the JD's exact keywords and tool names.** If the JD says "Kubernetes" don't
  write "K8s"; if it says "CI/CD" include that literal string. ATS keyword matching is
  often literal.
- **Spell out then abbreviate** on first use: `Site Reliability Engineering (SRE)`.
- **Every bullet:** `[strong verb] + [scope/scale] + [measurable outcome] + [impact]`.
- **Every bullet should carry a number** where one exists. If you don't have it, output
  `[METRIC NEEDED]` — never fabricate.
- **No pronouns**, no "Responsible for". Start with a verb.
- Put a **Skills** section with plain comma-separated keywords (ATS reads these well).

## Banned (these tank parse quality or read as filler)

- Multi-column / Canva-style templates, graphics, skill "rating" bars, photos.
- Verbs: spearheaded, championed, drove alignment, leveraged, leveraging,
  owned the vision, delivered on, utilized, orchestrated.
- Words: passionate, results-driven, results-oriented, detail-oriented, transformational,
  dynamic, seasoned, strategic, synergy, synergies, cutting-edge, seamless, seamlessly,
  robust, go-getter, self-starter, team player, proven track record, fast-paced,
  think outside the box, thought leader.

Recruiters read these as filler, and many now read them as a sign the text was written by AI.
The app flags any that appear in a finished document (unless the posting itself uses the word),
so keep this list as comma-separated `Verbs:` and `Words:` lines.
