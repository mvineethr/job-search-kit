# Plan

Updated 2026-12-13. Detailed history is in `CLAUDE.md` and `HANDOVER.md`.

## Done

- PR #12: LinkedIn fixer and cold email pages
- PR #13: richer profile
- PR #14: follow companies and pull their jobs (checked live 2026-12-12: 5 companies, 1,778 openings)
- PR #15: apply queue and notifications
- PR #16: starter companies, search profile, pay, locations and match tips
- Résumé garage: hub page, live-preview builder with a no-AI option, add experience, drag to reorder, undo, bullet tips and checked AI rewrites, checklist
- Résumé page "Add something else" box (AI places the person's words as bullets/skills/certifications, checked; nothing saved until picked) and per-job résumé folders named "<résumé>_<company>" at /resumes/job/[id]

## Next (waiting on the owner)

- Auto-tailor new openings: built, opt-in per person, capped per day; try it on production with the real model.

1. Get Adzuna and USAJOBS API keys, then search roles across all companies, not just followed ones.

## Later

- A browser extension that fills application forms in the person's own tab.
- Email notifications (needs a domain verified in Resend).
- Outcome tracking (applied, heard back, interview).
- Interview prep, cover-letter editing, MCP server.

## Small fixes

- Remove the "Pro — Not offered yet" card from `web/components/Landing.tsx` (no paid plans).
