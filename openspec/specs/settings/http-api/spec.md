# settings/http-api Specification

## Purpose
The routes through which a signed-in user reads every setting they can choose and changes any of them, typed for the web client from the registered definitions.

The examples use a registered namespace `notifications` with the members `email` (a boolean, default `true`) and `digestDay` (a text or `null`, default `null`); the template registers no namespace.

## Requirements

### Requirement: A user reads all their settings in one request
`GET /api/settings` SHALL return, for the request's owner (the session user in the request's tenant, tenancy/owner), every registered namespace with its resolved values and the members the user overrode (settings/store). It requires a session and writes nothing.

#### Scenario: Shape
- **WHEN** a client reads settings
- **THEN** the response is

```ts
// GET /api/settings   200 SettingsResponse   401 UNAUTHORIZED
type SettingsResponse = {
  settings: {
    notifications: { values: { email: boolean; digestDay: string | null }; overridden: ("email" | "digestDay")[] };
    // one member per registered namespace
  };
};
```

#### Scenario: A user who changed nothing
- **WHEN** a new user reads settings
- **THEN** the response is `{ settings: { notifications: { values: { email: true, digestDay: null }, overridden: [] } } }`

#### Scenario: No namespace registered
- **WHEN** the registry is empty, as the template ships it, and a user reads settings
- **THEN** the response is `{ settings: {} }`

### Requirement: A user changes any subset of settings in one request
`PATCH /api/settings` SHALL apply the body to the owner's overrides as a settings/store patch and return the same shape as `GET` after the change. The body is strict at every level and must name at least one member.

#### Scenario: Shape
- **WHEN** a client changes settings
- **THEN** it sends

```ts
// PATCH /api/settings   200 SettingsResponse   400 INVALID_REQUEST   401 UNAUTHORIZED
type SettingsPatchBody = {
  notifications?: { email?: boolean | null; digestDay?: string | null };   // null resets the member to its default
  // one optional member per registered namespace
};
```

#### Scenario: Reset
- **WHEN** a user whose `notifications.email` is `false` sends `{ notifications: { email: null } }`
- **THEN** the response has `email: true` and `overridden` without `"email"`

#### Scenario: Rejected bodies
- **WHEN** the body is `{}`, `{ notifications: {} }`, names an unknown namespace or member, or gives a value of the wrong type
- **THEN** the response is 400 `INVALID_REQUEST` and nothing changes

#### Scenario: Signed out
- **WHEN** either route is called without a session
- **THEN** the response is 401 `UNAUTHORIZED`
