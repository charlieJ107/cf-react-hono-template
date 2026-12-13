import { describe, expect, it } from "vitest";
import { serializeError } from "./log-error.js";

/** Shaped like AI SDK APICallError: request/response payloads are own enumerable fields. */
class FakeApiCallError extends Error {
  readonly requestBodyValues = { messages: [{ role: "user", content: "private prompt" }] };
  readonly responseBody = '{"error":"bad key sk-live-123"}';
  readonly responseHeaders = { "set-cookie": "session=abc" };
  readonly statusCode = 401;
  readonly isRetryable = false;
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AI_APICallError";
  }
}

describe("serializeError", () => {
  it("drops payload fields and keeps identity, stack and primitive status fields", () => {
    const reduced = serializeError(new FakeApiCallError("Unauthorized"));
    expect(reduced).toMatchObject({ name: "AI_APICallError", message: "Unauthorized", statusCode: 401, isRetryable: false });
    expect(reduced.stack).toContain("Unauthorized");
    const text = JSON.stringify(reduced);
    expect(text).not.toContain("private prompt");
    expect(text).not.toContain("sk-live-123");
    expect(text).not.toContain("session=abc");
  });

  it("reduces the cause chain the same way", () => {
    const outer = new Error("Run failed", { cause: new FakeApiCallError("Unauthorized") });
    const reduced = serializeError(outer);
    expect(reduced.cause).toMatchObject({ name: "AI_APICallError", statusCode: 401 });
    expect(JSON.stringify(reduced)).not.toContain("private prompt");
  });

  it("stops at a bounded depth on a cyclic cause", () => {
    const error = new Error("loop");
    (error as { cause?: unknown }).cause = error;
    expect(() => JSON.stringify(serializeError(error))).not.toThrow();
  });

  it("keeps only the type of a thrown non-Error object", () => {
    expect(serializeError({ token: "secret" })).toEqual({ name: "object", message: "Non-error value thrown." });
    expect(serializeError("boom")).toEqual({ name: "string", message: "boom" });
  });
});
