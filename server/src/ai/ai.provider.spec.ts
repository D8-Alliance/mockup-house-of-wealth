import { Logger } from '@nestjs/common';
import { OpenAiProvider, parseChatResponse, reasoningEffortField } from './ai.provider';
import { AiChatRequest } from './ai.types';
import { resetAiServersForTests, useAiServer } from './ai-servers';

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
    resetAiServersForTests();
    jest.restoreAllMocks();
  });

  it('sends reasoning_effort when AI_REASONING_EFFORT is set', async () => {
    delete process.env.AI_SERVERS;
    process.env.AI_REASONING_EFFORT = ' none ';
    resetAiServersForTests();
    expect(reasoningEffortField()).toEqual({ reasoning_effort: 'none' });
    await new OpenAiProvider().chat({ question: 'Apa itu musyarakah?', sources: [], history: [] } as unknown as AiChatRequest);
    expect(bodies[0].reasoning_effort).toBe('none');
  });

  it('leaves reasoning_effort out when AI_REASONING_EFFORT is empty', async () => {
    delete process.env.AI_SERVERS;
    delete process.env.AI_REASONING_EFFORT;
    resetAiServersForTests();
    expect(reasoningEffortField()).toEqual({});
    await new OpenAiProvider().chat({ question: 'Apa itu musyarakah?', sources: [], history: [] } as unknown as AiChatRequest);
    expect(bodies[0]).not.toHaveProperty('reasoning_effort');
  });

  it('logs how long each model call took, and failures with their time', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    resetAiServersForTests();
    const provider = new OpenAiProvider();
    await provider.chat({ question: 'Hai', sources: [], history: [] } as unknown as AiChatRequest);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^chat ${provider.modelName} @default \\d+\\.\\d s$`)));

    global.fetch = jest.fn(async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;
    await expect(provider.chat({ question: 'Hai', sources: [], history: [] } as unknown as AiChatRequest)).rejects.toThrow('503');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^chat .+ @default failed after \d+\.\d s: OpenAI request failed with status 503$/));
  });
});

describe('OpenAiProvider with AI_SERVERS', () => {
  const realFetch = global.fetch;
  const env = { ...process.env };
  let calls: { url: string; body: Record<string, unknown>; auth: string }[];

  beforeEach(() => {
    process.env.AI_SERVERS = JSON.stringify([
      { key: 'mac-mini', label: 'Mac mini', url: 'http://100.80.155.3:11434/v1/chat/completions', model: 'qwen3:14b', reasoningEffort: 'none' },
      { key: 'droplet', label: 'Droplet', url: 'http://10.104.0.3:11434/v1/chat/completions', model: 'qwen2.5:7b' },
    ]);
    delete process.env.OPENAI_API_KEY;
    resetAiServersForTests();
    calls = [];
    global.fetch = jest.fn(async (url: unknown, init?: { body?: string; headers?: Record<string, string> }) => {
      calls.push({ url: String(url), body: JSON.parse(init?.body ?? '{}'), auth: init?.headers?.Authorization ?? '' });
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"answer":"Ok.","citations":[],"confidence":{"level":"LOW","scorePercent":10},"limitations":[]}' } }] }) };
    }) as unknown as typeof fetch;
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = realFetch;
    process.env = { ...env };
    resetAiServersForTests();
    jest.restoreAllMocks();
  });

  it('sends each call to the server in use, with its model and reasoning effort', async () => {
    const provider = new OpenAiProvider();
    const request = { question: 'Hai', sources: [], history: [] } as unknown as AiChatRequest;
    expect(provider.modelName).toBe('qwen3:14b');
    await provider.chat(request);
    expect(useAiServer('droplet')).toBe(true);
    expect(provider.modelName).toBe('qwen2.5:7b');
    await provider.chat(request);
    expect(calls.map((call) => [call.url, call.body.model, call.body.reasoning_effort])).toEqual([
      ['http://100.80.155.3:11434/v1/chat/completions', 'qwen3:14b', 'none'],
      ['http://10.104.0.3:11434/v1/chat/completions', 'qwen2.5:7b', undefined],
    ]);
    expect(calls[0].auth).toBe('Bearer none');
  });
});

