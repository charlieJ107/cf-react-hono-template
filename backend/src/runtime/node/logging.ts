import { AsyncLocalStorage } from "node:async_hooks";
import { Writable } from "node:stream";
import { configure, dispose, getStreamSink, jsonLinesFormatter, type LogRecord, type TextFormatter } from "@logtape/logtape";
import { getPrettyFormatter } from "@logtape/pretty";
import type { Env } from "../../config/env.js";

/**
 * Render an interpolated message with strings as-is. jsonLinesFormatter would JSON-quote
 * them, so `Connection "{connection}"` would read `Connection ""anthropic""`. Values stay
 * structured in `properties` either way.
 */
function renderBare(message: LogRecord["message"]): string {
  return message.map((part, index) => index % 2 === 0 || typeof part === "string" ? String(part) : JSON.stringify(part)).join("");
}

/**
 * Configure every `app.*` logger for this process. Call once, right after parseEnv and
 * before any startup validation, so startup warnings are already formatted.
 *
 * All levels go to stdout through one stream sink (the console sink would send warn and
 * error to stderr). Production writes one JSON object per line; elsewhere a readable
 * line with local time, level, dotted category and message, coloured on a TTY, followed by one
 * indented line per property of the record.
 * `LOG_LEVEL` is the only filter; LogTape's own notices stay at warning.
 *
 * `contextLocalStorage` makes `withContext` work: the request-id middleware puts
 * `requestId` there (background work a project adds puts its own ids), and every record
 * written inside carries them (observability/logging). Without it `withContext` only runs its callback.
 */
export async function configureLogging(env: Env): Promise<void> {
  const formatter: TextFormatter = env.NODE_ENV === "production"
    ? (record) => jsonLinesFormatter({ ...record, message: [renderBare(record.message)] })
    : getPrettyFormatter({
        timestamp: "time",
        timeZone: null,
        colors: process.stdout.isTTY === true,
        categoryWidth: 24,
        properties: true,
        value: "bare",
        wordWrap: false,
      });
  // Created once: a second web writer on process.stdout would find the stream locked.
  const stdout = Writable.toWeb(process.stdout) as WritableStream<Uint8Array>;
  await configure({
    sinks: { stdout: getStreamSink(stdout, { formatter }) },
    contextLocalStorage: new AsyncLocalStorage<Record<string, unknown>>(),
    loggers: [
      { category: ["app"], lowestLevel: env.LOG_LEVEL, sinks: ["stdout"] },
      { category: ["logtape", "meta"], lowestLevel: "warning", sinks: ["stdout"] },
    ],
  });
}

/** Flush and close the sinks; call last during shutdown. */
export const closeLogging = (): Promise<void> => dispose();
