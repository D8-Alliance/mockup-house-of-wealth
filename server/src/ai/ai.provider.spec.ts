import { Logger } from '@nestjs/common';
import { OpenAiProvider, parseChatResponse, reasoningEffortField } from './ai.provider';
import { AiChatRequest } from './ai.types';

describe('parseChatResponse', () => {
  it('parses a complete JSON answer, including fenced output', () => {
    const result = parseChatResponse('```json\n{"answer":"Zakah base is disclosed [S1].","citations":[{"source":"S1","quote":"The Zakah base should be disclosed"}],"confidence":{"level":"MEDIUM","scorePercent":60},"limitations":[]}\n```');
    expect(result.answer).toBe('Zakah base is disclosed [S1].');
    expect(result.citations).toEqual([{ source: 'S1', quote: 'The Zakah base should be disclosed' }]);
    expect(result.confidence).toEqual({ level: 'MEDIUM', scorePercent: 60 });
  });

  it('salvages the answer and complete citations from JSON cut off at the token limit', () => {
    const truncated = '{"answer":"Losses follow capital [S1]. Zakah base is disclosed [S2].","citations":[{"source":"S1","quote":"Losses are shared in proportion"},{"source":"S2","quote":"The Zakah base sho';
    const result = parseChatResponse(truncated);
    expect(result.answer).toBe('Losses follow capital [S1]. Zakah base is disclosed [S2].');
    expect(result.citations).toEqual([{ source: 'S1', quote: 'Losses are shared in proportion' }]);
    expect(result.limitations?.[0]).toMatch(/cut off/);
  });

  it('salvages an answer that is itself unterminated', () => {
    expect(parseChatResponse('{"answer":"Partial answer about Musharaka [S1] and').answer).toBe('Partial answer about Musharaka [S1] and');
  });

  it('rethrows when nothing can be recovered', () => {
    expect(() => parseChatResponse('not json at all')).toThrow();
  });
});

describe('OpenAiProvider request options', () => {
  const realFetch = global.fetch;
  const env = { ...process.env };
  let bodies: Record<string, unknown>[];

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'test-key';
    bodies = [];
    global.fetch = jest.fn(async (_url: unknown, init?: { body?: string }) => {
      bodies.push(JSON.parse(init?.body ?? '{}'));
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"answer":"Ok.","citations":[],"confidence":{"level":"LOW","scorePercent":10},"limitations":[]}' } }] }) };
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it('sends reasoning_effort when AI_REASONING_EFFORT is set', async () => {
    process.env.AI_REASONING_EFFORT = ' none ';
    expect(reasoningEffortField()).toEqual({ reasoning_effort: 'none' });
    await new OpenAiProvider().chat({ question: 'Apa itu musyarakah?', sources: [], history: [] } as unknown as AiChatRequest);
    expect(bodies[0].reasoning_effort).toBe('none');
  });

  it('leaves reasoning_effort out when AI_REASONING_EFFORT is empty', async () => {
    delete process.env.AI_REASONING_EFFORT;
    expect(reasoningEffortField()).toEqual({});
    await new OpenAiProvider().chat({ question: 'Apa itu musyarakah?', sources: [], history: [] } as unknown as AiChatRequest);
    expect(bodies[0]).not.toHaveProperty('reasoning_effort');
  });

  it('logs how long each model call took, and failures with their time', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const provider = new OpenAiProvider();
    await provider.chat({ question: 'Hai', sources: [], history: [] } as unknown as AiChatRequest);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^chat ${provider.modelName} \\d+\\.\\d s$`)));

    global.fetch = jest.fn(async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(provider.chat({ question: 'Hai', sources: [], history: [] } as unknown as AiChatRequest)).rejects.toThrow('503');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^chat .+ failed after \d+\.\d s: OpenAI request failed with status 503$/));
  });
});
