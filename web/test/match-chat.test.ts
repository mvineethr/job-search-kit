import { describe, it, expect } from 'vitest';
import { viewMatch, type Requirement } from '@/lib/match';
import { openForChat, chatMessage, keepChatAnswers } from '@/lib/match-chat';
import { loadPrompt } from '@/lib/prompts';

function req(over: Partial<Requirement>): Requirement {
  return {
    id: 'x', skill: 'X', text: 'X', kind: 'must', category: 'skill', status: 'missing',
    evidence: '', question: '', why: '', ...over,
  };
}

const match = {
  unverified: 0,
  created_at: '',
  requirements: [
    req({ id: 'nice', skill: 'Go', kind: 'nice' }),
    req({ id: 'net', skill: '.NET / C#', status: 'partial', evidence: 'x', question: 'Where have you used .NET or C#?' }),
    req({ id: 'k8s', skill: 'Kubernetes', status: 'met', evidence: 'x' }),
    req({ id: 'deg', skill: 'BS degree', category: 'education' }),
    req({ id: 'helm', skill: 'Helm' }),
  ],
};

describe('openForChat', () => {
  it('lists unmet skills and experience only, must-haves first, never degrees', () => {
    const open = openForChat(viewMatch(match, []));
    expect(open.map((r) => r.id)).toEqual(['net', 'helm', 'nice']);
    expect(open[0].question).toBe('Where have you used .NET or C#?');
    expect(open[1].question).toContain('Helm');
  });

  it('drops a requirement once an answer shows it', () => {
    const open = openForChat(viewMatch(match, [{ skill: 'Helm', level: 'solid', detail: '' }]));
    expect(open.map((r) => r.id)).not.toContain('helm');
  });

  it('keeps one answered "tried it", so the person can say more', () => {
    const open = openForChat(viewMatch(match, [{ skill: 'Helm', level: 'some', detail: '' }]));
    expect(open.map((r) => r.id)).toContain('helm');
  });
});

describe('chatMessage', () => {
  it('sends only the open requirements and the words, with the asked one named', () => {
    const open = openForChat(viewMatch(match, []));
    const m = chatMessage(open, 'yes, two years at Acme', 'net');
    expect(m).toContain('net | .NET / C# |');
    expect(m).toContain('ASKED ABOUT: net');
    expect(m).toContain('two years at Acme');
    expect(chatMessage(open, 'hi', 'not-open')).not.toContain('ASKED ABOUT');
  });
});

describe('keepChatAnswers', () => {
  const open = openForChat(viewMatch(match, []));
  const words = 'I built two internal tools in C# at Acme.';

  it('keeps answers for open ids and drops the rest', () => {
    const out = keepChatAnswers(open, words, {
      answers: [
        { id: 'net', level: 'solid', detail: 'Built two internal tools in C# at Acme' },
        { id: 'k8s', level: 'solid', detail: '' },
        { id: 'made-up', level: 'solid', detail: '' },
      ],
    });
    expect(out).toEqual([
      { id: 'net', skill: '.NET / C#', text: 'X', level: 'solid', detail: 'Built two internal tools in C# at Acme' },
    ]);
  });

  it('never lets the model call something a strength', () => {
    const out = keepChatAnswers(open, words, { answers: [{ id: 'net', level: 'deep', detail: '' }] });
    expect(out[0].level).toBe('solid');
  });

  it('replaces a detail that adds a number or name with the person\'s own words', () => {
    const out = keepChatAnswers(open, words, {
      answers: [{ id: 'net', level: 'solid', detail: 'Built 5 C# tools at Microsoft' }],
    });
    expect(out[0].detail).toBe(words);
  });

  it('keeps no detail for "never used it"', () => {
    const out = keepChatAnswers(open, 'never touched Helm', { answers: [{ id: 'helm', level: 'none', detail: 'never touched Helm' }] });
    expect(out[0]).toMatchObject({ level: 'none', detail: '' });
  });

  it('returns nothing for output it cannot read', () => {
    expect(keepChatAnswers(open, words, null)).toEqual([]);
    expect(keepChatAnswers(open, words, [{ id: 'net' }])).toEqual([]);
  });

  it('has a prompt to run', () => {
    expect(loadPrompt('match-chat')).toContain('Match Chat');
  });
});
