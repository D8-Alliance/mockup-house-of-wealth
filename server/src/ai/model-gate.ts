/**
 * Counts requests in progress to the language model in this API process. A CPU model (Ollama) answers one request
 * at a time; others wait in its queue, and that wait counts against the request timeout. A chat question sent while
 * the model is busy would wait minutes and then fail, so the chat refuses it at once instead (see AiService.chat).
 * Other AI features still queue as before.
 */
let active = 0;

export const MODEL_BUSY_MESSAGE = 'The AI is answering another question. Please try again in a minute.';

/** How many model requests may run at once before the chat refuses new questions; AI_MODEL_MAX_CONCURRENT overrides it. */
export function modelConcurrencyLimit(): number {
  const value = Number(process.env.AI_MODEL_MAX_CONCURRENT);
  return Number.isInteger(value) && value > 0 ? value : 1;
}

export function modelBusy(): boolean {
  return active >= modelConcurrencyLimit();
}

export async function withModelSlot<T>(call: () => Promise<T>): Promise<T> {
  active += 1;
  try {
    return await call();
  } finally {
    active -= 1;
  }
}

/** For tests. */
export function activeModelRequests(): number {
  return active;
}
