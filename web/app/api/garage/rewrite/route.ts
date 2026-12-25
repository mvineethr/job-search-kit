import { requireSid } from '@/lib/auth';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonArray } from '@/lib/extract-json';
import { rewriteMessage } from '@/lib/messages';
import { ResumeSchema } from '@/lib/resume-schema';
import { MAX_EDIT_BYTES, readNote } from '@/lib/resume-edit';
import { ensureSchema, sql } from '@/lib/db';
import { keepRewrites } from '@/lib/garage';

export const runtime = 'nodejs';
export const maxDuration = 180;

/**
 * Better wordings for one bullet. The editor sends its current résumé (it may be ahead
 * of the saved one) and the bullet; the model sees only the bullet and its role. Every
 * option goes through the same check as the review's fixes, so none adds a number,
 * name or outcome the bullet lacks.
 */
export async function POST(req: Request) {
  let sid: string;
  try {
    sid = await requireSid();
  } catch {
    return Response.json({ error: 'Sign in again to get suggestions.' }, { status: 401 });
  }

  const raw = await req.text();
  if (raw.length > MAX_EDIT_BYTES) return Response.json({ error: 'That résumé is too long.' }, { status: 413 });
  let body: { id?: unknown; resume?: unknown; role?: unknown; bullet?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: 'Malformed request.' }, { status: 400 });
  }
  const parsed = ResumeSchema.safeParse(body.resume);
  const bullet = typeof body.bullet === 'string' ? body.bullet.trim() : '';
  const role = typeof body.role === 'number' ? parsed.data?.experience[body.role] : undefined;
  if (!parsed.success || !role || !role.bullets.includes(bullet)) {
    return Response.json({ error: 'Save the bullet first, then ask again.' }, { status: 400 });
  }

  // A tailored copy's flagged numbers, read from the server, never the request: no rewrite may keep one.
  let flagged: string[] = [];
  if (typeof body.id === 'string') {
    await ensureSchema();
    const row = ((await sql()`SELECT source_text, parent_id FROM resumes WHERE id = ${body.id} AND sid = ${sid}`) as unknown as {
      source_text: string | null;
      parent_id: string | null;
    }[])[0];
    if (row?.parent_id) flagged = readNote(row.source_text).audit?.unsupportedNumbers ?? [];
  }

  try {
    const { text } = await completeText({
      system: loadPrompt('bullet-rewrite'),
      messages: [{ role: 'user', content: rewriteMessage(role, bullet) }],
    });
    const options = extractJsonArray(text) ?? [];
    const kept = keepRewrites(parsed.data, bullet, options, flagged);
    return Response.json({ ok: true, options: kept, dropped: options.length - kept.length });
  } catch (err) {
    console.error('[garage/rewrite] failed', err);
    return Response.json({ error: 'No suggestions this time. Your bullet is unchanged; try again.' }, { status: 502 });
  }
}
