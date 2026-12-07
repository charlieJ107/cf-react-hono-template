import { AsyncLocalStorage } from "node:async_hooks";
import { configure, reset, type LogRecord } from "@logtape/logtape";
import { afterEach } from "vitest";

/** A captured record with its category dotted and its message rendered, for terse assertions. */
export interface CapturedLog {
  category: string;
  level: LogRecord["level"];
  message: string;
  properties: Record<string, unknown>;
}

/**
 * Capture every `app.*` record (all levels) for the current test file. Call at module
 * scope or in `beforeEach`; each call replaces the previous configuration and clears the
 * returned array's contents. The configuration is reset after every test.
 *
 * Context storage is configured like the Node runtime's, so records carry the `requestId` and
 * `runId` set through `withContext`; `{ context: false }` captures like a runtime without it.
 */
export async function captureLogs(options: { context?: boolean } = {}): Promise<CapturedLog[]> {
  const records: CapturedLog[] = [];
  await configure({
    reset: true,
    ...(options.context === false ? {} : { contextLocalStorage: new AsyncLocalStorage<Record<string, unknown>>() }),
    sinks: {
      memory: (record) => records.push({
        category: record.category.join("."),
        level: record.level,
        message: record.message.map(String).join(""),
        properties: record.properties,
      }),
    },
    loggers: [
      { category: ["app"], lowestLevel: "trace", sinks: ["memory"] },
      { category: ["logtape", "meta"], lowestLevel: "warning", sinks: [] },
    ],
  });
  return records;
}

afterEach(async () => { await reset(); });
