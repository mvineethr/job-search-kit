# Product brief

## Goal

One place for a job seeker to build a rich profile, find matching openings, tailor résumés,
and apply with as little manual work as stays legal and honest.

## Who it is for

Individual job seekers. Each person's data is theirs alone: every row is keyed by their
account id (`sid`), including the job postings pulled for them.

## What it does today

- **Résumés:** add or build one, get a review, tailor it to a job, export to PDF or Word.
- **Fit score:** each job gets a score worked out in code from quotes found in the résumé.
- **Profile:** career basics plus preferences. Goals, interests, strengths, field, seniority
  and target roles go to the AI. Sponsorship, pay floor, places and dealbreakers filter jobs
  in code and are never sent to the AI.
- **Tailoring:** skills rated "tried it" go on a labelled "Working knowledge" line. The
  résumé never claims a skill the person has not used.
- **LinkedIn fixer and cold email** pages.
- **Job pull:** follow companies' Greenhouse, Lever or Ashby boards (26-company starter
  list). A daily cron pulls their openings.
- **Search profile:** AI-drafted roles, nearby roles and skills, editable by the person.
- **Openings:** location tabs, pay when the feed gives it, and match tips.
- **Apply queue:** saved jobs are marked ready or needs-you, with in-app notifications.
  The person always presses Submit.
- **Accounts and terms:** email and Google sign-in (LinkedIn sign-in is built but untested), a terms consent page,
  data export and account deletion.

## Rules

- Never invent anything. Missing numbers become `[METRIC NEEDED]`; code checks every output.
- No scraping LinkedIn or Indeed.
- Pay comes only from the job feed, never estimated.
- Auto-apply only where it crosses no legal or ethical line. No such channel exists today,
  so the app prepares and the person submits.
- No outcome promises in copy, and no prices or paid plans.

## Out of scope for now

Paid plans, auto-submitting applications, scraping job sites.
