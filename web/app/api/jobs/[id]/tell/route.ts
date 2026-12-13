import { z } from 'zod';
import { requireSid } from '@/lib/auth';
import { ensureSchema, sql, type JobRow } from '@/lib/db';
import { loadAnswers } from '@/lib/answers';
import { readMatch, viewMatch } from '@/lib/match';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonObject } from '@/lib/extract-json';
import { chatMessage, keepChatAnswers, MAX_WORDS, openForChat } from '@/lib/match-chat';

export const runtime = 'nodejs';
export const maxDuration = 180;

const Body = z.object({
  text: z.string().trim().min(2).max(MAX_WORDS),
  focus: z.string().max(64).optional(),
});

/**
 * The job page's "Tell us more" chat. Reads what the person wrote against this job's
 * open requirements and returns suggested answers. Saves nothing: the person checks
 * each one and saves it through /api/answers, the same as the questions page.
 * The model sees the open requirements and the person's words only — no résumé, no profile.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let sid: string;
  try {
    sid = await requireSid();
  } catch {
    return Response.json({ error: 'Sign in again to continue.' }, { status: 401 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Write a sentence or two first.' }, { status: 400 });
  const { text, focus } = parsed.data;

  const { id } = await ctx.params;
  await ensureSchema();
  const job = ((await sql()`SELECT match FROM jobs WHERE id = ${id} AND sid = ${sid}`) as unknown as JobRow[])[0];
  const match = readMatch(job?.match);
  if (!match) return Response.json({ error: 'Check your fit for this job first.' }, { status: 404 });

  const open = openForChat(viewMatch(match, await loadAnswers(sid)));
  if (open.length === 0) return Response.json({ ok: true, suggestions: [] });

  try {
    const { text: reply } = await completeText({
      system: loadPrompt('match-chat'),
      messages: [{ role: 'user', content: chatMessage(open, text, focus) }],
      tier: 'fast',
    });
    return Response.json({ ok: true, suggestions: keepChatAnswers(open, text, extractJsonObject(reply)) });
  } catch (err) {
    console.error('[jobs/tell] failed', err);
    return Response.json({ error: 'That did not go through. Your words are still here; try again.' }, { status: 502 });
  }
}
