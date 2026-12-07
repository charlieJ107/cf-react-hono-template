import { vi } from "vitest";

// Helpers for every feature's component tests: a fetch stub, a JSON response and the
// browser APIs jsdom lacks.

type Handler = (request: { method: string; url: URL; body: unknown }) => Response | undefined | Promise<Response | undefined>;
/** Stub global fetch with a router; records every call. Unhandled calls get 404 ErrorBody. */
export function stubFetch(handler: Handler) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const text = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ method: request.method, path: url.pathname + url.search, body });
    return (await handler({ method: request.method, url, body })) ??
      Response.json({ code: "NOT_FOUND", message: "unhandled " + url.pathname }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}
export const json = (body: unknown, status = 200) => Response.json(body, { status });

/** jsdom lacks matchMedia (sidebar's useIsMobile) and ResizeObserver (message scroller). */
export function stubBrowser() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
}

/** jsdom lacks Element.getAnimations, which Base UI's ScrollArea calls after scrolling. */
if (!("getAnimations" in Element.prototype)) Object.defineProperty(Element.prototype, "getAnimations", { value: () => [], configurable: true });
