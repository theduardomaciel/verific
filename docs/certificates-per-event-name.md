# Deferred design note — per-event participant name

Status: **deferred for v1, revisit before the next event's registration opens.**
Owner: Edu.
Related: certificates plan, `participants.certificate_name` (v1 archive snapshot).

## Why this note exists

The event subscription form already renders a required “Nome completo” field, which made it
reasonable to assume the name is scoped to the event. It is not:

- `apps/web/components/forms/JoinForm/index.tsx` renders a fixed `name` field next to the
  organizer-defined dynamic fields.
- The field is submitted separately as `{ projectId, name, answers }`.
- `packages/api/schemas.ts` (`submitAnswersInput`) has `name` as a top-level field.
- `packages/api/routers/forms.ts` (`submitAnswers`) writes that value to `users.name`.
- Dynamic answers go to `form_answers`; `participants` has no name column.

So the form name is effectively an account-name update, shared by every event. Two events can
overwrite each other's displayed name.

## V1 decision (certificates)

Keep the form as-is for now. Certificates use an event-scoped snapshot:

- add `participants.certificate_name` (nullable text);
- when an event is archived, copy `users.name` into `certificate_name` for each participant;
- certificates use `participants.certificate_name` when present;
- later account-name edits do not change an archived event;
- organizers can override the holder name in the issuing/re-issue preview;
- dynamic form answers stay event-scoped and are frozen by the archive guard.

This is enough for v1 because it freezes the certificate-relevant name at archive time. It does
not make the subscription name event-scoped, and it does not change public profiles or badges.

## Future design — first-class per-event name

Goal: the name entered at subscription belongs to that participant/event, not to the global
account. A participant can appear with different names in different events (for example a full
legal name in one event and a shorter display name in another), and editing one does not affect
the other.

### Recommended model

Add `participants.name` (or `participants.display_name`; pick one and use it consistently):

- `users.name` remains the **account name** (account settings, login identity, account UI).
- `participants.name` becomes the **event-scoped name** used by:
    - participant lists and search in the dashboard;
    - public event profiles (`/{eventUrl}/profile/{shortId}`);
    - badges;
    - certificate templates and snapshots;
    - activity emails and registration confirmations;
    - event logs' `participantName` snapshots;
    - any other event-scoped surface that currently reads `user.name`.
- On registration, `submitAnswers` writes `input.name` to `participants.name`.
- Decide whether to keep writing `users.name`:
    - **Recommended:** stop overwriting `users.name` from the subscription form. Keep the account
      name stable; if the account name is empty, populate it once.
    - Alternative: keep both in sync until a later cleanup. This preserves current behavior but
      keeps the coupling.
- `participants.certificate_name` can be kept as the archive-time snapshot, or retired once
  `participants.name` is the source. If kept, define precedence:
  `certificate_name ?? participants.name ?? users.name`.

### Editing rules

Before archive:

- participant can edit their event-scoped name (new small action, or reuse the profile edit
  dialog with an explicit “name for this event” field);
- organizer can edit it too;
- edits update `participants.name`, not `users.name`.

After archive:

- participant cannot edit `participants.name`;
- organizer can only correct it through the certificate preview override or by unarchiving;
- re-issue uses the corrected snapshot.

### Migration

1. Add `participants.name text` (nullable at first).
2. Backfill every existing participant from `users.name`.
3. Backfill `participants.certificate_name` from `users.name` where null.
4. Deploy read paths that prefer `participants.name` over `users.name` for event-scoped surfaces.
5. After one release, make `participants.name` not null (or keep a fallback).
6. Add a one-off script with dry-run default:
   `pnpm --filter @verific/api backfill-participant-names` — prints rows where
   `participants.name` is null/differs, `--apply` writes.
7. Keep `users.name` untouched; no auth migration is needed.

### Code impact

This is a cross-cutting change, which is why it is deferred:

- `packages/drizzle/schema/participant.ts` — new column.
- `packages/api/routers/forms.ts` — `submitAnswers` writes participant name; decide account
  name sync.
- `packages/api/routers/participants.ts` — list/search/detail reads participant name.
- `packages/api/routers/profiles.ts` — public profile reads participant name.
- `packages/api/routers/badges.ts` — badge batch reads participant name.
- `packages/api/routers/speakers.ts` — linked speaker display may need the participant name or
  keep the speaker card name; decide explicitly.
- `packages/api/notifications/registry.ts` + `triggers.ts` — event-scoped emails use participant
  name.
- `packages/api/lib/event-log.ts` — `participantName` snapshot source.
- `packages/api/certificates/*` — fallback chain and snapshots.
- `apps/web` — participant lists, profile, badge preview, certificate preview, account settings
  copy.
- Cache tags: participant profile entries already invalidate by `participant-profile:<projectId>:<shortId>`;
  add the same invalidation when the participant name changes. Account name changes should no
  longer invalidate event profiles if they do not affect `participants.name`.

### Tests

- Registration writes `participants.name`; `users.name` behavior matches the chosen rule.
- Backfill dry-run/apply is idempotent.
- Public profile, participant list, search, badge, and certificate all render the participant
  name, not the account name.
- Two events can have different names for the same user without cross-contamination.
- Account name edit does not change an archived event's participant name.
- Participant name edit is blocked after archive.
- Cache invalidation updates the correct profile tag.
- Speaker linked display behavior is explicit (card name vs participant name).

### Acceptance for “next year's event”

- The subscription form name is stored per participant and does not overwrite other events.
- Certificates use that event-scoped name (or its archive snapshot).
- Organizers can correct it; participants can edit it only before archive.
- Existing events and certificates keep rendering their snapshots.
- A dry-run migration report exists and the apply path is tested on a seeded database.

### Open decisions before implementing

1. Column name: `participants.name` vs `participants.display_name`.
2. Does the subscription form keep updating `users.name`, or only `participants.name`?
3. Is `participants.certificate_name` kept as a separate archive snapshot, or is
   `participants.name` frozen at archive and used directly?
4. Should public profiles show the event-scoped name or the account name?
5. Do speaker cards continue to use `speakers.name`, or prefer the linked participant's
   event-scoped name?
