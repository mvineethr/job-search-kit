import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { shouldFallback, pickConfig, isOutOfCredit, usingClaude, completeText, streamCompletion, CLAUDE_MODELS, newestOf } from '@/lib/provider';

let listed: unknown[] = [];

const claudeCalls: Array<Record<string, unknown>> = [];
let claudeEvents: unknown[] = [];
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    models = {
      list: () =>
        (async function* () {
          yield* listed;
        })(),
    };
    beta = {
      messages: {
        create: async (params: Record<string, unknown>) => {
          claudeCalls.push(params);
          return (async function* () {
            yield* claudeEvents;
          })();
        },
      },
    };
  },
}));

describe('shouldFallback', () => {
  it('falls back on rate limiting', () => {
    expect(shouldFallback({ status: 429 })).toBe(true);
  });

  it('falls back on server errors', () => {
    expect(shouldFallback({ status: 503 })).toBe(true);
  });

  it('does NOT fall back on a bad request — that is our bug, not theirs', () => {
    expect(shouldFallback({ status: 400 })).toBe(false);
  });

  it('does NOT fall back on a bad key', () => {
    expect(shouldFallback({ status: 401 })).toBe(false);
  });

  it('falls back on a network error with no status', () => {
    expect(shouldFallback({})).toBe(true);
  });

  it('does NOT fall back when the account is out of credit: the fallback bills the same account', () => {
    expect(shouldFallback({ status: 429, type: 'exceeded_current_quota_error' })).toBe(false);
  });
});

describe('isOutOfCredit', () => {
  it('reads Moonshot\'s quota type', () => {
    expect(isOutOfCredit({ status: 429, type: 'exceeded_current_quota_error', message: '429 You exceeded your current quota' })).toBe(true);
    expect(isOutOfCredit({ status: 429, error: { type: 'exceeded_current_quota_error' } })).toBe(true);
  });

  it("reads Anthropic's empty-balance 400", () => {
    expect(isOutOfCredit({ status: 400, message: '400 Your credit balance is too low to access the Anthropic API.' })).toBe(true);
    expect(isOutOfCredit({ status: 400, message: 'messages: field required' })).toBe(false);
  });

  it('reads the message when a gateway drops the type', () => {
    expect(isOutOfCredit({ status: 429, message: '429 Your account is suspended due to insufficient balance' })).toBe(true);
  });

  it('is not fooled by a plain rate limit or other errors', () => {
    expect(isOutOfCredit({ status: 429, type: 'rate_limit_reached_error', message: 'Organization-level RPM limit reached' })).toBe(false);
    expect(isOutOfCredit({ status: 500, message: 'insufficient balance' })).toBe(false);
    expect(isOutOfCredit(null)).toBe(false);
  });
});

describe('pickConfig', () => {
  beforeEach(() => {
    vi.stubEnv('MODEL_PRIMARY_BASE_URL', 'https://primary.example/v1');
    vi.stubEnv('MODEL_PRIMARY_KEY', 'k1');
    vi.stubEnv('MODEL_PRIMARY_NAME', 'model-one');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads the primary from the environment', () => {
    const c = pickConfig('primary');
    expect(c?.model).toBe('model-one');
    expect(c?.baseURL).toBe('https://primary.example/v1');
  });

  it('returns null when no fallback is configured, rather than guessing one', () => {
    vi.stubEnv('MODEL_FALLBACK_BASE_URL', '');
    vi.stubEnv('MODEL_FALLBACK_KEY', '');
    vi.stubEnv('MODEL_FALLBACK_NAME', '');
    expect(pickConfig('fallback')).toBeNull();
  });

  it('throws when the primary is unconfigured rather than failing silently at request time', () => {
    vi.stubEnv('MODEL_PRIMARY_KEY', '');
    expect(() => pickConfig('primary')).toThrow();
  });
});

describe('Claude', () => {
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('AI_PROVIDER', '');
    vi.stubEnv('CLAUDE_PRIMARY_NAME', '');
    vi.stubEnv('CLAUDE_FAST_NAME', '');
    vi.stubEnv('CLAUDE_EFFORT', '');
    claudeCalls.length = 0;
    claudeEvents = [];
    listed = [
      { id: 'claude-sonnet-5-6', created_at: '2026-11-01T00:00:00Z' },
      { id: 'claude-haiku-5-5', created_at: '2026-10-01T00:00:00Z' },
    ];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is used once the key is set, and AI_PROVIDER=moonshot switches back', () => {
    expect(usingClaude()).toBe(true);
    vi.stubEnv('AI_PROVIDER', 'moonshot');
    expect(usingClaude()).toBe(false);
    vi.stubEnv('AI_PROVIDER', '');
    vi.stubEnv('ANTHROPIC_API_KEY', '  ');
    expect(usingClaude()).toBe(false);
  });

  it('gives Sonnet the writing, Haiku the quick jobs, and keeps the fallback with Anthropic', () => {
    expect(pickConfig('primary')?.model).toBe(CLAUDE_MODELS.primary);
    expect(pickConfig('fast')?.model).toBe(CLAUDE_MODELS.fast);
    expect(pickConfig('fallback')?.kind).toBe('claude');
    expect(pickConfig('primary')?.effort).toBe('low');
  });

  it('sends the prompt as a cached system block with the effort asked for', async () => {
    claudeEvents = [{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"ok":true}' } }];
    const { text } = await completeText({ system: 'SYS', messages: [{ role: 'user', content: 'hi' }], effort: 'medium' });
    expect(text).toBe('{"ok":true}');
    const call = claudeCalls[0];
    expect(call.model).toBe('claude-sonnet-5-6');
    expect(call.system).toEqual([{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }]);
    expect(call.output_config).toEqual({ effort: 'medium' });
    expect(call.fallbacks).toBe('default');
  });

  it('uses Haiku for the fast tier, without the Sonnet-only refusal fallback', async () => {
    await completeText({ system: 'S', messages: [{ role: 'user', content: 'x' }], tier: 'fast' });
    expect(claudeCalls[0].model).toBe('claude-haiku-5-5');
    expect(claudeCalls[0].fallbacks).toBeUndefined();
  });

  it('sends no refusal fallback on a live stream, which cannot take back text it showed', async () => {
    await streamCompletion({ system: 'S', messages: [{ role: 'user', content: 'x' }] });
    expect(claudeCalls[0].fallbacks).toBeUndefined();
  });

  it('drops a declined answer when another model takes over mid-stream', async () => {
    claudeEvents = [
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'fallback' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'whole answer' } },
    ];
    const out = await completeText({ system: 'S', messages: [{ role: 'user', content: 'x' }] });
    expect(out).toEqual({ text: 'whole answer', degraded: true });
  });
});

describe('newestOf', () => {
  const caps = { thinking: { types: { adaptive: { supported: true } } }, effort: { supported: true } };
  const models = [
    { id: 'claude-sonnet-5-5', created_at: '2026-08-01T00:00:00Z', capabilities: caps },
    { id: 'claude-sonnet-5-6', created_at: '2026-11-01T00:00:00Z', capabilities: caps },
    { id: 'claude-haiku-5-5', created_at: '2026-10-01T00:00:00Z', capabilities: caps },
  ];

  it('keeps the known-good model when nothing newer exists', () => {
    expect(newestOf('sonnet', models)).toBe('claude-sonnet-5-6');
  });

  it('moves to a newer model of the same family by itself', () => {
    const next = [...models, { id: 'claude-sonnet-6', created_at: '2027-02-01T00:00:00Z', capabilities: caps }];
    expect(newestOf('sonnet', next)).toBe('claude-sonnet-6');
    expect(newestOf('haiku', next)).toBe('claude-haiku-5-5');
  });

  it('skips a newer model that would reject the request this app sends, and odd variants', () => {
    const next = [
      ...models,
      { id: 'claude-sonnet-6', created_at: '2027-02-01T00:00:00Z', capabilities: { ...caps, effort: { supported: false } } },
      { id: 'claude-sonnet-6-fast', created_at: '2027-03-01T00:00:00Z', capabilities: caps },
    ];
    expect(newestOf('sonnet', next)).toBe('claude-sonnet-5-6');
  });

  it('skips a newer model whose capabilities are not listed', () => {
    const next = [...models, { id: 'claude-sonnet-6', created_at: '2027-02-01T00:00:00Z', capabilities: null }];
    expect(newestOf('sonnet', next)).toBe('claude-sonnet-5-6');
  });

  it('never goes back to an older model, and falls back when the list is empty', () => {
    expect(newestOf('haiku', [])).toBe('claude-haiku-5-5');
  });
});
