/**
 * The AI servers an administrator can switch between, and which one is in use.
 *
 * Servers are listed in AI_SERVERS (JSON) so that addresses and keys stay in the server's .env: an
 * administrator can only choose one of them, never point the platform at another address. Example:
 *
 *   AI_SERVERS=[{"key":"mac-mini","label":"Mac mini pejabat","url":"http://100.80.155.3:11434/v1/chat/completions","model":"qwen3:14b","reasoningEffort":"none"},
 *               {"key":"droplet","label":"Droplet AI DigitalOcean","url":"http://10.104.0.3:11434/v1/chat/completions","model":"qwen2.5:7b"}]
 *
 * Without AI_SERVERS there is one server, built from OPENAI_API_URL, OPENAI_MODEL, OPENAI_API_KEY and
 * AI_REASONING_EFFORT, as before. The first server is in use until an administrator chooses another
 * (AiServerService keeps the choice in the database). Every server must have the same embedding model
 * (RAG_EMBEDDING_MODEL), because stored document vectors are compared with question vectors.
 */
export interface AiServer {
  key: string;
  label: string;
  /** OpenAI-compatible chat completions URL. */
  url: string;
  model: string;
  apiKey: string;
  reasoningEffort?: string;
}

const DEFAULT_URL = 'https://api.openai.com/v1/chat/completions';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Reads the server list from the environment. Throws on an AI_SERVERS value that cannot be used. */
export function readAiServers(env: NodeJS.ProcessEnv = process.env): AiServer[] {
  const fallbackKey = text(env.OPENAI_API_KEY);
  const raw = text(env.AI_SERVERS);
  if (!raw) {
    return [{
      key: 'default',
      label: 'Default',
      url: text(env.OPENAI_API_URL) || DEFAULT_URL,
      model: text(env.OPENAI_MODEL) || 'gpt-4o-mini',
      apiKey: fallbackKey,
      ...(text(env.AI_REASONING_EFFORT) ? { reasoningEffort: text(env.AI_REASONING_EFFORT) } : {}),
    }];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('AI_SERVERS is not valid JSON');
  }
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('AI_SERVERS must be a non-empty JSON array');
  const servers = parsed.map((entry, index): AiServer => {
    const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const key = text(item.key);
    const url = text(item.url);
    const model = text(item.model);
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(key)) throw new Error(`AI_SERVERS[${index}].key must be lowercase letters, digits or dashes`);
    if (!/^https?:\/\//.test(url)) throw new Error(`AI_SERVERS[${index}].url must start with http:// or https://`);
    if (!model) throw new Error(`AI_SERVERS[${index}].model is required`);
    const reasoningEffort = text(item.reasoningEffort);
    return {
      key,
      label: text(item.label) || key,
      url,
      model,
      // Ollama ignores the key, but the request must carry one.
      apiKey: text(item.apiKey) || fallbackKey || 'none',
      ...(reasoningEffort ? { reasoningEffort } : {}),
    };
  });
  const keys = new Set(servers.map((server) => server.key));
  if (keys.size !== servers.length) throw new Error('AI_SERVERS keys must be unique');
  return servers;
}

/** True when a real model is configured; otherwise the platform answers from the sandbox provider. */
export function aiModelConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(text(env.AI_SERVERS) || text(env.OPENAI_API_KEY));
}

let servers: AiServer[] | null = null;
let activeKey: string | null = null;

export function aiServers(): AiServer[] {
  if (!servers) servers = readAiServers();
  return servers;
}

/** The server in use: the administrator's choice when it is still listed, otherwise the first. */
export function activeAiServer(): AiServer {
  const list = aiServers();
  return list.find((server) => server.key === activeKey) ?? list[0];
}

/** Sets the server in use for this process. Returns false for a key that is not listed. */
export function useAiServer(key: string | null): boolean {
  if (key !== null && !aiServers().some((server) => server.key === key)) return false;
  activeKey = key;
  return true;
}

/** For tests: forget the cached list and choice, so a changed environment is read again. */
export function resetAiServersForTests(): void {
  servers = null;
  activeKey = null;
}

/** The embeddings URL of a server: its chat completions URL with /chat/completions replaced. */
export function embeddingsUrl(server: AiServer): string {
  return server.url.replace(/\/chat\/completions\/?$/, '/embeddings');
}

/** The models URL of a server, used to check it is reachable. */
export function modelsUrl(server: AiServer): string {
  return server.url.replace(/\/chat\/completions\/?$/, '/models');
}
