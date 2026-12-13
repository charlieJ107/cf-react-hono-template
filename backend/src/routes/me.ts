import { Hono } from "hono";
import { requireAuth, type RequestAuth } from "../http/require-auth.js";

/** GET /api/me — the signed-in user's profile. Identity data is owned by auth.zhuoling.space. */
export const me = (auth: RequestAuth) =>
  new Hono().use(requireAuth(auth)).get("/", (c) => {
    const { user } = c.var.session;
    return c.json({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image ?? null,
      role: user.role ?? "user",
      createdAt: user.createdAt.toISOString(),
    });
  });
