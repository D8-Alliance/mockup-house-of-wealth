import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { activeAiServer, AiServer, aiModelConfigured, aiServers, modelsUrl, useAiServer } from './ai-servers';

export const ACTIVE_AI_SERVER_SETTING = 'ai.activeServer';

export interface AiServerStatus {
  key: string;
  label: string;
  /** Host and port only: the full address and key stay in the server's .env. */
  host: string;
  model: string;
  reasoningEffort: string | null;
  active: boolean;
  reachable: boolean;
  /** Whether the server lists the configured model. */
  modelAvailable: boolean;
  responseMs: number | null;
  error: string | null;
}

export interface AiServerList {
  configured: boolean;
  activeKey: string;
  servers: AiServerStatus[];
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Keeps the administrator's choice of AI server (ai-servers.ts) in the database and checks each server. */
@Injectable()
export class AiServerService implements OnModuleInit {
  private readonly logger = new Logger('AiServer');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.loadChoice().catch((error: unknown) => {
      this.logger.warn(`Could not read the chosen AI server, using ${activeAiServer().key}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private async loadChoice(): Promise<void> {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: ACTIVE_AI_SERVER_SETTING } });
    if (setting && !useAiServer(setting.value)) {
      this.logger.warn(`Chosen AI server "${setting.value}" is no longer in AI_SERVERS; using ${activeAiServer().key}`);
    }
    this.logger.log(`AI server in use: ${activeAiServer().key} (${activeAiServer().model})`);
  }

  async list(): Promise<AiServerList> {
    await this.loadChoice();
    const activeKey = activeAiServer().key;
    const servers = await Promise.all(aiServers().map((server) => this.check(server, activeKey)));
    return { configured: aiModelConfigured(), activeKey, servers };
  }

  async setActive(key: string, actor: AuthenticatedUser): Promise<AiServerList> {
    const server = aiServers().find((item) => item.key === key);
    if (!server) throw new BadRequestException(`Unknown AI server: ${key}`);
    const previous = activeAiServer();
    await this.prisma.platformSetting.upsert({
      where: { key: ACTIVE_AI_SERVER_SETTING },
      create: { key: ACTIVE_AI_SERVER_SETTING, value: key, updatedBy: actor.userId },
      update: { value: key, updatedBy: actor.userId },
    });
    useAiServer(key);
    await this.audit.recordActor(actor, {
      action: 'ai.server.switch',
      resourceType: 'PlatformSetting',
      resourceId: ACTIVE_AI_SERVER_SETTING,
      metadata: { from: previous.key, fromModel: previous.model, to: server.key, toModel: server.model },
    });
    this.logger.log(`AI server switched from ${previous.key} to ${server.key} (${server.model}) by ${actor.userId}`);
    return this.list();
  }

  private async check(server: AiServer, activeKey: string): Promise<AiServerStatus> {
    const base = {
      key: server.key,
      label: server.label,
      host: hostOf(server.url),
      model: server.model,
      reasoningEffort: server.reasoningEffort ?? null,
      active: server.key === activeKey,
    };
    const started = Date.now();
    try {
      const response = await fetch(modelsUrl(server), {
        headers: server.apiKey ? { Authorization: `Bearer ${server.apiKey}` } : {},
        signal: AbortSignal.timeout(5_000),
      });
      const responseMs = Date.now() - started;
      if (!response.ok) return { ...base, reachable: false, modelAvailable: false, responseMs, error: `HTTP ${response.status}` };
      const payload = await response.json().catch(() => ({})) as { data?: Array<{ id?: string }> };
      const ids = (payload.data ?? []).map((item) => item.id ?? '');
      const modelAvailable = ids.some((id) => id === server.model || id === `${server.model}:latest`);
      return { ...base, reachable: true, modelAvailable, responseMs, error: modelAvailable ? null : `Model ${server.model} is not on this server` };
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return { ...base, reachable: false, modelAvailable: false, responseMs: null, error: timedOut ? 'No answer within 5 s' : error instanceof Error ? error.message : String(error) };
    }
  }
}
