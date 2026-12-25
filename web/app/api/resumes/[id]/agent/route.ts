import { requireSid } from '@/lib/auth';
import { ensureSchema, sql } from '@/lib/db';
import { readNote } from '@/lib/resume-edit';
import { loadPrompt } from '@/lib/prompts';
import { completeText } from '@/lib/provider';
import { extractJsonObject } from '@/lib/extract-json';
import { ResumeSchema } from '@/lib/resume-schema';
import { MAX_EDIT_BYTES } from '@/lib/resume-edit';
import {
  agentMessage,
  estimatePages,
  keepAgentEdits,
  personWords,
  MAX_NOTES_CHARS,
  MAX_POSTING_CHARS,
  MAX_TURN_CHARS,
  type ChatTurn,
} from '@/lib/resume-agent';

export const runtime = 'nodejs';
export const maxDuration = 180;

/**
 * The résumé assistant: one turn of reading the person's needs and proposing edits. Saves
 * nothing; the editor applies what the person picks. Edits that add anything the résumé or
 * the person's own words do not say are dropped here.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let sid: string;
  try {
    sid = await requireSid();
  } catch {
    return Response.json({ error: 'Sign in again to continue.' }, { status: 401 });
  }
  const { id } = await params;

  const raw = await req.text();
  if (raw.length > MAX_EDIT_BYTES + MAX_POSTING_CHARS * 2 + MAX_TURN_CHARS * 24) {
    return Response.json({ error: 'That is too long.' }, { status: 413 });
  }
  let body: { resume?: unknown; pages?: unknown; target?: unknown; notes?: unknown; posting?: unknown; jobId?: unknown; chat?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: 'Malformed request.' }, { status: 400 });
  }
  const parsed = ResumeSchema.safeParse(body.resume);
  if (!parsed.success) return Response.json({ error: 'Save the résumé first, then try again.' }, { status: 400 });
  const resume = parsed.data;

  const target = body.target === 2 ? 2 : 1;
  const measured = Number(body.pages);
  const pagesNow = Number.isFinite(measured) && measured > 0 && measured < 20 ? measured : estimatePages(resume);
  const text = (x: unknown, n: number) => (typeof x === 'string' ? x.trim().slice(0, n) : '');
  const notes = text(body.notes, MAX_NOTES_CHARS);
  const chat: ChatTurn[] = (Array.isArray(body.chat) ? body.chat : [])
    .filter((t): t is ChatTurn => (t?.who === 'me' || t?.who === 'ai') && typeof t?.text === 'string' && t.text.trim() !== '')
    .slice(-12)
    .map((t) => ({
      who: t.who,
      text: t.text.trim().slice(0, MAX_TURN_CHARS),
      ...(t.who === 'me' && typeof t.re === 'string' && t.re.trim() ? { re: t.re.trim().slice(0, 200) } : {}),
    }));

  await ensureSchema();
  const rows = (await sql()`
    SELECT r.job_id, r.parent_id, r.source_text, j.description, p.target_role, p.years_experience, p.search_status
    FROM resumes r
    LEFT JOIN jobs j ON j.id = r.job_id AND j.sid = ${sid}
    LEFT JOIN profiles p ON p.sid = ${sid}
    WHERE r.id = ${id} AND r.sid = ${sid}`) as unknown as {
    job_id: string | null;
    parent_id: string | null;
    source_text: string | null;
    description: string | null;
    target_role: string | null;
    years_experience: string | null;
    search_status: string | null;
  }[];
  if (!rows[0]) return Response.json({ error: 'That résumé was not found.' }, { status: 404 });
  // A tailored copy is fitted to its own job; a master may be aimed at a saved job or a pasted posting.
  const saved =
    !rows[0].job_id && typeof body.jobId === 'string' && body.jobId
      ? ((await sql()`SELECT description FROM jobs WHERE id = ${body.jobId} AND sid = ${sid}`) as unknown as { description: string }[])[0]
      : undefined;
  const posting = rows[0].description ?? saved?.description ?? text(body.posting, MAX_POSTING_CHARS);

  try {
    const { text: out } = await completeText({
      system: loadPrompt('resume-agent'),
      messages: [
        {
          role: 'user',
          content: agentMessage({ resume, pagesNow, target, posting, targetRole: rows[0].target_role ?? '',
            profile: { years: rows[0].years_experience, status: rows[0].search_status },
            notes,
            chat,
          }),
        },
      ],
    });
    // A tailored copy's flagged numbers may not be written into new text, where a save would clear the flag.
    const flags = rows[0].parent_id ? (readNote(rows[0].source_text).audit?.unsupportedNumbers ?? []) : [];
    const kept = keepAgentEdits(resume, extractJsonObject(out), personWords(notes, chat), new Date(), flags);
    return Response.json({ ok: true, ...kept });
  } catch (err) {
    console.error('[resumes/agent] failed', err);
    return Response.json({ error: 'That did not go through. Your résumé is unchanged; try again.' }, { status: 502 });
  }
}
