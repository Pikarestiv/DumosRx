import type { PullResponse } from "./types";

const REDUCED_PULL_PAGE_LIMIT = 100;

const ATTEMPTS: ReadonlyArray<{ pageLimit?: number; delayBeforeMs: number }> = [
  { delayBeforeMs: 0 },
  { delayBeforeMs: 500 },
  { delayBeforeMs: 1500 },
  { pageLimit: REDUCED_PULL_PAGE_LIMIT, delayBeforeMs: 3000 },
];

const bodyWasCut = (error: unknown): boolean =>
  (error as { bodyUnreadable?: boolean } | null)?.bodyUnreadable === true;

export async function fetchPullPage(
  send: (pageLimit?: number) => Promise<unknown>,
): Promise<PullResponse> {
  let lastError: unknown;
  for (const { pageLimit, delayBeforeMs } of ATTEMPTS) {
    if (delayBeforeMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayBeforeMs));
    }
    try {
      return (await send(pageLimit)) as PullResponse;
    } catch (error) {
      if (!bodyWasCut(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}
