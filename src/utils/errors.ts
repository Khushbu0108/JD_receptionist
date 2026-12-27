/** An error that is safe to report to the HTTP client. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));
