import { getLogger } from "@logtape/logtape";
import type { MiddlewareHandler } from "hono";

const log = getLogger(["app", "http"]);
/** Polled by the container health check every few seconds; visible only at debug. */
const QUIET_PATHS = new Set(["/api/health"]);

/**
 * One `app.http` record per API request, written once the status is known. `onError` has
 * already produced its response by the time `next()` resolves, so a thrown route error
 * is recorded with its 500. The path comes from `c.req.path`, which never includes the
 * query string (it may carry search text or tokens).
 */
export const requestLog: MiddlewareHandler = async (c, next) => {
  const started = performance.now();
  await next();
  const path = c.req.path;
  const properties = { method: c.req.method, path, status: c.res.status, durationMs: Math.round(performance.now() - started) };
  const message = "{method} {path} {status} {durationMs}ms";
  if (QUIET_PATHS.has(path)) log.debug(message, properties);
  else log.info(message, properties);
};
