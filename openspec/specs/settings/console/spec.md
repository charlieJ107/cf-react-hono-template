# settings/console Specification

## Purpose
The Settings page of the app, where a user sees and changes every setting they can choose, in sections contributed by the features that own them.

The examples use a feature that registered a section titled "Notifications" with a switch "Email me" (member `notifications.email`, default on) and a choice "Digest day" (member `notifications.digestDay`, default `null`, shown as "No digest"); the template registers no section.

## Requirements

### Requirement: Settings is a page reached from the user menu
The app SHALL list `Settings` in the user menu, at `/settings`, inside the signed-in shell and loaded lazily. The page shows one titled section per feature that registered one, in registration order. Removing a feature removes its section with it; the page itself names no feature.

#### Scenario: Open
- **WHEN** a signed-in user chooses Settings in the user menu
- **THEN** `/settings` shows a section titled "Notifications" with the controls "Email me" and "Digest day"

#### Scenario: No section registered
- **WHEN** no feature registered a section, as the template ships it
- **THEN** `/settings` shows its heading and no section

#### Scenario: Loading failed
- **WHEN** `GET /api/settings` fails
- **THEN** the page shows the error with a Retry button and no controls

### Requirement: A control saves when it changes
Changing a control SHALL send `PATCH /api/settings` with that member alone and show the new value at once. When the request fails, the control returns to the value it had and a message says the setting was not saved. There is no Save button.

#### Scenario: Saved
- **WHEN** the user turns "Email me" off
- **THEN** the switch shows off immediately and the client sends `PATCH /api/settings` with `{ notifications: { email: false } }`

#### Scenario: Failed
- **WHEN** that request fails
- **THEN** the switch shows on again and a toast reports the failure

### Requirement: An overridden setting can be reset to its default
A setting listed in its namespace's `overridden` SHALL show a "Reset to default" action that sends the member as `null`. A setting that is not overridden shows no such action.

#### Scenario: Reset the digest day
- **WHEN** the user has chosen a digest day and activates "Reset to default" beside it
- **THEN** the client sends `{ notifications: { digestDay: null } }`, the control reads "No digest", and the action disappears

### Requirement: Every view of a setting shows the same value
Every place in the app that shows or changes a setting SHALL read it from one shared client cache of `/api/settings`, so a change made in one place shows in the others without a reload.

#### Scenario: Two pages showing one setting
- **WHEN** the user turns "Email me" off on another page that shows the same switch and then opens `/settings`
- **THEN** "Email me" shows off
