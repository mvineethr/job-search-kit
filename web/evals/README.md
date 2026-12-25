# Prompt test set

Measures `core/*.md` prompt changes on 12 fictional résumé + job pairs. See
`docs/superpowers/specs/2026-10-16-prompt-test-set-design.md`.

    npm run eval -- --label baseline --dry-run       # no model calls; needs web/.env.local (MODEL_PRIMARY_*), prints the configured models and call count
    npm run eval -- --label baseline                 # all 5 prompts × 12 fixtures × 3 runs
    npm run eval -- --label v2-tailor --prompts tailor --only junior,senior --runs 1
    npm run eval:compare -- evals/runs/<baseline> evals/runs/<new>

Kimi against Claude, from one .env.local holding both keys (PowerShell: `$env:AI_PROVIDER='moonshot'`):

    AI_PROVIDER=moonshot npm run eval -- --label kimi --runs 1
    npm run eval -- --label claude --runs 1
    npm run eval:compare -- evals/runs/<kimi> evals/runs/<claude>

- Without `--yes`, `npm run eval` waits for Enter before the first call.
- Hard gates (anything invented, a planted trap claimed, unparseable output) fail a version outright.
- Every other metric is shown as before → after for you to weigh.
- `blind/` has A/B pages, written by `eval:compare`. Pick, then open `blind/key.json`.
- Commit `summary.json` (and `compare.md`) for runs worth keeping. `raw/` and `blind/` stay local.
- Fixtures: `fixtures/<slug>/` holds resume.txt, resume.json, job.md and truth.json. The
  `test/evals/fixtures.test.ts` test keeps them consistent.
