import { describe, expect, it } from "vitest";
import { userMenuItems } from "@/app/nav";

// settings/console: the page is reached from the user menu. Its sections are the features'; each
// feature tests its own (features/chat/settings-section.test.tsx, features/computer/settings-section.test.tsx).

describe("Settings is a page reached from the user menu", () => {
  it("is listed in the user menu at /settings", () => {
    expect(userMenuItems.find((item) => item.title === "Settings")?.to).toBe("/settings");
  });
});
