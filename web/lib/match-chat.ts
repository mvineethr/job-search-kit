import type { Level } from './question-schema';
import type { MatchView, MatchedRequirement } from './match';
import { addsNothing } from './review-fixes';

/**
 * The "Tell us more" chat on a job page. The person writes about their experience in
 * their own words; a model only sorts those words onto the requirements still open,
 * and code decides what may be kept. Nothing is saved until the person confirms each
 * answer through the normal answers form, so the person, not the model, sets the level.
 */

export const MAX_WORDS = 2000;

export type OpenRequirement = Pick<MatchedRequirement, 'id' | 'skill' | 'text' | 'kind'> & { question: string };
export type ChatSuggestion = { id: string; skill: string; text: string; level: Level; detail: string };

/**
 * Requirements a person's words can still raise: skills and experience (answers never
 * decide a degree, a visa or a location), not yet shown. Must-haves first.
 */
export function openForChat(view: MatchView): OpenRequirement[] {
  return view.requirements
    .filter((r) => (r.category === 'skill' || r.category === 'experience') && (r.status === 'missing' || r.status === 'partial'))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'must' ? -1 : 1))
    .slice(0, 20)
    .map((r) => ({
      id: r.id,
      skill: r.skill,
      text: r.text,
      kind: r.kind,
      question: r.question || `Have you worked with ${r.skill}? Where, and what did you do with it?`,
    }));
}

/** The message the match-chat prompt receives: open requirements and the person's words, nothing else. */
export function chatMessage(open: OpenRequirement[], words: string, focus?: string): string {
  const lines = ['REQUIREMENTS STILL OPEN:', ...open.map((r) => `${r.id} | ${r.skill} | ${r.text}`)];
  if (focus && open.some((r) => r.id === focus)) lines.push('', `ASKED ABOUT: ${focus}`);
  lines.push('', `WHAT I WROTE:\n${words.trim()}`);
  return lines.join('\n');
}

const MODEL_LEVELS = new Set<Level>(['none', 'some', 'solid']);

/**
 * What survives of the model's reading. Unknown ids are dropped; "deep" becomes "solid"
 * (a strength is the person's call); a detail that claims a number, name or outcome the
 * person did not write is replaced by their own words.
 */
export function keepChatAnswers(open: OpenRequirement[], words: string, raw: unknown): ChatSuggestion[] {
  const byId = new Map(open.map((r) => [r.id, r]));
  const list = (raw as { answers?: unknown })?.answers;
  if (!Array.isArray(list)) return [];
  const own = words.replace(/\s+/g, ' ').trim();
  const seen = new Set<string>();
  const out: ChatSuggestion[] = [];
  for (const item of list) {
    const a = item as { id?: unknown; level?: unknown; detail?: unknown };
    const r = typeof a.id === 'string' ? byId.get(a.id) : undefined;
    if (!r || seen.has(r.id)) continue;
    const level: Level = a.level === 'deep' ? 'solid' : MODEL_LEVELS.has(a.level as Level) ? (a.level as Level) : 'some';
    const said = typeof a.detail === 'string' ? a.detail.replace(/\s+/g, ' ').trim() : '';
    const source = `${words} \n ${r.skill}`.toLowerCase();
    const detail = level === 'none' ? '' : said && addsNothing(source, said) ? said.slice(0, 300) : own.slice(0, 300);
    seen.add(r.id);
    out.push({ id: r.id, skill: r.skill, text: r.text, level, detail });
  }
  return out;
}
