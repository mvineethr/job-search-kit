import { after } from 'next/server';
import { refreshSearchProfile } from '@/lib/search-profile';
import { randomUUID } from 'node:crypto';
import { requireSid } from '@/lib/auth';
import { ensureSchema, sql } from '@/lib/db';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonObject } from '@/lib/extract-json';
import { ResumeSchema } from '@/lib/resume-schema';
import { verifyTailoring } from '@/lib/verify-tailoring';
import { BuildAnswersSchema, answersToResume, answersToText, stripUnsupportedClaims } from '@/lib/build-answers';
import type { Resume } from '@/lib/resume-schema';
import { upsertProfile } from '@/lib/profile';

export const runtime = 'nodejs';
export const maxDuration = 180;

/**
 * Builds a master résumé from guided answers. Called with fetch, not a form post,
 * so a failure leaves the answers on screen. The flattened answers are stored as
 * source_text: they are the person's own words and the original for tailoring.
 */
export async function POST(req: Request) {
  let sid: string;
  try {
    sid = await requireSid();
  } catch {
    return Response.json({ error: 'Sign in first.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = BuildAnswersSchema.safeParse(body);
  // "Use my words": no model, the answers go in as written.
  const plain = body?.plain === true;
  if (!parsed.success) {
    return Response.json(
      { error: 'Add your name, and for each role a title, company and what you did there.' },
      { status: 400 },
    );
  }
  const answers = parsed.data;
  const source = answersToText(answers);

  async function save(content: Resume) {
    await ensureSchema();
    const id = randomUUID();
    await sql()`
      INSERT INTO resumes (id, sid, title, source_text, content)
      VALUES (${id}, ${sid}, 'My résumé', ${source}, ${JSON.stringify(content)})`;
    await upsertProfile(sid, answers.name);
    after(() => refreshSearchProfile(sid)); // the search profile learns from this without asking anything
    return Response.json({ id });
  }

  if (plain) {
    try {
      return await save(answersToResume(answers));
    } catch (err) {
      console.error('[profile/build] plain save failed', err);
      return Response.json({ error: 'The résumé could not be saved this time. Your answers are still here — try again.' }, { status: 502 });
    }
  }

  try {
    const { text: reply } = await completeText({
      system: loadPrompt('resume-build'),
      tier: 'primary', // writing bullets needs judgment; parse-grade models over-reach
      messages: [{ role: 'user', content: source }],
    });
    const built = ResumeSchema.safeParse(extractJsonObject(reply));
    if (!built.success) throw new Error('built JSON did not match the schema');

    // The answers are the only source. Unsupported skills are removed by the
    // verifier; unsupported numbers and employers are removed here too, because a
    // master shows no audit and would pass them on to every later tailoring.
    const { cleaned: noSkills, audit } = verifyTailoring(built.data, null, source);
    const cleaned = stripUnsupportedClaims(noSkills, audit);

    return await save(cleaned);
  } catch (err) {
    console.error('[profile/build] failed', err);
    return Response.json(
      { error: 'The résumé could not be written this time. Your answers are still here — try again.' },
      { status: 502 },
    );
  }
}
