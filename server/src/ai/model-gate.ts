/**
 * Lets requests to the language model take turns in this API process. A CPU model (Ollama) answers one request at
 * a time (AI_MODEL_MAX_CONCURRENT, default 1); the others wait here in order of arrival, so the model's own timeout
 * counts only the answer and not the wait.
 *
 * A chat question waits only while it can still be answered in time: it has a deadline (AiChatRequest.deadline),
 * and only a few chat questions may wait at once (AI_CHAT_QUEUE_MAX, default 3). Past that, the chat says the AI
 * is busy (see AiService.chat) instead of letting the browser wait minutes for a timeout.
 */
let active = 0;
const waiting: Array<{ grant: () => void; chat: boolean }> = [];

export const MODEL_BUSY_MESSAGE = 'Many people are asking the AI right now. Please try again in a minute.';

/** Thrown when a request gives up waiting for the model. */
export class ModelBusyError extends Error {
  constructor() {
    super(MODEL_BUSY_MESSAGE);
    this.name = 'ModelBusyError';
  }
}

/** How many model requests may run at once; AI_MODEL_MAX_CONCURRENT overrides it. */
export function modelConcurrencyLimit(): number {
  const value = Number(process.env.AI_MODEL_MAX_CONCURRENT);
  return Number.isInteger(value) && value > 0 ? value : 1;
}

/** How many chat questions may wait for the model at once; AI_CHAT_QUEUE_MAX overrides it (0 refuses at once when busy). */
export function chatQueueLimit(): number {
  const value = Number(process.env.AI_CHAT_QUEUE_MAX);
  return Number.isInteger(value) && value >= 0 ? value : 3;
}

function chatsWaiting(): number {
  return waiting.filter((entry) => entry.chat).length;
}

/** True when a new chat question could neither start now nor join the line. */
export function chatQueueFull(): boolean {
  if (active < modelConcurrencyLimit() && !waiting.length) return false;
  return chatsWaiting() >= chatQueueLimit();
}

export interface ModelSlotOptions {
  /** Give up (ModelBusyError) if the model is not free by this time (ms since epoch). */
  waitUntil?: number;
  /** A chat question: counts against AI_CHAT_QUEUE_MAX while it waits. */
  chat?: boolean;
}

function acquire(options: ModelSlotOptions): Promise<void> {
  if (active < modelConcurrencyLimit() && !waiting.length) {
    active += 1;
    return Promise.resolve();
  }
  if (options.chat && chatsWaiting() >= chatQueueLimit()) return Promise.reject(new ModelBusyError());
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const entry = { chat: !!options.chat, grant: () => { if (timer) clearTimeout(timer); active += 1; resolve(); } };
    if (options.waitUntil !== undefined) {
      timer = setTimeout(() => {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
        reject(new ModelBusyError());
      }, Math.max(0, options.waitUntil - Date.now()));
    }
    waiting.push(entry);
  });
}

function release() {
  active -= 1;
  while (active < modelConcurrencyLimit() && waiting.length) waiting.shift()!.grant();
}

export async function withModelSlot<T>(call: () => Promise<T>, options: ModelSlotOptions = {}): Promise<T> {
  await acquire(options);
  try {
    return await call();
  } finally {
    release();
  }
}

/** For tests. */
export function activeModelRequests(): number {
  return active;
}

/** For tests. */
export function waitingModelRequests(): number {
  return waiting.length;
}
