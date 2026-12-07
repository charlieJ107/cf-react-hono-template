import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";

/**
 * The HTTP server of the Node runtime.
 */
export function startNodeServer(options: { fetch: (request: Request, env?: unknown) => Response | Promise<Response>; port: number; hostname?: string;
  onListening?: (info: AddressInfo) => void }) {
  const server = serve({ fetch: options.fetch, port: options.port, ...(options.hostname ? { hostname: options.hostname } : {}) },
    options.onListening) as Server;
  return {
    server,
    /** Stop accepting connections and resolve when every connection has ended. */
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  };
}
