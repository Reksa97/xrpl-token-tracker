const DEFAULT_DELAYS_MS = [200, 500, 1000];

export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options?: {
    attempts?: number;
    delaysMs?: number[];
    sleep?: (ms: number) => Promise<void>;
    isRetryable?: (error: unknown) => boolean;
  },
): Promise<T> {
  const attempts = options?.attempts ?? 4;
  const delays = options?.delaysMs ?? DEFAULT_DELAYS_MS;
  const sleep = options?.sleep ?? defaultSleep;
  const retryable = options?.isRetryable ?? ((error: unknown) => error instanceof RetryableError);

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !retryable(error)) throw error;
      const delay = delays[Math.min(attempt - 1, delays.length - 1)] ?? 0;
      await sleep(delay);
    }
  }
  throw lastError;
}
