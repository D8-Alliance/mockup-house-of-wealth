import { ModelBusyError, activeModelRequests, chatQueueFull, waitingModelRequests, withModelSlot } from './model-gate';
import { chatDeadline, chatMinAnswerMs } from './ai.provider';
import { chatHistoryMessages, shortenForHistory } from './ai.service';

const tick = () => new Promise((resolve) => setImmediate(resolve));

// Holds the model until released; resolves once the request is running (or waiting, when the model is taken).
async function held() {
  let release: () => void = () => undefined;
  const running = withModelSlot(() => new Promise<void>((resolve) => { release = resolve; }));
  await tick();
  return { running, release: () => release() };
}

describe('model gate', () => {
  afterEach(() => {
    delete process.env.AI_MODEL_MAX_CONCURRENT;
    delete process.env.AI_CHAT_QUEUE_MAX;
    jest.useRealTimers();
  });

  it('frees the slot after a request ends or fails', async () => {
    const first = await held();
    expect(activeModelRequests()).toBe(1);
    first.release();
    await first.running;
    expect(activeModelRequests()).toBe(0);
    await expect(withModelSlot(() => Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
    expect(activeModelRequests()).toBe(0);
  });

  it('lets a second question wait its turn and answers it after the first', async () => {
    const order: string[] = [];
    const first = await held();
    const second = withModelSlot(async () => { order.push('second'); }, { chat: true, waitUntil: Date.now() + 10_000 });
    await tick();
    expect(order).toEqual([]);
    expect(waitingModelRequests()).toBe(1);
    first.release();
    await first.running;
    await second;
    expect(order).toEqual(['second']);
    expect(activeModelRequests()).toBe(0);
    expect(waitingModelRequests()).toBe(0);
  });

  it('gives up waiting at the deadline and leaves the line', async () => {
    const first = await held();
    const second = withModelSlot(async () => 'late', { chat: true, waitUntil: Date.now() + 20 });
    await expect(second).rejects.toBeInstanceOf(ModelBusyError);
    expect(waitingModelRequests()).toBe(0);
    first.release();
    await first.running;
    expect(activeModelRequests()).toBe(0);
  });

  it('refuses a chat question at once when the line is full', async () => {
    process.env.AI_CHAT_QUEUE_MAX = '1';
    const first = await held();
    expect(chatQueueFull()).toBe(false);
    const second = withModelSlot(async () => 'ok', { chat: true });
    expect(chatQueueFull()).toBe(true);
    await expect(withModelSlot(async () => 'no', { chat: true })).rejects.toBeInstanceOf(ModelBusyError);
    first.release();
    await first.running;
    await expect(second).resolves.toBe('ok');
    expect(chatQueueFull()).toBe(false);
  });

  it('allows more requests at once when configured', async () => {
    process.env.AI_MODEL_MAX_CONCURRENT = '2';
    const first = await held();
    const second = await held();
    expect(activeModelRequests()).toBe(2);
    expect(waitingModelRequests()).toBe(0);
    first.release();
    second.release();
    await Promise.all([first.running, second.running]);
  });

  it('leaves the model at least two minutes of the four-minute chat budget', () => {
    expect(chatDeadline(1_000)).toBe(241_000);
    expect(chatMinAnswerMs()).toBe(120_000);
  });
});

describe('chat history for the model', () => {
  afterEach(() => { delete process.env.AI_CHAT_HISTORY_MESSAGES; });

  it('sends the last four messages unless configured', () => {
    expect(chatHistoryMessages()).toBe(4);
    process.env.AI_CHAT_HISTORY_MESSAGES = '0';
    expect(chatHistoryMessages()).toBe(0);
  });

  it('shortens long messages at a word boundary', () => {
    expect(shortenForHistory('short answer', 600)).toBe('short answer');
    const long = 'word '.repeat(200);
    const shortened = shortenForHistory(long, 100);
    expect(shortened.length).toBeLessThanOrEqual(101);
    expect(shortened.endsWith('word…')).toBe(true);
  });
});
