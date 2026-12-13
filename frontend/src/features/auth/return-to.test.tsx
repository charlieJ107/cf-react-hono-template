import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingPage } from "@/features/landing";
import { GuestOnly } from "./route-guards";
import { isBackendPath, safeReturnTo } from "./return-to";

// `?returnTo=` on the landing page: the MCP OAuth callback sends a signed-out user to
// `/?returnTo=<encoded /api/mcp/oauth/callback?…>` (mcp/authorization), and signing in resumes it.
// better-auth's client keeps its own fetch, so the session and the sign-in call are replaced here.

const auth = vi.hoisted(() => ({ session: null as object | null, signIn: vi.fn(async (_returnTo?: string) => {}) }));
vi.mock("./auth-client", () => ({
  authClient: { useSession: () => ({ data: auth.session, isPending: false, error: null, refetch: async () => {} }) },
  signInWithZhuolingSpace: auth.signIn,
  ACCOUNT_SETTINGS_URL: "",
}));

const CALLBACK = "/api/mcp/oauth/callback?state=s-1&code=c-1";

function renderLanding(path: string, session: object | null) {
  auth.session = session;
  const router = createMemoryRouter([
    { element: <GuestOnly />, children: [{ path: "/", element: <LandingPage /> }] },
    { path: "/home", element: <p>Home</p> },
    { path: "/mcp", element: <p>MCP page</p> },
  ], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); auth.signIn.mockClear(); });

describe("safeReturnTo", () => {
  it.each([
    [CALLBACK, CALLBACK], ["/mcp?server=s1", "/mcp?server=s1"],
    ["//evil.example.com/x", undefined], ["/\\evil.example.com", undefined], ["https://evil.example.com/", undefined],
    ["mcp", undefined], ["/a\nb", undefined], ["", undefined], [null, undefined],
  ])("%j -> %j", (value, expected) => {
    expect(safeReturnTo(value)).toBe(expected);
  });

  it("tells backend paths from app paths", () => {
    expect(isBackendPath(CALLBACK)).toBe(true);
    expect(isBackendPath("/apiary")).toBe(false);
    expect(isBackendPath("/mcp")).toBe(false);
  });
});

describe("the landing page with ?returnTo=", () => {
  it("signing in asks to come back to the callback", async () => {
    renderLanding(`/?returnTo=${encodeURIComponent(CALLBACK)}`, null);
    expect(await screen.findByText("Sign in to continue.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith(CALLBACK));
  });

  it("an unsafe returnTo is dropped", async () => {
    renderLanding(`/?returnTo=${encodeURIComponent("//evil.example.com/x")}`, null);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith(undefined));
    expect(screen.queryByText("Sign in to continue.")).toBeNull();
  });

  it("a signed-in user goes to a backend returnTo by a full navigation", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace, origin: window.location.origin, href: window.location.href });
    renderLanding(`/?returnTo=${encodeURIComponent(CALLBACK)}`, { user: { id: "u1" }, session: { id: "x" } });
    await waitFor(() => expect(replace).toHaveBeenCalledWith(CALLBACK));
  });

  it("a signed-in user goes to an app returnTo through the router, and without one to /home", async () => {
    const router = renderLanding(`/?returnTo=${encodeURIComponent("/mcp")}`, { user: { id: "u1" }, session: { id: "x" } });
    expect(await screen.findByText("MCP page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/mcp");
    cleanup();
    renderLanding("/", { user: { id: "u1" }, session: { id: "x" } });
    expect(await screen.findByText("Home")).toBeTruthy();
  });
});
