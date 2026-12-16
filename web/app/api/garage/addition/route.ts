import { requireSid } from '@/lib/auth';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonObject } from '@/lib/extract-json';
import { ResumeSchema } from '@/lib/resume-schema';
import { MAX_EDIT_BYTES } from '@/lib/resume-edit';
import { additionMessage, keepAddition, MAX_ADDITION_CHARS } from '@/lib/resume-addition';

export const runtime = 'nodejs';
export const maxDuration = 180;

/**
 * "Add something else": places the person's own words on their résumé as bullets under
 * existing roles, skills and certifications. Saves nothing; the editor adds what the
 * person picks through its normal save. Anything their words do not say is dropped.
 */
export async function POST(req: Request) {
  try {
    await requireSid();
  } catch {
    return Response.json({ error: 'Sign in again to continue.' }, { status: 401 });
  }

  const raw = await req.text();
  if (raw.length > MAX_EDIT_BYTES + MAX_ADDITION_CHARS * 4) return Response.json({ error: 'That is too long.' }, { status: 413 });
  let body: { resume?: unknown; text?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: 'Malformed request.' }, { status: 400 });
  }
  const parsed = ResumeSchema.safeParse(body.resume);
  const words = typeof body.text === 'string' ? body.text.trim() : '';
  if (!parsed.success) return Response.json({ error: 'Save the résumé first, then try again.' }, { status: 400 });
  if (words.length < 3 || words.length > MAX_ADDITION_CHARS) {
    return Response.json({ error: `Write a few words, up to ${MAX_ADDITION_CHARS} characters.` }, { status: 400 });
  }

  try {
    const { text } = await completeText({
      system: loadPrompt('resume-addition'),
      messages: [{ role: 'user', content: additionMessage(parsed.data, words) }],
    });
    const kept = keepAddition(parsed.data, words, extractJsonObject(text));
    return Response.json({ ok: true, ...kept });
  } catch (err) {
    console.error('[garage/addition] failed', err);
    return Response.json({ error: 'That did not go through. Your words are still here; try again.' }, { status: 502 });
  }
}
