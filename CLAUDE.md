# CLAUDE.md — Job Search Kit dev brief

Standing brief for any AI agent working in this repo. Full history is in `HANDOVER.md`.
This repo is **public** (MIT) — never commit personal data, résumés, keys, connection
strings, or auth secrets.

## What this is

An open-source toolkit for fixing résumés and LinkedIn with AI. Two surfaces, one prompt
source:

1. **Claude Code plugin** — `skills/`, `commands/`, `prompts/linkedin/`, `shared/`,
   `scripts/render_pdf.py`. Installable via `.claude-plugin/`.
2. **Web app** — `web/` (Next.js on Vercel Hobby, Neon Postgres, Moonshot Kimi models), with accounts (Better Auth: email + password, Google, LinkedIn).

Both read their prompt substance from **`core/*.md`**. A future MCP server is planned as a
third surface (free distribution, not revenue).

Philosophy, enforced everywhere: diagnose before rewriting; anchor to real job
descriptions; **never fabricate** — missing numbers are the literal `[METRIC NEEDED]`.

## Repo layout

```
core/                    agent-agnostic prompts — THE source of truth
  ats-rules.md           ATS rules (from shared/ats-rules.md minus Python mechanics)
  resume-review.md       diagnostic → prose + {section,severity,finding,before?,after?} JSON (one-line fixes)
  resume-parse.md        pasted text → résumé JSON (transcription only, never improves)
  resume-build.md        guided-builder answers → résumé JSON (rephrase only; [METRIC NEEDED], never a number)
  resume-tailor.md       résumé + JD → tailored JSON + {matched,missing,requirements}
  cover-letter.md        → {greeting,paragraphs,signoff,name,facts,gaps}
  job-match.md           JD vs résumé → requirements {kind,category,status,evidence,question}; replaced gap-questions
  metric-questions.md    [METRIC NEEDED] bullets → questions (array)
  metric-fill.md         answers → résumé with holes filled
  cold-email.md          situation + recipient + résumé (+ job) → {subject,paragraphs,facts,gaps}; app writes the greeting
  linkedin-profile.md    LinkedIn text + résumé → {identity,audit,headline,about,experience,skills}
  search-profile.md      résumé + profile words → search terms {summary,roles,nearby_roles,fields,industries,seniority,skills}
  bullet-rewrite.md      one bullet + its role → up to 3 rewordings (array); garage "Improve"
  experience-add.md      new role + the person's words → {bullets,skills}; garage "Add experience"
  match-chat.md          open requirements + the person's words → {answers:[{id,level,detail}]}; job page "Tell us more"
  resume-addition.md     résumé roles/skills + the person's words → {bullets:[{role,text}],entries,skills,certifications,unplaced}; résumé page "Add something else"
  resume-agent.md        résumé (line ids) + page goal + posting + chat → {read,reply,edits:[cut|rewrite|merge|move|add]}; résumé page "Résumé assistant"
skills/ commands/        plugin; skills/resume-review/SKILL.md now points at core/
web/
  app/                   routes (App Router); api/* are form-post or NDJSON endpoints
  lib/                   all logic; see module map
  components/            UI pieces
  scripts/copy-core.mjs  prebuild: copies ../core → web/core
  test/                  Vitest; fixtures/priya.json is a fictional person
  evals/                 prompt test set: 12 fictional pairs, scorers, runner (`npm run eval`, costs money), compare
docs/superpowers/        specs (design, UX, match score, onboarding, accounts) and plans
```

## Web module map (`web/lib`)

| Module | Job |
|---|---|
| `resume-schema.ts` | Zod résumé schema, `METRIC_NEEDED`, `SECTION_HEADINGS`. Lenient on summary/dates, strict on name/roles/bullets. `extras` = project/volunteer/campus entries `{section,title,org?,start,end,bullets}` shown after Experience, grouped by `extraGroups`; headings come from `EXTRA_SECTIONS` (checked by code that adds entries, not by the schema, so a model's odd heading can't fail a parse); tailoring copies the master's `extras` verbatim |
| `render-resume.ts` | JSON → ATS-safe HTML (export); `dateRange()`; escapes all content |
| `prompts.ts` | `loadPrompt(name)` — reads `core/`, substitutes `{{ATS_RULES}}`; `KNOWN` allowlist; `PROMPT_EFFORT` (review runs at medium). Prompts are cached per process: restart the dev server after editing `core/` |
| `review-fixes.ts` | review fixes: `checkFix` (a bullet's rewrite may add no number, name or outcome its line lacks; the summary may draw on the whole résumé and "N years" the dates support; no unfillable holes), `applyFix(es)`, `requestApply` (window event the editor listens to) |
| `provider.ts` | Claude (Anthropic SDK) or OpenAI-compatible client; tiers `primary`/`fast`/`fallback`; `streamCompletion`, `completeText`; emits `{type:'reasoning'|'content'}` events |
| `ndjson.ts` | wire format for streamed events; buffers lines split across chunks |
| `extract-json.ts` | `extractJsonObject`, `extractJsonArray`, `proseBefore` — use the one matching the prompt's output shape |
| `verify-tailoring.ts` | **anti-fabrication**: strips skills absent from source, flags numbers/employers, restores dropped bullets/roles word for word (`restoreDroppedBullets`) |
| `match.ts` | **fit score**: `verifyEvidence` (quote must be in résumé; years spans checked end-to-end), `viewMatch` (answers raise, never lower; score = must 3 / nice 1, partial ½, unknown excluded), `band` |
| `run-match.ts` | calls `job-match` on primary with `TODAY:` in the message, verifies, stores `jobs.match` |
| `docx.ts` | hand-written .docx (zip via `node:zlib` crc32/deflate, no dependency); single-column paragraphs, same section order as the PDF |
| `ats-check.ts` | checks on extracted PDF text: readable, no font garbage, email/phone, headings (case-insensitive), dates |
| `generic-phrases.ts` | flags the `## Banned` words from `ats-rules.md` in résumés/letters, skipping words the posting uses |
| `answers.ts` | per-person skill answers; `claimableSkills`, `answersForPrompt`, `answerDetailText`, `workingKnowledge` ("tried it" skills the posting names → the résumé's labelled `workingKnowledge` line, set by the tailor route, never by the model, never merged into Skills; owner's call 2026-11-11) |
| `messages.ts` | the user message each prompt receives (`tailorMessage`, `letterMessage`, `reviewMessage`, `matchMessage`); routes and `evals/` share it |
| `question-schema.ts` / `metric-schema.ts` / `letter-schema.ts` / `findings-schema.ts` | Zod shapes for model outputs |
| `db.ts` | Neon via plain SQL; `ensureSchema()` creates tables on demand |
| `auth-server.ts` / `auth.ts` / `auth-client.ts` | Better Auth config; `currentUser()`, `requireSid()` (= user id); browser client |
| `admin.ts` / `email.ts` | `isAdmin` (`ADMIN_EMAILS`); Resend via fetch, off unless `RESEND_API_KEY` and `EMAIL_FROM` are both set |
| `profile.ts` / `save-master.ts` / `build-answers.ts` / `linkedin-zip.ts` | onboarding: profile + career basics; parse-and-save a master; guided-builder answers; LinkedIn export zip → text |
| `site.ts` | site facts quoted by the legal pages and chrome: `SITE_NAME`, `OPERATOR`, `CONTACT_EMAIL`, `GOVERNING_STATE`, `TERMS_VERSION`/`TERMS_UPDATED`, `MIN_AGE` (16) |
| `consent.ts` / `consent-cookie.ts` | Terms gate: `consentCookieValue` (version + hash of session token), `isExempt`, `safeNext` (same-site paths only); `consentSetCookie` |
| `redirect.ts` | `redirectTo`, `backWithError` for form posts |
| `resume-edit.ts` | inline editing: `parseEdit` (trim + `ResumeSchema` + plain-language errors), `clearFlags` (edits only remove flagged numbers), `moveBullet`, `isMatchStale`, `readNote` |
| `nav.ts` | top-nav items (`NAV`, `soon` flags) and `navCurrent` (which item a path belongs to) |
| `outreach.ts` / `load-master.ts` | cold email + LinkedIn: schemas, `greetingFor` (name only from what the person typed), `unsupportedNumbers`, `verifyLinkedIn` (drops skills/roles not in source and quotes not in the LinkedIn text); `verifyLetter` (cover letters: flags numbers and names not in the master or answers, never the posting's description; signs with the résumé name; replaces a greeting naming anyone the posting doesn't); `loadMaster` gives the active master as prompt text and check source. Both store in `letters` with `kind` `email`/`linkedin`; cover-letter queries filter `kind = 'cover'` |
| `job-sources.ts` / `pool.ts` | followed companies' job feeds: `parseBoardUrl` (Greenhouse/Lever/Ashby careers link → board), `readFeed`, `fetchBoard`; feeds carry pay (`pay`, else a range quoted from the description by `payFromText`; never estimated); `placeChoices`/`inPlace` drive the Openings location tabs; `refreshCompany` upserts a company's postings and removes closed unsaved ones. Daily via `/api/cron/pool` (`CRON_SECRET`, `vercel.json`), the one cross-`sid` route besides `/admin` |
| `apply.ts` / `notifications.ts` | apply step: `botSubmitChannel` (null: no permitted way for the app to submit, so every application waits for the person), `readGreenhouseForm`/`fetchForm` (form questions sorted into kit vs only-you; Lever/Ashby publish none), `wantedTitle`; `notify`, `unreadCount` (top-bar badge). `/notifications` lists them plus saved-but-not-applied jobs |
| `search-profile.ts` / `starter-companies.ts` | AI-drafted, person-editable search terms: `verifySearchProfile` (fields/industries/levels from fixed lists, skills only if written on the résumé), `parseSearchProfileForm`, `wantedRoles` (typed roles + profile roles + nearby roles; filters Openings and the daily notifications), `buildSearchProfile` (fast tier; reads résumé, skill answers and LinkedIn text), `refreshSearchProfile` (run via `after()` when a master is added, skill answers or the profile are saved; skips hand-edited profiles). `STARTER_COMPANIES` (26 boards checked live 2026-11-11, tagged by industry) and `suggestCompanies` |
| `auto-tailor.ts` / `tailor.ts` / `save-posting.ts` | opt-in daily auto-tailoring (`profiles.auto_tailor`, toggle on Openings): `/api/cron/tailor` (13:00 UTC, after the pool) fit-checks new postings whose title fits `wantedRoles`, saves and tailors only strong fits (`isStrongFit`: score ≥ `AUTO_TAILOR_MIN_SCORE` 75, no hard warning), at most `AUTO_TAILOR_PER_DAY` (3, 0 = off) checks per person and `AUTO_TAILOR_PER_RUN` (10) per run; each posting checked once (`auto_tailor_runs`). `tailorJob` is shared with `/api/tailor`; `jobFromPosting` with saving a posting. `isOutOfCredit` (`provider.ts`) spots Moonshot's `exceeded_current_quota_error`: no fallback, the run stops, admins get one notification a day |
| `match-chat.ts` | job page "Tell us more" chat: `openForChat` (unmet skill/experience requirements, must-haves first), `chatMessage` (open requirements + the person's words only), `keepChatAnswers` (open ids only, never `deep`, a detail adding a number/name falls back to the person's words). `/api/jobs/[id]/tell` saves nothing; the person confirms levels and saves through `/api/answers` |
| `resume-groups.ts` | `groupResumes`: masters, then tailored copies grouped under their job; `folderName` ("<master title>_<company>", the owner's naming) and `folderHref` for job folders at `/resumes/job/[jobId]` (tailored copies + cover letters; a tailored résumé's breadcrumb goes through its folder) |
| `resume-addition.ts` | résumé page "Add something else" box: `additionMessage`, `keepAddition` (bullets must name a real role and pass `addsNothing` against the person's words + that role's title/company; skills/certifications only if written in their words and not already listed; new `entries` need a title/org written by the person, bullets checked against the words from their title to the next entry's, dates only with numbers they wrote, section from `EXTRA_SECTIONS`), `applyAddition`, `requestEdit`/`EDIT_EVENT` (side panel → editor; an unchanged return is a read). `/api/garage/addition` saves nothing |
| `resume-agent.ts` | résumé page "Résumé assistant" (`components/ResumeAgent.tsx`, `/api/resumes/[id]/agent`, saves nothing): `estimatePages`/`suggestPages` (1 page under 10 years, 2 from 10)/`linesOver`, `agentMessage` (ids like `R1.2`), `keepAgentEdits` (cuts never empty a role or drop the last one; rewrites/merges/adds must pass `addsNothing` against the line, its role and the person's chat words via `evidenceFor`; the posting is never source), `applyAgentEdits` (finds lines by text, so edits survive reordering; one `requestEdit` = one undo). The panel measures pages by laying the résumé out at 7.5in and paginating with roles unsplit |
| `garage.ts` | résumé garage helpers: `moveItem`/`moveRole`, `bulletTips` (code-only hints), `resumeChecklist`, `splitIntoBullets` ("Use my words", no model), `keepRewrites` (rewrites must pass `checkFix`), `keepNewBullets`/`keepNewSkills` (model bullets for a new role must pass `addsNothing` against the person's words; skills only if written there), `newRole` |
| `toast.ts` / `command-search.ts` | `Toaster` pop-ups: redirects add `?done=<key>` (`withDone`; only keys in `DONE` show text), new-notification count per tab, `toast()` from client code. Ctrl K palette (`CommandPalette` in `AppNav`): `commands()` filters pages + the person's jobs/résumés from `GET /api/search` |
| `components/AppNav.tsx` | the signed-in top bar: sections on the left, account menu on the right; on phones the sections move into the menu (client; uses `NAV`) |
| `components/PageBar.tsx` | breadcrumb row plus action rail at the top of every signed-in page |

Public home: signed out, `/` renders `components/Landing.tsx` (hero with `components/AppShowcase.tsx`, a four-tab Find/Match/Tailor/Apply tour on fictional data; a facts band read from code, never user counts; four steps; the honesty checks beside `components/WritingDemo.tsx`; tools; integrations; no plans or prices). Neither demo calls a model. `proxy.ts` lets exactly `/` through without a session; every other non-matcher path still goes to `/login`.

Account pages: `/agree` (clickwrap), `/settings` (export, delete), `/privacy`, `/terms`, `/help` (last three public). API: `/api/consent`, `/api/consent/sync`, `/api/account/export`, `/api/account/delete`.

Résumé garage: `/resumes` is the hub (Build from scratch → `/start/build`, which has a live preview and a no-AI "Use my words" save; Add new experience → `/resume/<active master>?add=1`; Edit). Résumé editing: `/resume/[id]` renders `components/EditableResume.tsx` (fields are `EditableText`; `MarkedText` draws `[METRIC NEEDED]` and flags; undo/redo with Ctrl+Z outside text boxes; drag ⠿ to reorder bullets within a role and whole roles; per-bullet coach with tips and AI rewrites from `/api/garage/rewrite`; Add experience panel calling `/api/garage/experience`, which saves nothing; masters show a checklist card). Each change sends the whole résumé to `PUT /api/resumes/[id]` (JSON, not a form post). Masters' `source_text` is never touched; tailored copies get `audit.unsupportedNumbers` updated by `clearFlags`.

## Data model (Neon)

- `jobs(id, sid, company, role, description, analysis jsonb, questions jsonb, match jsonb, applied_at)`
  - `match` = verified requirements; the score is computed on render, never stored. `questions` is legacy (pre-match jobs only).
  - Deleting a job deletes its tailored résumés and letters. Masters can never be deleted.
- `resumes(id, sid, title, source_text, content jsonb, parent_id → resumes, job_id → jobs)`
  - master: `parent_id` null. Tailored: points at **both** master and job; master never modified.
  - For tailored rows, `source_text` holds JSON `{note, audit}`; older rows hold plain prose.
  - Masters from the guided builder hold the flattened answers (`answersToText`) in `source_text`: the person's words are the original.
- `letters(id, sid, kind, job_id, resume_id, content jsonb)`
- `companies(id, sid, ats, token, name, checked_at, check_error)` and `postings(id, sid, company_id, external_id, title, location, url, description, posted_at, first_seen, job_id)`: followed boards and their open jobs, copied per `sid` (no shared table). Saving a posting creates a `jobs` row, sets `postings.job_id`, stores its form questions in `postings.form` and a "waiting for you to apply" notification
- `notifications(id, sid, text, href, created_at, read_at)`: `href` is always an in-app path built by code; marking a job applied marks its reminder read
- `skill_answers(sid, skill_key, skill, level, detail)` — **per person, not per job**
- `profiles(sid PK, name, linkedin_text, target_role, years_experience, location, search_status, heard_from, terms_version, terms_accepted_at, search_profile jsonb)` — LinkedIn text is stored, never merged into the résumé; the terms columns are the record of agreement
- Better Auth's `user`, `session`, `account`, `verification` (camelCase quoted columns: `"userId"`, `"providerId"`, `"createdAt"`). `sid` everywhere = `user.id`. Rows from the old shared-password sessions remain, unreachable.

## Hard rules

- **Every query filters by `sid`** (the account's user id). It is the only thing separating people's data. The exceptions are `/admin`, gated by `isAdmin`, and `/api/cron/pool`, gated by `CRON_SECRET`, which reads every followed company but writes each one's postings under its own `sid`.
- **No tool calling.** Models return text/JSON; the server renders.
- **`core/` is the source of truth.** Change prompts there, never in a route. New capability = new `core/<name>.md` + add to `KNOWN` in `prompts.ts`.
- **Fabrication is enforced in code, not just prompts.** Tailored and guided-builder output must go through `verifyTailoring` (the builder passes its answers text as the source). Unsupported skills are removed; numbers/employers are flagged, never silently rewritten.
- **Prompts never suggest a number** to the user.
- **The fit score is arithmetic in `match.ts`, never a model output.** Evidence quotes must pass `verifyEvidence`; answers may raise a requirement, never lower it; no score is shown for tailored copies.
- **Master résumés are never deleted** — except by deleting the whole account (`/api/account/delete`, everything for that `sid` in one transaction). Other delete routes filter `parent_id IS NOT NULL` in SQL.
- **Terms gate:** every signed-in request needs the current `TERMS_VERSION` accepted (`lib/consent.ts`, enforced in `proxy.ts`, recorded in `profiles.terms_version/terms_accepted_at`). Change the Terms or Privacy Policy in substance → bump `TERMS_VERSION` and `TERMS_UPDATED` in `lib/site.ts`. New stored data or a new processor → update `/privacy` and `/api/account/export` in the same change.
- **No outcome guarantees** in copy ("X% interviews", "beats the ATS"): not deliverable, and an FTC risk.
- **Marketing copy states only what the code and this deployment do,** like legal copy: the landing page's Google card shows only when `enabledProviders().google`, unbuilt things say Planned / Not offered yet. **Zero monetization** (owner's H-1B status): no prices or paid plans in copy.
- **Secrets only in `web/.env.local`** (gitignored) and the Vercel dashboard. Never print a key; scripts that need one read it and report lengths only.
- **Scan commits for key-shaped strings and `postgresql://user:pass@` before every push.**
- **Never use real credentials in local browser tests.** Use the `web-localtest` server in `.claude/launch.json` (port 3001, own `BETTER_AUTH_URL`, test `ADMIN_EMAILS`) and `@example.com` accounts; `.env.local` may point at the production database.
- **Never accept terms or delete data on the owner's signed-in session** while testing; use throwaway accounts (a separate `curl` cookie jar works).
- **Legal copy states only what the code does.** No guessed facts about providers (location, retention): flag them for the owner to verify.
- **Password-reset links travel only in response bodies** — never in URLs, query strings or logs; whoever holds one can set the password.
- **Form posts redirect with `backWithError`,** never return raw JSON to a browser form.
- Design tokens in `web/app/globals.css` follow the Workbench spec (`docs/superpowers/specs/2026-10-17-workbench-redesign-design.md`): spacing 4/8/12/16/24/32/48/64, type 12–28px, radii 6/8/12, two neutral shadows, accent purple `#6d28d9` / dark `#a78bfa` since S6 (overrides the spec's cobalt; `test/tokens.test.ts` checks AA contrast), top navigation not a sidebar, no gradients/emoji/"AI-powered" copy, no exclamation marks.

## Models

**Claude** (`@anthropic-ai/sdk`) runs everything once `ANTHROPIC_API_KEY` is set (`lib/ai-provider.ts`;
`AI_PROVIDER=moonshot` forces Kimi). Tier `primary` → newest Sonnet, `fast` → newest Haiku (owner's call 2026-12-25: follow the latest; `resolveModel` reads the Models API every 6h, never older than `CLAUDE_KNOWN_GOOD` sonnet-5-6 / haiku-5-5, skips models not listed as supporting adaptive thinking + effort, falls back to known-good; `CLAUDE_PRIMARY_NAME`/`CLAUDE_FAST_NAME` pin),
`fallback` → Haiku (never another company: `/privacy` names one provider). Effort `CLAUDE_EFFORT`
(default low; review medium), adaptive thinking with summaries as the progress stream, system prompt
cached, Sonnet has `fallbacks: 'default'` for refusals in `completeText` only (a switch resets collected text; `streamCompletion` sends none).
`/privacy` and `TERMS_VERSION` follow the provider, so switching asks everyone to agree again.
Out of credit on Anthropic = 400 "credit balance is too low" (`isOutOfCredit`).

**Moonshot Kimi** (OpenAI-compatible), used while the key is unset:

| Tier | Env | Model | Used for |
|---|---|---|---|
| primary | `MODEL_PRIMARY_*` | `kimi-k3`, `MODEL_PRIMARY_EFFORT=low` | review, job match, tailoring, cover letter |
| fast | `MODEL_FAST_NAME` (shares primary URL/key) | `kimi-k2.7-code-highspeed` | parse, metric questions/fill |
| fallback | `MODEL_FALLBACK_*` | `kimi-k2.7-code-highspeed` | only on 429/5xx from primary |

Unset fast tier silently uses primary. Tailoring stays on primary: the fast model over-claimed
matches (found 2 gaps where k3 found 4). Base URL `https://api.moonshot.ai/v1`; check model ids
with `GET /v1/models` — `kimi-k3` reports `think_efforts` default `max`.

Other env: `DATABASE_URL` (Neon **pooled** string), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
(must be the deployed origin), `GOOGLE_CLIENT_ID/SECRET`, `LINKEDIN_CLIENT_ID/SECRET` (blank hides
that button), `ADMIN_EMAILS`, `RESEND_API_KEY` + `EMAIL_FROM` (both needed; no domain yet, so
reset links come from the Reset link button on `/admin`).

## Run / test / deploy

```bash
cd web && npm install && npm run dev      # needs web/.env.local
cd web && npm test                         # Vitest, 413 tests
cd web && npm run build                    # prebuild copies ../core first
cd web && npm run eval -- --label <name> --dry-run   # prompt test set (needs .env.local); drop --dry-run to spend
```

- **Vercel:** Root Directory **`web`**, preset Next.js, default build command (a custom one skips `prebuild`). `main` deploys to production.
- `main` is checked out in the primary worktree, so from this worktree merge via a detached temp worktree: `git worktree add --detach <tmp> origin/main`, merge, `git push origin HEAD:main`, remove it.
- Timings (k3 low): review ~24s, parse ~17s (fast), tailor ~50s (~95s if it must parse first), cover letter ~30s, job match ~20–25s.

## Gotchas (found live)

- `Response.redirect()` returns **immutable headers** — can't add `Set-Cookie`. Build the 303 by hand (`redirect.ts`).
- Next 16 renamed `middleware.ts` → `proxy.ts` (export `proxy`), and proxy runs on Node by default. It only checks the session cookie exists; `requireSid()` validates.
- Better Auth's migrations issue plain `CREATE TABLE`, so `ensureSchema()` shares one in-flight promise; a run-once flag set at the end let concurrent first requests race. Its "Database schema mismatch — missing tables" log on first boot is its check running before the tables exist.
- "Sign in with LinkedIn" returns name, email and photo only — never work history. A LinkedIn developer app needs a Company Page.
- Resend sends only to the account owner until a domain is verified; a `vercel.app` address can't be. Email is off unless `RESEND_API_KEY` and `EMAIL_FROM` are both set.
- Many repo files are CRLF; scripted string replacement with `\n` silently misses. Use exact-match edits.
- Git Bash rewrites arguments that look like paths (`next=/jobs` → lost slash, `//evil.com` → `/evil.com`) before `curl.exe` sees them. Set `MSYS_NO_PATHCONV=1` when testing redirects, or you'll chase phantom bugs.
- A sign-up checkbox doesn't bind social sign-ups: "Continue with Google" on `/login` creates accounts too. That's why agreement is the proxy-enforced `/agree` page.
- `redirect_uri_mismatch` = `BETTER_AUTH_URL` + `/api/auth/callback/google` isn't character-for-character in the Google client's list. Vercel previews get random URLs, so test Google locally or on production. Google OAuth apps in Testing mode admit only listed users, for 7 days.
- Loading Google Fonts from Google sends visitors' IPs to Google; fonts are self-hosted via `next/font` (`--font-sans`/`--font-serif` set on `<html>`).
- The root layout calls `currentUser()` on every page (for the menu), so every page is dynamic. `currentUser()` must call `headers()` **before** any DB access, or `next build` pre-renders static pages (`/_not-found`, `/ats-check`) against the database and the Vercel build fails. Reproduce with `DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run build`.
- Built résumés go through `stripUnsupportedClaims` after `verifyTailoring`: a master shows no audit, so invented numbers become `[METRIC NEEDED]` and invented employers' roles are dropped.
- Reasoning models stream thinking on `delta.reasoning_content`; reading only `content` shows a blank screen for 80s+.
- `kimi-k3` defaults to `max` effort: 107s → 33s at `low`, with more findings. Always set effort.
- Vercel Hobby + Fluid Compute allows **300s**; `export const maxDuration = 60` *lowers* it. Model routes use 180.
- A prompt saying "use an empty string" + a schema with `.min(1)` silently broke parsing for every résumé without a summary. Keep prompt and schema defaults in agreement.
- Array-returning prompts need `extractJsonArray`; `extractJsonObject` rejects arrays and callers then silently fall back.
- Vercel picks the runtime from the repo root: root `requirements.txt` → "No python entrypoint found". Root Directory must be `web`.
- `create-next-app` pins `@types/node@^20`, which Vitest 5 rejects; use `^24` on Node 24.
- PowerShell `curl` is `Invoke-WebRequest`; use `curl.exe`.
- The verifier matches skills by literal text; it can strip a skill described differently. Gap questions + `claimableSkills` are the escape hatch.
- User-typed answer details must count as source (`answerDetailText`), or their own numbers get flagged as invented.
- The model does not know today's date: "Jun 2019 – Present" flip-flopped between under and over 7 years until `TODAY:` went into the match message.
- "Prometheus and Grafana" was split in one run and merged in others, a 13-point score swing. The match prompt now fixes the rule: "and" splits, "or" doesn't.
- The match check rejected a true years quote ("Jun 2019 – Present" spanning two roles) because it isn't one line of the résumé; `years` spans are verified end-to-end instead. Don't loosen the literal check for other categories.
- The PDF export uppercases headings via CSS, so extracted text says "EXPERIENCE"; anything checking headings in extracted text must be case-insensitive.
- A page that never SELECTs a column renders nothing and throws nothing: the jobs-page questions card never appeared because `questions` wasn't selected.
- `core/ats-rules.md` headings carry text after the name (`## Banned (these tank…)`) and the file is CRLF on Windows. Parsers of it must allow both.
- "The master" is the most recently **updated** one (`ORDER BY updated_at DESC` in the job page, `run-match`, letters). With inline editing, editing an older master makes it the active one and marks every job's score stale. Accepted while people keep one master; order by `created_at` if that changes.
- `fetch` follows the proxy's redirects to `/agree` or `/login`, which answer 200 HTML. A client must check the body (`data.ok === true`), not just `res.ok`, or a blocked save reads as saved.
- In the desktop app's browser pane, clicks by screen position can land on the wrong element, and `blur()` does not fire while the pane is in the background. Drive inline-edit tests through the elements themselves (`click()`, then a `focusout` event).
- A page's `if (!user)` branch is dead code unless `proxy.ts` lets that path through signed out: the proxy redirects before the page runs. The home page's `return null` sat unreachable until the landing page.
- The signed-in top bar (`AppNav`) is 56px and sticky; the page bar sticks at `top:56px` under it. Change both together. Five tabs plus a full name overflow below 1024px, which is why the tabs fold into the account menu there.
- New worktrees have no `web/node_modules`: run `npm ci` in `web` (~2 min) before `tsc` or tests.
- New worktrees get no `web/.env.local`. A `.worktreeinclude` in the main checkout (untracked) lists it, so Claude Code copies the main checkout's copy into each new worktree.

## Status

Product goals and rules: `docs/PRD.md`. Roadmap: `docs/PLAN.md` (keep both current).

**On `main` (deploys to production, live at job-search-kit-wine.vercel.app):** everything
through PR #16: résumés, review, tailoring, fit score, onboarding, accounts and terms gate
(S1–S5); landing page and top bar (#9); prompt test set (#10); review fixes you can apply
(#11); LinkedIn fixer and cold email (#12); richer profile with `profiles.preferences` (#13);
followed-company job pull with a daily cron (#14, checked live 2026-12-12: 5 companies,
1,778 openings); apply queue and notifications (#15); starter companies, search profile,
pay, locations and match tips (#16).

**Still open from earlier sessions:**
- `claude/profile-location-dropdowns` (held, unpushed, needs a rebase).
- Legal gaps: no contact email or governing-law state (wait on a rename), Moonshot and
  Neon facts in `/privacy` unverified, no lawyer review. LinkedIn sign-in untested (no app).

**Not built:** interview prep, cover-letter editing, outcome tracking, MCP server, browser
extension, email notifications.

**Known weaknesses:** restored bullets land at the end of their role; undo lives only for the open page;
the ATS check uses one extractor (unpdf).

## Next

See `docs/PLAN.md`. In short, waiting on the owner:
1. Auto-tailor is built and opt-in; the prepaid Moonshot balance (no auto-reload) is the hard cap. Try it with the real model.
2. Adzuna and USAJOBS API keys, then role search across all companies.

Also outstanding: publish the Google OAuth app out of Testing; rename the project
(`SITE_NAME`), then set the contact email and state; buy a domain for Resend email.
**Internal goal, never in copy:** résumés made here get picked more than 50% of the time,
measured by outcome tracking.

## Working locally

- `git pull` on `main` before running locally. `web/.env.local` may point at the
  production database: use throwaway `@example.com` accounts, never real data.

## Session History

- **Pre-log** (up to 2026-06-27, commits `b6f309f`…`7b44846`) - Built the plugin: eight skills + commands, ATS rules, themeable HTML template, WeasyPrint PDF pipeline, plugin packaging, `INSTRUCTIONS.md`. Not recorded as dated sessions; see HANDOVER "Current state" and "Roadmap".
- **S1** (2026-09-19 → 09-22) - Built and deployed the web app: specs + mockup, `core/` extraction, Next.js/Neon/Kimi, test login, jobs, tailoring, cover letters; code-enforced anti-fabrication after an audit found 8 skills stuffed from a JD; gap and metric questions.
- **S2** (2026-09-24) - Market research (no competitor enforces anti-fabrication; "75% auto-rejected by ATS" is a 2012 sales pitch) → dropped the planned "80% guarantee", no auto-apply, pricing on hold. Built: fit score from verified evidence (`core/job-match.md` replaces gap-questions; spread 13 → 2 pts over 4 live rounds), AI disclosure, delete/applied, filler-phrase check, restored bullets, inline number flags, elapsed counters, `/ats-check`, hand-written .docx. 81 → 108 tests; not pushed.
- **S3** (2026-09-27 → 10-01) - Onboarding at `/start` from a résumé and/or LinkedIn (PDF or export zip via a hand-written zip/CSV reader); guided builder for people with neither (`core/resume-build.md`, answers as source, checked by `verifyTailoring`); then real accounts on Better Auth (email + password, Google, LinkedIn; user id fills `sid`), career basics, `/admin` with reset links (no domain yet for email; self-hosted BunMail rejected). 108 → 110 tests; 17 commits, not pushed.
- **S4** (2026-10-01) - Merged `main`, pushed, opened PR #3; Google OAuth client + Vercel env, Google sign-in working locally. Legal layer: proxy-enforced `/agree` clickwrap (Terms + Privacy, AI, 16+; version recorded), `/privacy` written against the code, `/terms`, `/help`, profile menu, `/settings` with data export and one-transaction account deletion, fonts self-hosted. Contact email and state wait on a rename. 110 → 117 tests; `a7d4b48` not pushed.
- **S5** (2026-10-16 → 10-17) - Competitor refresh (Sonnet subagent; prices unverified): still no rival checks for invented content; the table stakes we lack are a job tracker/extension, a LinkedIn optimizer and interview prep; recruiters distrust AI résumés. Owner wants every part improved; prompts are drafts; a 50% picked rate is the internal goal, never a claim. Built inline editing subagent-driven (spec → plan → 5 reviewed tasks → whole-branch review, which caught redirected saves showing "Saved"), clicked through live, merged (PR #5); auth switch + dark-mode fixes (PR #6); location/source dropdowns (held branch); the Workbench redesign ran in a parallel session (PR #7). 120 → 141 tests here, 178 after the redesign.
- **S6** (2026-10-17) - Public landing page at `/` for signed-out visitors (proxy exempts exactly `/`; scripted typing demo, use cases, integrations, plans); Codex review caught two over-claims (Google card on deployments without keys, "export any résumé"), both fixed; then purple became the app accent and the sidebar became a sticky top bar (`AppNav`, name top-right, tabs fold into the menu below 1024px). PR #9, 178 tests, not merged; the Pro card conflicts with zero monetization.
- **S7** (2026-10-18 → 2026-12-12) - PRs #9–#16: landing page and top bar, prompt test set, applyable review fixes, LinkedIn fixer and cold email, richer profile, followed-company job pull (daily cron), apply queue with notifications (the person always submits), starter companies and AI search profile. Added `docs/PRD.md` and `docs/PLAN.md`.
