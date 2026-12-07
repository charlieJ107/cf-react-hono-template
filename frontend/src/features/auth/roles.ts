/** Whether a better-auth admin-plugin role value (comma-separated) includes `admin`. */
export function isAdmin(role: unknown): boolean {
  return typeof role === "string" && role.split(",").map((item) => item.trim()).includes("admin");
}
