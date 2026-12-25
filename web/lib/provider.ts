import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { usingClaude } from './ai-provider';

/**
 * primary  — the careful model, for work that needs judgment (review, tailoring)
 * fast     — for mechanical work (parsing a résumé into fields). Transcription needs
 *            no deliberation: on kimi-k3 it took 47s, most of it thinking about a job
 *            that is copy-and-label.
 * fallback — used only when the primary is unavailable (429 / 5xx)
 */
export type Tier = 'primary' | 'fast' | 'fallback';

export type ProviderConfig = {
  /** 'claude' goes through Anthropic's SDK; anything else is an OpenAI-compatible endpoint (Moonshot). */
  kind?: 'openai' | 'claude';
  baseURL: string;
  apiKey: string;
  model: string;
  /**
   * Reasoning models default to maximum deliberation. Measured on a résumé review:
   * kimi-k3 at the default 'max' took 107s and produced 11 findings; at 'low' it
   * took 33s and produced 12. Maximum effort bought nothing but latency, so this
   * is set explicitly rather than left to the provider's default.
   */
  effort?: string;
};

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

/**
 * Claude models, picked per job by the tier the caller already names:
 * Sonnet writes (review, match, tailoring, letters, the résumé assistant, rewrites);
 * Haiku does the quick jobs (reading a résumé into fields, search terms, metric questions).
 *
 * The owner wants each family's newest model, not a fixed version (2026-12-25), and the API
 * has no "latest" name for current models. So `latest:<family>` is looked up from the
 * Models API: the newest model of that family released no earlier than the known-good one
 * below, that still takes adaptive thinking and effort (the request shape this file sends).
 * If the lookup fails, the known-good one is used. CLAUDE_PRIMARY_NAME / CLAUDE_FAST_NAME pin one.
 */
export const CLAUDE_MODELS = { primary: 'latest:sonnet', fast: 'latest:haiku' } as const;
export const CLAUDE_KNOWN_GOOD = { sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' } as const;
type Family = keyof typeof CLAUDE_KNOWN_GOOD;

type ModelInfo = {
  id: string;
  created_at: string;
  capabilities?: {
    thinking?: { types?: { adaptive?: { supported?: boolean } } };
    effort?: { supported?: boolean };
  } | null;
};

/** Pure, so it can be tested: the newest usable model of a family, or the known-good one. */
export function newestOf(family: Family, models: ModelInfo[]): string {
  const known = models.find((m) => m.id === CLAUDE_KNOWN_GOOD[family]);
  const floor = known ? Date.parse(known.created_at) : 0;
  // Plain family ids only (claude-sonnet-5-6), not variants with extra suffixes.
  const shape = new RegExp(`^claude-${family}-\\d+(-\\d+)?$`);
  const usable = models.filter(
    (m) =>
      shape.test(m.id) &&
      Date.parse(m.created_at) >= floor &&
      // Unknown capabilities count as unsupported: a 400 from a new model has no fallback.
      m.capabilities?.thinking?.types?.adaptive?.supported === true &&
      m.capabilities?.effort?.supported === true,
  );
  usable.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return usable[0]?.id ?? CLAUDE_KNOWN_GOOD[family];
}

const LOOKUP_TTL_MS = 6 * 60 * 60 * 1000;
let lookup: { at: number; models: Promise<ModelInfo[]> } | null = null;

/** Turns `latest:sonnet` into a model id; any other name is returned as it is. */
export async function resolveModel(name: string, apiKey = process.env.ANTHROPIC_API_KEY ?? ''): Promise<string> {
  const m = /^latest:(sonnet|haiku)$/.exec(name);
  if (!m) return name;
  const family = m[1] as Family;
  if (!lookup || Date.now() - lookup.at > LOOKUP_TTL_MS) {
    const client = new Anthropic({ apiKey: apiKey.trim() });
    const models = (async () => {
      const all: ModelInfo[] = [];
      for await (const info of client.models.list()) all.push(info as unknown as ModelInfo);
      return all;
    })();
    lookup = { at: Date.now(), models };
    // A failed lookup is retried on the next request, not cached for hours.
    models.catch(() => {
      lookup = null;
    });
  }
  try {
    const id = newestOf(family, await lookup.models);
    if (id !== lastPicked[family]) {
      console.log(`[provider] ${family}: using ${id}`);
      lastPicked[family] = id;
    }
    return id;
  } catch (err) {
    console.error('[provider] model lookup failed, using the known-good model', (err as { status?: number })?.status);
    return CLAUDE_KNOWN_GOOD[family];
  }
}
const lastPicked: Partial<Record<Family, string>> = {};

export { usingClaude };

function claudeConfig(tier: Tier): ProviderConfig {
  const apiKey = process.env.ANTHROPIC_API_KEY!.trim();
  // Low matches what the app was tuned at on Kimi; the review asks for medium via PROMPT_EFFORT.
  const effort = process.env.CLAUDE_EFFORT || 'low';
  const fast = process.env.CLAUDE_FAST_NAME || CLAUDE_MODELS.fast;
  // The fallback stays with Anthropic: sending a résumé to a second company because the
  // first was busy would break what /privacy says. Haiku stands in when Sonnet is overloaded.
  const model = tier === 'primary' ? process.env.CLAUDE_PRIMARY_NAME || CLAUDE_MODELS.primary : fast;
  return { kind: 'claude', baseURL: '', apiKey, model, effort };
}

/**
 * Fall back only when the primary is unavailable — rate limited, down, or unreachable.
 * A 4xx that is not 429 means we sent something wrong; retrying elsewhere would hide
 * our own bug behind a second provider's response.
 */
export function shouldFallback(err: { status?: number; type?: string; message?: string }): boolean {
  const status = err?.status;
  if (status === undefined) return true; // network-level failure
  // The fallback bills the same account, so an empty balance fails there too.
  if (isOutOfCredit(err)) return false;
  if (status === 429) return true;
  return status >= 500;
}

/**
 * The account has run out of credit (prepaid balance empty, or the provider's quota hit).
 * Moonshot answers 429 like a rate limit, but with type `exceeded_current_quota_error`;
 * retrying does not help, only a top-up does. The message check covers gateways that drop the type.
 */
export function isOutOfCredit(err: unknown): boolean {
  const e = (err ?? {}) as { status?: number; type?: string; message?: string; error?: { type?: string } };
  if (e.type === 'exceeded_current_quota_error' || e.error?.type === 'exceeded_current_quota_error') return true;
  // Anthropic answers an empty prepaid balance with a 400 that names the credit balance.
  if (e.status === 400 && /credit balance is too low/i.test(e.message ?? '')) return true;
  if (e.status !== 429 && e.status !== 402 && e.status !== 403) return false;
  return /insufficient balance|exceeded your current quota|quota is insufficient|balance is insufficient/i.test(e.message ?? '');
}

export function pickConfig(tier: Tier): ProviderConfig | null {
  if (usingClaude()) return claudeConfig(tier);
  if (tier === 'fast') {
    // Only a model name is required: it shares the primary's endpoint and key,
    // since it is normally a sibling model on the same provider.
    const model = process.env.MODEL_FAST_NAME ?? '';
    if (!model) return null; // unset => use the primary for everything
    return {
      baseURL: process.env.MODEL_FAST_BASE_URL || process.env.MODEL_PRIMARY_BASE_URL || '',
      apiKey: process.env.MODEL_FAST_KEY || process.env.MODEL_PRIMARY_KEY || '',
      model,
      effort: process.env.MODEL_FAST_EFFORT || undefined,
    };
  }

  const prefix = tier === 'primary' ? 'MODEL_PRIMARY' : 'MODEL_FALLBACK';
  const baseURL = process.env[`${prefix}_BASE_URL`] ?? '';
  const apiKey = process.env[`${prefix}_KEY`] ?? '';
  const model = process.env[`${prefix}_NAME`] ?? '';
  const effort = process.env[`${prefix}_EFFORT`] ?? '';

  if (!baseURL || !apiKey || !model) {
    if (tier === 'primary') {
      throw new Error(
        'Primary model is not configured. Set MODEL_PRIMARY_BASE_URL, MODEL_PRIMARY_KEY and MODEL_PRIMARY_NAME.',
      );
    }
    return null; // a fallback is optional
  }
  return { baseURL, apiKey, model, effort: effort || undefined };
}

type DeltaChunk = {
  choices: Array<{ delta?: { content?: string | null; reasoning_content?: string | null } }>;
};

/**
 * Reasoning models emit their thinking on `reasoning_content` for a long time
 * before the first `content` token — measured at 28s on a one-sentence question
 * and 84s on a résumé review. Dropping it means the user watches a blank panel
 * while hundreds of chunks arrive, so it is surfaced as progress instead.
 */
export type StreamEvent = { type: 'reasoning' | 'content'; text: string };

/**
 * `reset`: Claude declined and another Claude model is answering the same request from the
 * start, so text collected so far belongs to the declined answer. Never leaves this module.
 */
type InnerEvent = StreamEvent | { type: 'reset' };

async function* toEventStream(stream: AsyncIterable<DeltaChunk>): AsyncIterable<InnerEvent> {
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta;
    if (!delta) continue;
    if (delta.reasoning_content) yield { type: 'reasoning', text: delta.reasoning_content };
    if (delta.content) yield { type: 'content', text: delta.content };
  }
}

type ClaudeStreamEvent = Anthropic.Beta.Messages.BetaRawMessageStreamEvent;

async function* fromClaude(stream: AsyncIterable<ClaudeStreamEvent>): AsyncIterable<InnerEvent> {
  for await (const ev of stream) {
    if (ev.type === 'content_block_start' && ev.content_block.type === 'fallback') yield { type: 'reset' };
    if (ev.type !== 'content_block_delta') continue;
    if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) yield { type: 'reasoning', text: ev.delta.thinking };
    if (ev.delta.type === 'text_delta' && ev.delta.text) yield { type: 'content', text: ev.delta.text };
  }
}

/**
 * Opens the stream and waits for the provider to accept the request, so a 429 or 5xx is
 * thrown here, where the fallback can catch it, rather than halfway through reading.
 */
async function open(
  config: ProviderConfig,
  system: string,
  messages: ChatMessage[],
  refusalFallbackOk: boolean,
): Promise<AsyncIterable<InnerEvent>> {
  if (config.kind === 'claude') {
    const client = new Anthropic({ apiKey: config.apiKey });
    const model = await resolveModel(config.model, config.apiKey);
    // Sonnet can decline a request its safety checks misread; 'default' lets Anthropic rerun it
    // on another Claude model inside the same call. Haiku has no such fallback. Only for collected
    // text: a live stream can't take back what it already showed.
    const refusalFallback = refusalFallbackOk && model.startsWith('claude-sonnet')
      ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
      : {};
    const s = await client.beta.messages.create({
      model,
      // Thinking counts toward this. Our largest output, a tailored résumé, is a few thousand tokens.
      max_tokens: 32000,
      stream: true,
      // Prompts in core/ are long and identical for everyone, so caching them cuts their cost ~90%.
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
      // Summaries of the thinking feed the progress panel; the default would send empty text.
      thinking: { type: 'adaptive', display: 'summarized' },
      ...(config.effort
        ? { output_config: { effort: config.effort as Anthropic.Beta.Messages.BetaOutputConfig['effort'] } }
        : {}),
      ...refusalFallback,
    });
    return fromClaude(s);
  }

  const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL });
  const s = await client.chat.completions.create({
    model: config.model,
    stream: true,
    ...(config.effort ? { reasoning_effort: config.effort } : {}),
    messages: [{ role: 'system', content: system }, ...messages],
  } as Parameters<typeof client.chat.completions.create>[0]);
  return toEventStream(s as unknown as AsyncIterable<DeltaChunk>);
}

type CompletionOpts = {
  system: string;
  messages: ChatMessage[];
  tier?: 'primary' | 'fast';
  /** Overrides the tier's configured effort. The fallback keeps its own: it is a different model. */
  effort?: string;
};

async function openWithFallback(opts: CompletionOpts, refusalFallbackOk: boolean): Promise<{ stream: AsyncIterable<InnerEvent>; degraded: boolean }> {
  // An unset fast tier quietly means "use the primary", so it is opt-in.
  const tierConfig = (opts.tier === 'fast' && pickConfig('fast')) || pickConfig('primary')!;
  const chosen = opts.effort ? { ...tierConfig, effort: opts.effort } : tierConfig;

  try {
    return { stream: await open(chosen, opts.system, opts.messages, refusalFallbackOk), degraded: false };
  } catch (err) {
    if (!shouldFallback(err as { status?: number })) throw err;

    const fallback = pickConfig('fallback');
    // Retrying the model that just failed is what the SDK's own retries already did.
    if (!fallback || (fallback.kind === chosen.kind && fallback.model === chosen.model)) throw err;

    return { stream: await open(fallback, opts.system, opts.messages, refusalFallbackOk), degraded: true };
  }
}

/**
 * For flows whose output is a document rather than a conversation. Nothing can be
 * shown until the JSON is complete and valid, so there is no reason to stream it.
 */
export async function completeText(opts: CompletionOpts): Promise<{ text: string; degraded: boolean }> {
  const { stream, degraded } = await openWithFallback(opts, true);
  let out = '';
  let reset = false;
  for await (const ev of stream) {
    if (ev.type === 'reset') {
      out = '';
      reset = true;
    } else if (ev.type === 'content') out += ev.text;
  }
  return { text: out, degraded: degraded || reset };
}

export async function streamCompletion(opts: CompletionOpts): Promise<{ stream: AsyncIterable<StreamEvent>; degraded: boolean }> {
  // No refusal fallback here, so a reset can't happen; the filter only satisfies the type.
  const { stream, degraded } = await openWithFallback(opts, false);
  async function* visible(): AsyncIterable<StreamEvent> {
    for await (const ev of stream) if (ev.type !== 'reset') yield ev;
  }
  return { stream: visible(), degraded };
}
