import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { startNodeServer } from "./server.js";

// runtime/node/server.ts on its own: a real HTTP server on 127.0.0.1 with a minimal app.

const servers: Array<ReturnType<typeof startNodeServer>> = [];
afterEach(async () => {
  for (const server of servers.splice(0)) { await server.close().catch(() => {}); }
});

async function start() {
  const app = new Hono();
  app.get("/plain", (c) => c.text("plain"));
  let listened!: (info: AddressInfo) => void;
  const listening = new Promise<AddressInfo>((resolve) => { listened = resolve; });
  const server = startNodeServer({ fetch: app.fetch, port: 0, hostname: "127.0.0.1", onListening: (info) => listened(info) });
  servers.push(server);
  const { port } = await listening;
  return { server, base: `127.0.0.1:${port}` };
}

describe("runtime/node: the HTTP server", () => {
  it("serves plain requests", async () => {
    const t = await start();
    expect(await (await fetch(`http://${t.base}/plain`)).text()).toBe("plain");
  });
});
