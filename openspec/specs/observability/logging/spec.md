# observability/logging Specification

## Purpose
Backend diagnostics: every log record names when it happened, how severe it is and
which module wrote it, in a form a human reads in development and a collector parses
in production, without leaking secrets or request content.

## Requirements

### Requirement: Every record has a timestamp, level and category
Every backend log record SHALL carry a timestamp, one of the levels trace, debug, info,
warning, error or fatal, a category and a message. Categories are hierarchical, rooted
at `app`, with the module as the second segment. Core-layer modules SHALL log only
through this facility. No `console.*` call remains in `backend/src` outside tests.

#### Scenario: Category per module
- **WHEN** tenancy admission, the cipher of stored secrets, the HTTP layer and Better Auth each log
- **THEN** their categories are `app.tenancy.admission`, `app.secrets.cipher`, `app.http` and `app.auth` respectively

#### Scenario: Shape
- **WHEN** code inspects the categories in use
- **THEN** they satisfy this shape

```ts
type LogLevel = "trace" | "debug" | "info" | "warning" | "error" | "fatal";
/** ["app", <module>, ...<component>]; rendered dotted, e.g. "app.tenancy.admission". */
type LogCategory = readonly ["app", string, ...string[]];
```

### Requirement: LOG_LEVEL sets the minimum level
Env SHALL have `LOG_LEVEL`, parsed only in config/env.ts, one of the six level names,
defaulting to `info` when absent or empty. Records below it are not written, for every
category including `app.auth`. An invalid value fails parseEnv like any other invalid
variable. The root .env.example lists it with an empty placeholder.

#### Scenario: Default
- **WHEN** LOG_LEVEL is unset
- **THEN** info, warning, error and fatal records are written and debug and trace records are not

#### Scenario: Invalid value
- **WHEN** LOG_LEVEL is `verbose`
- **THEN** parseEnv throws naming LOG_LEVEL

### Requirement: Output format follows NODE_ENV on Node
The Node runtime SHALL configure logging immediately after parseEnv and before anything
else starts, so that startup records are formatted. In production each record is one
JSON object on its own stdout line. Otherwise each record is one human-readable line
showing local time, level, dotted category and message, plus properties, coloured when
the stream is a TTY.

#### Scenario: Development line
- **WHEN** the server starts in development
- **THEN** the record that the server is running appears as one line containing a time, an info level marker, `app.server` and the message

#### Scenario: Production line
- **WHEN** the server starts with NODE_ENV=production and serves a request
- **THEN** stdout receives exactly one line per record (startup, request), and each line parses as JSON with the shape below

```ts
interface JsonLogLine {
  "@timestamp": string;          // ISO 8601, UTC
  level: "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL"; // "warning" is written WARN
  // A logged error appears as an object with name, message, stack when present, and cause.
  logger: string;                // dotted category, e.g. "app.http"
  message: string;               // rendered message
  properties: Record<string, unknown>;
}
```

### Requirement: Logging before configuration is silent and safe
Code that logs while no configuration is active SHALL neither throw nor write output.
This covers tests that construct modules directly and any import-time log. Tests that
assert on log output SHALL install a capturing configuration instead of spying on
`console`.

#### Scenario: Unconfigured module test
- **WHEN** a test runs the admission of a user without configuring logging and the default organization is missing
- **THEN** the admission behaves as specified and nothing is printed

### Requirement: Each API request produces one record
Each request under `/api` SHALL produce one `app.http` record after its response
status is known, with the method, the path without the query string, the status and
the duration in milliseconds as properties. `/api/health` is logged at debug and all
other requests at info. Static SPA requests are not logged.

#### Scenario: Query string omitted
- **WHEN** `GET /api/settings?q=secret%20plan` returns 200
- **THEN** one info record has method GET, path `/api/settings`, status 200 and a numeric duration, and no property or message contains `secret`

#### Scenario: Health check
- **WHEN** the Docker health check calls `/api/health` at LOG_LEVEL=info
- **THEN** no record is written for it

### Requirement: Unexpected errors are logged once with context
When a request ends in INTERNAL_ERROR (500), the server SHALL write one `app.http`
error record with method, path (without query string) and the thrown value, including
its stack when it has one. The response body stays `{ code: "INTERNAL_ERROR", message:
"Internal server error" }`. AppError and HTTPException responses produce no error record.

#### Scenario: Thrown TypeError
- **WHEN** a route throws `new TypeError("x is undefined")`
- **THEN** the client receives the unchanged 500 ErrorBody and one error record carries the TypeError's message and stack

#### Scenario: Business error
- **WHEN** a route throws AppError(403, "NO_TENANT", …)
- **THEN** no error record is written; only the request record with status 403

### Requirement: Better Auth logs flow through the facility
Better Auth's own log output SHALL be written as `app.auth` records: its debug maps to
debug, info and success to info, warn to warning and error to error. Its extra
arguments become properties. The configuration is the shared createAuthOptions, so the
CLI and the runtime behave alike.

#### Scenario: Auth warning
- **WHEN** Better Auth emits a warn-level message
- **THEN** one `app.auth` warning record with that message is written and Better Auth prints nothing directly

### Requirement: Logs never contain secrets or content
Log records SHALL NOT contain environment secret values, credentials, cookies,
Authorization headers, query strings, request or response bodies, or message
content. A message that names a missing variable names the variable, never a value. A
caught error is reduced before it is logged: its name, message, stack, primitive status
fields and cause chain are kept, and every other field it owns is dropped.

#### Scenario: A library error object
- **WHEN** a caught error of a library owns fields such as `requestBodyValues`, `responseBody` and `responseHeaders`, and is logged
- **THEN** the logged error keeps name, message, stack, primitive status fields and the cause chain reduced the same way, and none of those three fields

### Requirement: Every API request has an id that its records carry
The server SHALL give each request under `/api` an id and return it in the `X-Request-Id` response header. The id is the request's own `X-Request-Id` header when that is 1–255 characters of letters, digits, `_`, `-` and `=`; otherwise a UUID the server generates. Every log record written while the request is handled, including its `app.http` record, SHALL carry the property `requestId`.

#### Scenario: Request record
- **WHEN** `GET /api/me` arrives without an `X-Request-Id` header and returns 200
- **THEN** the response has an `X-Request-Id` header holding a UUID, and the request's `app.http` record has `requestId` equal to it

#### Scenario: Error record
- **WHEN** a route throws and the request ends in `INTERNAL_ERROR`
- **THEN** the `app.http` error record with the stack and the request record both carry the same `requestId`, and the 500 response has it in `X-Request-Id`

#### Scenario: Id supplied by the caller or a proxy
- **WHEN** a request arrives with `X-Request-Id: 7f3c-edge-42`
- **THEN** the response's `X-Request-Id` and the records' `requestId` are `7f3c-edge-42`, so the same id can be followed through a proxy's log and the application's

#### Scenario: Unusable supplied id
- **WHEN** a request arrives with an `X-Request-Id` longer than 255 characters, or one that contains a space, a quote or a line break
- **THEN** the supplied value is not used anywhere, and the response and the records carry a UUID the server generated

#### Scenario: Work started by a request
- **WHEN** a request starts work that writes a record after the HTTP response has ended
- **THEN** that record carries the `requestId` of the request that started it
