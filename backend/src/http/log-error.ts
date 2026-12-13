/** An error reduced to what a log may carry. */
export interface LoggedError {
  name: string;
  message: string;
  stack?: string;
  status?: string | number | boolean;
  statusCode?: string | number | boolean;
  code?: string | number | boolean;
  isRetryable?: string | number | boolean;
  cause?: LoggedError | string | number | boolean | null;
}

const STATUS_FIELDS = ["status", "statusCode", "code", "isRetryable"] as const;
const MAX_DEPTH = 5;

function primitive(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

/**
 * Reduce a caught value before it reaches a log record.
 *
 * Log formatters copy every own enumerable field of an Error, and errors of HTTP client
 * libraries often own the request body, the response body and the headers they sent or
 * received (for example the AI SDK's APICallError). Only name, message, stack, primitive status
 * fields and the cause chain (reduced the same way) survive. Non-Error objects keep
 * nothing but their type, since their shape is unknown.
 */
export function serializeError(value: unknown, depth = 0): LoggedError {
  if (!(value instanceof Error)) {
    return { name: typeof value, message: primitive(value) ? String(value) : "Non-error value thrown." };
  }
  const reduced: LoggedError = { name: value.name, message: value.message };
  if (typeof value.stack === "string") reduced.stack = value.stack;
  const fields = value as unknown as Record<string, unknown>;
  for (const key of STATUS_FIELDS) {
    if (primitive(fields[key])) reduced[key] = fields[key];
  }
  const cause = value.cause;
  if (cause !== undefined) {
    if (cause === null || primitive(cause)) reduced.cause = cause;
    else if (depth < MAX_DEPTH) reduced.cause = serializeError(cause, depth + 1);
  }
  return reduced;
}
