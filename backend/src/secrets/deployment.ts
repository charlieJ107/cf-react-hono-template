/**
 * This deployment's salt for the keys of stored secrets (secrets/cipher). It is not secret and not
 * configuration: chosen once, before the first secret is stored, and NEVER changed afterwards —
 * changing it makes every stored secret of every consumer unreadable. A new deployment of the
 * template replaces this value with one of its own before its first deployment.
 */
export const SECRET_SALT = "cf-react-hono-template";
