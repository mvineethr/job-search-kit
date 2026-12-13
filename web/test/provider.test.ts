import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { shouldFallback, pickConfig, isOutOfCredit } from '@/lib/provider';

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
