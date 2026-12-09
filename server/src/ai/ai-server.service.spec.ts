import { BadRequestException, Logger } from '@nestjs/common';
import { AiServerService, ACTIVE_AI_SERVER_SETTING } from './ai-server.service';
import { activeAiServer, resetAiServersForTests } from './ai-servers';

describe('AiServerService', () => {
  const env = { ...process.env };
  const realFetch = global.fetch;
  const actor = { userId: 'USR-1', email: 'a@example.com' } as never;
  let stored: string | null;
  let prisma: { platformSetting: { findUnique: jest.Mock; upsert: jest.Mock } };
  let audit: { recordActor: jest.Mock };

  beforeEach(() => {
    process.env.AI_SERVERS = JSON.stringify([
      { key: 'mac-mini', label: 'Mac mini', url: 'http://100.80.155.3:11434/v1/chat/completions', model: 'qwen3:14b' },
      { key: 'droplet', label: 'Droplet', url: 'http://10.104.0.3:11434/v1/chat/completions', model: 'qwen2.5:7b' },
    ]);
    resetAiServersForTests();
    stored = null;
    prisma = { platformSetting: {
      findUnique: jest.fn(async () => (stored ? { key: ACTIVE_AI_SERVER_SETTING, value: stored } : null)),
      upsert: jest.fn(async ({ create }: { create: { value: string } }) => { stored = create.value; }),
    } };
    audit = { recordActor: jest.fn(async () => undefined) };
    global.fetch = jest.fn(async (url: unknown) => {
      if (String(url).includes('10.104.0.3')) throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
      return { ok: true, json: async () => ({ data: [{ id: 'qwen3:14b' }, { id: 'nomic-embed-text:latest' }] }) };
    }) as unknown as typeof fetch;
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...env };
    global.fetch = realFetch;
    resetAiServersForTests();
    jest.restoreAllMocks();
  });

  const service = () => new AiServerService(prisma as never, audit as never);

  it('lists the servers with whether each answers and has its model, without addresses or keys', async () => {
    const result = await service().list();
    expect(result.activeKey).toBe('mac-mini');
    expect(result.servers.map((server) => [server.key, server.host, server.active, server.reachable, server.modelAvailable, server.error])).toEqual([
      ['mac-mini', '100.80.155.3:11434', true, true, true, null],
      ['droplet', '10.104.0.3:11434', false, false, false, 'No answer within 5 s'],
    ]);
    expect(JSON.stringify(result)).not.toContain('chat/completions');
  });

  it('switches the server in use, keeps the choice and records it in the audit log', async () => {
    const result = await service().setActive('droplet', actor);
    expect(activeAiServer().key).toBe('droplet');
    expect(result.activeKey).toBe('droplet');
    expect(stored).toBe('droplet');
    expect(audit.recordActor).toHaveBeenCalledWith(actor, expect.objectContaining({
      action: 'ai.server.switch',
      metadata: { from: 'mac-mini', fromModel: 'qwen3:14b', to: 'droplet', toModel: 'qwen2.5:7b' },
    }));
  });

  it('refuses a server that is not listed', async () => {
    await expect(service().setActive('elsewhere', actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.platformSetting.upsert).not.toHaveBeenCalled();
  });

  it('uses the stored choice after a restart, and the first server when the stored one is no longer listed', async () => {
    stored = 'droplet';
    await service().onModuleInit();
    expect(activeAiServer().key).toBe('droplet');
    resetAiServersForTests();
    stored = 'removed-server';
    await service().onModuleInit();
    expect(activeAiServer().key).toBe('mac-mini');
  });
});
