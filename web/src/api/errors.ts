/** Error from the API; `fieldErrors` holds the shared validation codes (key_alpha_format, ...). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string> = {},
    /** The HTTP status; 422 means the value was rejected by validation. */
    readonly status = 0,
  ) {
    super(message);
  }
}
