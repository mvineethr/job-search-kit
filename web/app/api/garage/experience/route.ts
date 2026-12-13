import { z } from 'zod';
import { requireSid } from '@/lib/auth';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonObject } from '@/lib/extract-json';
import { experienceMessage } from '@/lib/messages';
import { keepNewBullets, keepNewSkills } from '@/lib/garage';

export const runtime = 'nodejs';
export const maxDuration = 180;

const text = z.string().trim();
const Body = z.object({
  title: text.min(1).max(200),
  company: text.min(1).max(200),
  end: text.max(40).default(''),
  did: text.min(10).max(6000),
  skills: z.array(z.string()).max(200).default([]),
});

/**
 * Tidies a new role's description into bullets. Saves nothing: the editor shows the
 * bullets for the person to change, then adds the role through its normal save.
 * Bullets that claim anything the description lacks are dropped, not repaired.
 */
export async function POST(req: Request) {
  try {
    await requireSid();
  } catch {
    return Response.json({ error: 'Sign in again to continue.' }, { status: 401 });
  }

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'Add a title, a company and a sentence or two about what you did.' }, { status: 400 });
  }
  const role = parsed.data;

  try {
    const { text: reply } = await completeText({
      system: loadPrompt('experience-add'),
      messages: [{ role: 'user', content: experienceMessage(role) }],
    });
    const out = (extractJsonObject(reply) ?? {}) as { bullets?: unknown; skills?: unknown };
    const { kept, dropped } = keepNewBullets(role, Array.isArray(out.bullets) ? out.bullets : []);
    const skills = keepNewSkills(role, Array.isArray(out.skills) ? out.skills : [], role.skills);
    if (kept.length === 0) {
      return Response.json({ error: 'No bullets passed the check this time. Use your own words, or try again.' }, { status: 502 });
    }
    return Response.json({ ok: true, bullets: kept, skills, dropped });
  } catch (err) {
    console.error('[garage/experience] failed', err);
    return Response.json({ error: 'That did not go through. Your words are still here; try again.' }, { status: 502 });
  }
}
