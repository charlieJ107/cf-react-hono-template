import { getLogger, type LogLevel } from "@logtape/logtape";
import type { BetterAuthOptions } from "better-auth";
import { serializeError } from "../http/log-error.js";

type AuthLogLevel = Parameters<NonNullable<NonNullable<BetterAuthOptions["logger"]>["log"]>>[0];

const log = getLogger(["app", "auth"]);
const LEVELS: Record<string, LogLevel> = { debug: "debug", info: "info", success: "info", warn: "warning", error: "error" };

/**
 * Write one Better Auth log call as an `app.auth` record. Unknown levels fall back to info
 * rather than throwing inside Better Auth. Errors among the extra arguments are reduced.
 */
export function writeAuthLog(level: AuthLogLevel | "success", message: string, ...args: unknown[]): void {
  const properties = args.length ? { args: args.map((arg) => arg instanceof Error ? serializeError(arg) : arg) } : {};
  // emit() rather than info()/warn(): Better Auth's text is not a LogTape template, so braces stay literal.
  log.emit({ level: LEVELS[level] ?? "info", message: [message], rawMessage: message, properties, timestamp: Date.now() });
}

/**
 * Better Auth `logger` option: everything goes through LogTape, and `LOG_LEVEL` is the only
 * filter, so Better Auth itself publishes from debug up and prints nothing directly.
 */
export const authLogger = { level: "debug", log: writeAuthLog } satisfies BetterAuthOptions["logger"];
