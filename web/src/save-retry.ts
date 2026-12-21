export const isTerminal = (status: number) =>
  status >= 400 && status < 500 && status !== 408 && status !== 429;

export const retryDelay = (attempt: number, initial = 3000) =>
  Math.min(initial * 2 ** attempt, 30_000);

export class SaveError extends Error {
  constructor(
    readonly status: number,
    message = "Save failed",
  ) {
    super(`${message} (${status})`);
  }
}
