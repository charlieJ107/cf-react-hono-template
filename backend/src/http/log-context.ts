import { withContext } from "@logtape/logtape";
import type { MiddlewareHandler } from "hono";
import { requestId } from "hono/request-id";

/**
 * Gives every `/api` request an id and returns it in `X-Request-Id` (observability/logging).
 * `hono/request-id` with its defaults: an incoming `X-Request-Id` of 1–255 characters of
 * `[A-Za-z0-9_\-=]` is kept, so an id set by a proxy in front (a reverse proxy, Cloudflare) ties its log to
 * ours; anything else is replaced by a UUID. The id only labels log records and grants nothing,
 * so a caller choosing it can at most mislabel its own requests; the character rule keeps it from
 * breaking a log line. The header is set before the route runs, so a response produced by
 * `onError` carries it too.
 */
export const assignRequestId: MiddlewareHandler = requestId();

/**
 * Runs the rest of the request inside a logging context holding its `requestId`, so every
 * record written while it is handled carries it: the `app.http` request record, the error record
 * of `onError`, and records of any module the route calls. Work started inside the request (a
 * background job) inherits the context and keeps the id after the response has ended. Without context
 * storage (`contextLocalStorage` unset) LogTape only runs the callback.
 *
 * A route that returns a `Response` of its own (a stream, Better Auth) replaces the
 * response that `hono/request-id` set the header on, so the header is set again afterwards;
 * `c.header` copies a finalized response whose headers are immutable.
 */
export const logContext: MiddlewareHandler = async (c, next) => {
  const id = c.get("requestId") as string;
  await withContext({ requestId: id }, next);
  if (c.res.headers.get("X-Request-Id") !== id) c.header("X-Request-Id", id);
};
