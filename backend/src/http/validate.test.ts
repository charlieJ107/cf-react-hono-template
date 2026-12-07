import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { handleError } from "./errors.js";
import { validate } from "./validate.js";

const app = new Hono()
  .onError(handleError)
  .post("/items", validate("json", z.object({ name: z.string().min(1) })), (c) => c.json(c.req.valid("json"), 201))
  .post("/notes", validate("json", z.object({ items: z.array(z.object({ text: z.string() })), tags: z.record(z.string(), z.string()).optional() })),
    (c) => c.json(c.req.valid("json"), 201))
  .get("/search", validate("query", z.object({ q: z.string() })), (c) => c.json(c.req.valid("query")))
  .get("/things/:id", validate("param", z.object({ id: z.string() })), (c) => c.json(c.req.valid("param")))
  .get("/forbidden", () => {
    throw new HTTPException(403, { message: "Nope" });
  });

const postJson = (body: unknown) =>
  app.request("/items", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("validate()", () => {
  it("passes valid input through, typed", async () => {
    const res = await postJson({ name: "a" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ name: "a" });
  });

  it("rejects invalid input with INVALID_REQUEST and zod issues", async () => {
    const res = await postJson({ name: "" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; issues: Array<{ path: unknown[] }> };
    expect(body.code).toBe("INVALID_REQUEST");
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0]?.path).toEqual(["name"]);
  });
});

describe("validate() and characters Postgres text cannot hold", () => {
  const post = (body: unknown) =>
    app.request("/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const rejected = async (res: Response, path: unknown[]) => {
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; message: string; issues: Array<{ path: unknown[] }> };
    expect(body).toMatchObject({ code: "INVALID_REQUEST", message: "Request validation failed" });
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0]!.path).toEqual(path);
  };

  it("rejects a json value with U+0000 or an unpaired surrogate and names the first one's path", async () => {
    await rejected(await post({ items: [{ text: "ok" }, { text: "a\u0000b" }, { text: "x\ud83d" }] }), ["items", 1, "text"]);
    await rejected(await post({ items: [{ text: "\ude00" }] }), ["items", 0, "text"]);
  });

  it("rejects an object key that holds either character", async () => {
    await rejected(await post({ items: [], tags: { "k\u0000": "v" } }), ["tags", "k\u0000"]);
  });

  it("accepts surrogate pairs and other control characters", async () => {
    const res = await post({ items: [{ text: "😀 \u0001\t" }] });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ items: [{ text: "😀 \u0001\t" }] });
  });

  it("rejects a query or a path parameter with U+0000", async () => {
    await rejected(await app.request("/search?q=a%00b"), ["q"]);
    expect((await app.request("/search?q=ab")).status).toBe(200);
    await rejected(await app.request("/things/a%00b"), ["id"]);
  });
});

describe("handleError()", () => {
  it("maps Hono HTTPException to HTTP_<status>", async () => {
    const res = await app.request("/forbidden");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "HTTP_403", message: "Nope" });
  });
});
