import pLimit from "p-limit";

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function isNonRetryableAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status =
    (err as { status?: number }).status ??
    (err as { statusCode?: number }).statusCode;
  if (status === 401 || status === 403 || status === 404) {
    return true;
  }
  if (status === 400) {
    const msg = String((err as { message?: string }).message ?? "").toLowerCase();
    // Only avoid retrying hard schema/request rejections unless it's response_format handled upstream
    if (msg.includes("api key") || msg.includes("invalid argument")) {
      return true;
    }
  }
  return false;
}

export function isRetryableError(err: unknown): boolean {
  if (isNonRetryableAuthError(err)) return false;
  if (!err || typeof err !== "object") return true;
  const status =
    (err as { status?: number }).status ??
    (err as { statusCode?: number }).statusCode;
  if (status === 429 || (status !== undefined && status >= 500)) {
    return true;
  }
  // Retry transient network or JSON parse errors
  return true;
}

export async function withRetries<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 600;
  const maxDelayMs = options.maxDelayMs ?? 12000;
  const sleep = options.sleepFn ?? defaultSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isRetryableError(err)) {
        throw err;
      }
      const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = 0.5 + Math.random() * 0.5;
      await sleep(Math.round(expDelay * jitter));
    }
  }

  throw lastError;
}

export class RpmLimiter {
  private readonly rpm: number;
  private readonly timestamps: number[] = [];
  private queue: Promise<void> = Promise.resolve();

  constructor(rpm: number) {
    this.rpm = rpm;
  }

  async acquire(): Promise<void> {
    if (this.rpm <= 0) return;

    let release!: () => void;
    const prev = this.queue;
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    try {
      while (true) {
        const now = Date.now();
        const cutoff = now - 60_000;
        while (this.timestamps.length > 0 && (this.timestamps[0] ?? 0) <= cutoff) {
          this.timestamps.shift();
        }
        if (this.timestamps.length < this.rpm) {
          this.timestamps.push(now);
          return;
        }
        const oldest = this.timestamps[0] ?? now;
        const waitMs = Math.max(50, oldest + 60_000 - now + 25);
        await defaultSleep(waitMs);
      }
    } finally {
      release();
    }
  }
}

interface LimiterState {
  key: string;
  concurrency: ReturnType<typeof pLimit>;
  rpmLimiter: RpmLimiter;
}

let cachedLimiter: LimiterState | null = null;

export function getGlobalLlmLimiter(concurrency: number, rpm: number): {
  run: <T>(task: () => Promise<T>) => Promise<T>;
} {
  const key = `${concurrency}:${rpm}`;
  if (!cachedLimiter || cachedLimiter.key !== key) {
    cachedLimiter = {
      key,
      concurrency: pLimit(Math.max(1, concurrency)),
      rpmLimiter: new RpmLimiter(Math.max(0, rpm)),
    };
  }

  const state = cachedLimiter;
  return {
    run: <T>(task: () => Promise<T>) =>
      state.concurrency(async () => {
        await state.rpmLimiter.acquire();
        return task();
      }),
  };
}
