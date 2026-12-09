import { activeAiServer, aiModelConfigured, embeddingsUrl, modelsUrl, readAiServers, resetAiServersForTests, useAiServer } from './ai-servers';

const SERVERS = JSON.stringify([
  { key: 'mac-mini', label: 'Mac mini pejabat', url: 'http://100.80.155.3:11434/v1/chat/completions', model: 'qwen3:14b', reasoningEffort: 'none' },
  { key: 'droplet', url: 'http://10.104.0.3:11434/v1/chat/completions', model: 'qwen2.5:7b', apiKey: 'k2' },
]);

describe('AI servers', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    resetAiServersForTests();
  });

  it('builds one server from the OPENAI_* settings when AI_SERVERS is not set', () => {
    expect(readAiServers({ OPENAI_API_URL: 'http://x:11434/v1/chat/completions', OPENAI_MODEL: 'm', OPENAI_API_KEY: 'k', AI_REASONING_EFFORT: 'none' })).toEqual([
      { key: 'default', label: 'Default', url: 'http://x:11434/v1/chat/completions', model: 'm', apiKey: 'k', reasoningEffort: 'none' },
    ]);
    expect(aiModelConfigured({})).toBe(false);
    expect(aiModelConfigured({ OPENAI_API_KEY: 'k' })).toBe(true);
  });

  it('reads AI_SERVERS, with labels, keys and reasoning effort', () => {
    const servers = readAiServers({ AI_SERVERS: SERVERS, OPENAI_API_KEY: 'k1' });
    expect(servers.map((server) => [server.key, server.label, server.model, server.apiKey, server.reasoningEffort])).toEqual([
      ['mac-mini', 'Mac mini pejabat', 'qwen3:14b', 'k1', 'none'],
      ['droplet', 'droplet', 'qwen2.5:7b', 'k2', undefined],
    ]);
    expect(aiModelConfigured({ AI_SERVERS: SERVERS })).toBe(true);
    expect(readAiServers({ AI_SERVERS: SERVERS })[0].apiKey).toBe('none');
  });

  it('rejects an AI_SERVERS value that cannot be used', () => {
    expect(() => readAiServers({ AI_SERVERS: 'not json' })).toThrow('not valid JSON');
    expect(() => readAiServers({ AI_SERVERS: '[]' })).toThrow('non-empty');
    expect(() => readAiServers({ AI_SERVERS: '[{"key":"Bad Key","url":"http://x","model":"m"}]' })).toThrow('key');
    expect(() => readAiServers({ AI_SERVERS: '[{"key":"a","url":"ftp://x","model":"m"}]' })).toThrow('url');
    expect(() => readAiServers({ AI_SERVERS: '[{"key":"a","url":"http://x"}]' })).toThrow('model');
    expect(() => readAiServers({ AI_SERVERS: '[{"key":"a","url":"http://x","model":"m"},{"key":"a","url":"http://y","model":"m"}]' })).toThrow('unique');
  });

  it('uses the first server until another listed one is chosen, and refuses unknown keys', () => {
    process.env.AI_SERVERS = SERVERS;
    resetAiServersForTests();
    expect(activeAiServer().key).toBe('mac-mini');
    expect(useAiServer('droplet')).toBe(true);
    expect(activeAiServer().key).toBe('droplet');
    expect(useAiServer('elsewhere')).toBe(false);
    expect(activeAiServer().key).toBe('droplet');
    expect(useAiServer(null)).toBe(true);
    expect(activeAiServer().key).toBe('mac-mini');
  });

  it('derives the embeddings and models URLs from the chat completions URL', () => {
    const [server] = readAiServers({ AI_SERVERS: SERVERS });
    expect(embeddingsUrl(server)).toBe('http://100.80.155.3:11434/v1/embeddings');
    expect(modelsUrl(server)).toBe('http://100.80.155.3:11434/v1/models');
  });
});
