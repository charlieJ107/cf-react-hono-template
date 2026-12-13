# Goal — cf-react-hono-template

> Durable layer. The north star (`coding.md` §3.5). Kept short on purpose.

A full-stack starting point that new projects build on: a React SPA and a Hono API whose
foundations (sign-in, tenancy, settings, a cipher for stored secrets, logging) are **small,
explicit, and boringly reliable**, and whose one backend core runs unchanged on Cloudflare
Workers with D1 and on Node with Postgres. The foundations must stay clean enough that a new
product is mostly new features on top, and that every feature a project adds can later be removed
by deletion ([removing-a-feature.md](removing-a-feature.md)).
