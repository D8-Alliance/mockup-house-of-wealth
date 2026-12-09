import { activeModelRequests, modelBusy, withModelSlot } from './model-gate';
import { chatHistoryMessages, shortenForHistory } from './ai.service';

describe('model gate', () => {
  afterEach(() => { delete process.env.AI_MODEL_MAX_CONCURRENT; });

  it('is busy while a model request runs, and free again after it ends or fails', async () => {
    let release!: () => void;
    const running = withModelSlot(() => new Promise<void>((resolve) => { release = resolve; }));
    expect(modelBusy()).toBe(true);
    release();
    await running;
    expect(modelBusy()).toBe(false);
    await expect(withModelSlot(() => Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
    expect(activeModelRequests()).toBe(0);
  });

  it('allows more requests at once when configured', async () => {
    process.env.AI_MODEL_MAX_CONCURRENT = '2';
    let release!: () => void;
    const running = withModelSlot(() => new Promise<void>((resolve) => { release = resolve; }));
    expect(modelBusy()).toBe(false);
    release();
    await running;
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
