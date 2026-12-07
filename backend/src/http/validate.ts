import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodType } from "zod";
import { unstorablePath } from "../modules/messages/storable.js";
import { AppError } from "./errors.js";

/**
 * Request validation for routes: `.post("/", validate("json", schema), handler)`.
 * Keeps Hono RPC input typing; failures become 400 INVALID_REQUEST with zod issues.
 *
 * After the schema succeeded, every string value and object key of the parsed target is checked
 * for U+0000 and unpaired surrogates (a code unit U+D800–U+DFFF outside a high-low pair). Postgres
 * `text`, and every string inside `jsonb`, cannot hold either, and request fields are text by
 * contract, so such a value is rejected rather than repaired: 400 INVALID_REQUEST, message
 * `Request validation failed`, with one issue whose path names the first such string. This covers
 * every route, current and future (message text, title, search query, feedback note, file name, …),
 * and never reaches a repository. Replacing the characters instead would store something the
 * client did not send without telling it; the browser composer replaces them before sending.
 */
export const validate = <Target extends keyof ValidationTargets, Schema extends ZodType>(
  target: Target,
  schema: Schema,
) =>
  zValidator(target, schema, (result) => {
    if (!result.success) {
      throw new AppError(400, "INVALID_REQUEST", "Request validation failed", result.error.issues);
    }
    const path = unstorablePath(result.data);
    if (path) {
      throw new AppError(400, "INVALID_REQUEST", "Request validation failed", [
        { code: "custom", path, message: "Text must not contain U+0000 or an unpaired surrogate." },
      ]);
    }
  });
