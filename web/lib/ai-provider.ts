/**
 * Which company runs the AI: Anthropic (Claude) once ANTHROPIC_API_KEY is set, else Moonshot (Kimi).
 * AI_PROVIDER=moonshot forces Kimi even with the key set. No imports, so the legal pages and the
 * Terms version can read it without loading an SDK.
 */
export function usingClaude(): boolean {
  if ((process.env.AI_PROVIDER ?? '').trim().toLowerCase() === 'moonshot') return false;
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}
