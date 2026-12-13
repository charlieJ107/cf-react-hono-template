import { AsyncLocalStorage } from "node:async_hooks";
import { configure, getConsoleSink, jsonLinesFormatter, type LogRecord } from "@logtape/logtape";
import type { Env } from "../../config/env.js";

/** Render an interpolated message with strings as-is (see runtime/node/logging.ts). */
function renderBare(message: LogRecord["message"]): string {
  return message.map((part, index) => index % 2 === 0 || typeof part === "string" ? String(part) : JSON.stringify(part)).join("");
}

let configured: Promise<void> | undefined;

/**
 * Configure every `app.*` logger of this isolate, once. Records go to the console as one JSON
 * object per line, which Workers Logs stores and indexes. `contextLocalStorage` makes `withContext`
 * work (the request id of observability/logging); `node:async_hooks` is there because Node.js compatibility is on by default from compatibility date 2026-08-04.
 */
export function configureLogging(env: Env): Promise<void> {
  configured ??= configure({
    sinks: { console: getConsoleSink({ formatter: (record) => jsonLinesFormatter({ ...record, message: [renderBare(record.message)] }).trimEnd() }) },
    contextLocalStorage: new AsyncLocalStorage<Record<string, unknown>>(),
    loggers: [
      { category: ["app"], lowestLevel: env.LOG_LEVEL, sinks: ["console"] },
      { category: ["logtape", "meta"], lowestLevel: "warning", sinks: ["console"] },
    ],
  });
  return configured;
}
