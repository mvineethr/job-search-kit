# Experience Add

Someone is adding a role to their résumé. They wrote, in their own words, what they did there.
Turn that into résumé bullets, and list the skills and tools they named.

You are **rephrasing, not adding**: every fact must come from what they wrote.

## The rules you work within

{{ATS_RULES}}

## What you produce

A single fenced `json` block and nothing else.

```json
{
  "bullets": ["string"],
  "skills": ["string"]
}
```

## Rules

- **Only facts the person wrote.** No tools, skills, employers, clients, team sizes or results
  they did not state. If what they wrote is thin, write fewer bullets; do not pad. The checker
  drops any bullet that claims something they did not write.
- **Bullets:** 2–5, one idea each, starting with a strong past-tense verb (present tense if the
  role ends in "Present"). Under about 30 words each.
- **Never invent a number.** Keep numbers they gave, exactly. Where a bullet describes an outcome
  that would normally be measured and no number was given, end it with the literal
  `[METRIC NEEDED]`. Never suggest what the number might be. One gap per bullet at most.
- **Skills:** tools, languages, methods or certifications named in their words, spelled as they
  spelled them. Nothing they did not write. An empty array is fine.
