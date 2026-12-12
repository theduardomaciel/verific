# Certificates — execution plan

Status: **plan for review**. No production code has been changed by this document.

Scope: the certificate feature described in the brief, from name normalization through public
verification, with the same lifecycle guarantees (server-derived data, archived-event gate,
lazy server-rendered PDFs, immutable snapshots, auditable re-issue).

The plan is grounded in the current repo. Section 2 lists every place where the brief and the
code disagree or where the code is missing a prerequisite; those are the items that must be
decided before implementation starts.

---

## 1. What exists today

| Area                     | Current implementation                                                                                                                                                                                    | Consequence for certificates                                                                                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Badge engine             | `packages/document-editor/` (`schema.ts`, `display-list.ts`, `pdf-writer.ts`, `text-fit.ts`, `sheet.ts`, `imposition.ts`, `fonts.ts`, `qr-payload.ts`)                                                    | Strong base: one display list feeds preview and PDF, text fitting already exists. It is badge-shaped (free area, sheets, print calibration), so it must be split into reusable document core + badge print layer. |
| Badge editor             | `apps/web/app/dashboard/badges/` (`editor.tsx` 1.7k lines, `canvas.tsx`, `preview.tsx`, `content.tsx`)                                                                                                    | UI works but is badge-only and saves manually. Needs generic template vocabulary, autosave, ready flag, text/verification elements.                                                                               |
| Badge API                | `packages/api/routers/badges.ts`, table `badge_layouts` (one row per project, JSON layout)                                                                                                                | One layout per event is not enough. Needs template identity (`kind` + `scope`) and versions.                                                                                                                      |
| PDF rendering            | Client-side: `apps/web/lib/badges/client.ts` calls `renderBadgeSheets` in the browser                                                                                                                     | There is **no server render path** today. Certificates require a pure server renderer and server-side font loading.                                                                                               |
| Fonts                    | `packages/fonts/` has the Google Fonts catalog + CSS helpers. The actual TTF loader lives in `packages/document-editor/fonts.ts` and is wired to a browser proxy (`/api/badge-fonts/file`).               | Server renderer cannot reuse the browser loader as-is. Loader must move to a shared package with a Node fetcher.                                                                                                  |
| Legacy certificate model | `packages/drizzle/schema/certificate.ts` (`certificates`: uuid token PK, `participant_id`, `activity_id NOT NULL`, `project_id`, `template_id`) and `template.ts` (`templates`: title, logos, signatures) | No runtime references were found outside the schema index/migration. Incompatible with the brief (user-based, nullable activity, kind, revocation, code). Must be replaced, not extended.                         |
| Attendance               | `participant_activities.role` (`participant` \| `monitor`), `session_attendances` (per activity session, check-in/out), `participant_checkins` (reception, one per participant/day)                       | There is no single “attended this activity” predicate yet. Reception check-in is currently gated by gamification.                                                                                                 |
| Activities               | `activities.workload` (`doublePrecision`, **hours**, total for the activity), `activity_sessions` (start/end), `activities.category` (palette of types, non-null default `other`)                         | Workload is hours, not minutes; activity date comes from sessions. Activities without sessions have no date and no attendance.                                                                                    |
| Speakers                 | `speakers` separate from `users`; `speakers.participant_id` nullable; `speaker_activities` links speaker → activity                                                                                       | A speaker may not be a registered user. Certificates need a user, so only linked speakers can be issued for.                                                                                                      |
| Archive                  | `projects.is_archived` exists; `updateProject` accepts it; the UI button is disabled and does nothing; only registration checks it                                                                        | Archive gate must be made functional and enforced at issuing.                                                                                                                                                     |
| Permissions              | `packages/drizzle/permissions.ts`: owner + `event.manage`, `activities.manage`, `participants.view`, etc. Shared helper in `packages/api/lib/project-access.ts`                                           | Add `certificates.manage`; every organizer certificate route must use the shared helper.                                                                                                                          |
| Cache                    | Next 16 `cacheComponents`, `"use cache"`, `cacheTag` in `apps/web/lib/data.ts`; tag vocabulary in `packages/api/cache-tags.ts`; mutation→tag registry in `packages/api/cache-invalidation.ts`             | Public verification fits this model. A new `certificate-verification:<code>` tag is needed with invalidation on revoke/re-issue.                                                                                  |
| Notifications            | Registry-driven pipeline (`packages/api/notifications/`), per-event toggles, daily quota, QStash retries                                                                                                  | Add `certificate_available` and `certificate_minimum_not_met`; grouping by user/batch.                                                                                                                            |
| Storage                  | `packages/api/lib/storage.ts`: presigned PUT from the browser, public URLs, delete. No server-side put/get, no private objects                                                                            | Certificate PDFs must be private and written by the server. Artwork needs server-side re-encode.                                                                                                                  |
| Audit                    | `event_logs` append-only, typed union in `packages/drizzle/schema/event-log.ts`                                                                                                                           | Add certificate event types; no migration needed because `type` is `text`.                                                                                                                                        |
| Upload pipeline          | `badge-artwork` is passthrough (no re-encode); no `sharp` dependency                                                                                                                                      | The brief’s “re-encode on upload” is not possible today.                                                                                                                                                          |

---

## 2. Conflicts and gaps to resolve before coding

These are the things the brief assumes that the code does not currently provide. Each has a
recommended resolution; the blocking ones are repeated in section 11.

### 2.1 The legacy certificate/template tables are incompatible — blocking

`certificates` has a composite primary key `(token, participant_id, activity_id)`, a UUID token,
`activity_id NOT NULL`, and no kind/scope/revocation/code/snapshot columns. `templates` is a
separate, unused concept (logos/signatures). Extending them would mean rewriting most of the
table and would leave misleading names.

**Recommendation:** before the migration, verify both tables are empty (`SELECT count(*)`). Then
create new tables (`event_certificates`, `document_templates`, `document_template_versions`,
`certificate_exports`, `certificate_export_items`) and drop the legacy `certificates` and
`templates` tables in the same migration. If either has rows, stop and write a mapping script;
do not silently delete.

### 2.2 Activity workload is stored in hours, not minutes — blocking

`activities.workload` is `doublePrecision` and the seed describes it as `hours * sessionCount`.
The brief speaks in minutes and wants `computeParticipantWorkload` to return minutes.

**Recommendation:** keep the database in hours (no data migration), convert once inside the
workload module:
`minutes = Math.round(activity.workload * 60)`.
Fallback order if `workload` is null/zero: sum of the activity’s session durations. Document the
fallback in code and test it. The per-activity certificate workload is the activity’s total
declared workload, editable in the preview as the brief allows.

### 2.3 There is no “attended this activity” definition — blocking

Today attendance is `session_attendances`, one row per session. The brief requires one
definition used by workload, eligibility, preview and reception credit.

**Recommendation:** add exactly one helper, e.g.
`hasAttendedActivity(attendanceRows, activityId)`, defined as: at least one
`session_attendance` row for a session of that activity (no `left_at` requirement). Put it in
`packages/api/certificates/attendance.ts` (or a pure module if the rows are passed in) and make
every caller use it. Do not use `participant_activities.no_show` as the source of truth; it is a
manually released waitlist/oversight flag, not proof of presence.

Consequence to accept: a multi-session activity counts as attended with one session check-in.
If the organizer wants stricter rules (e.g. checkout required), that is a future setting.

### 2.4 Reception check-in currently requires gamification — blocking

`checkInParticipant` throws `GAMIFICATION_DISABLED` when the event’s gamification is off, and the
reception page shows “Gamificação desativada”. `participant_checkins` is documented as
“independent of points”, but the write path is not.

**Recommendation:** decouple presence from gamification: keep `participant_checkins` writes
always available to `reception.manage`, and only gate points/stickers on
`config.enabled`. Update `getReceptionSummary` and the page copy accordingly. Without this, the
fixed-mode reception credit depends on an optional feature being enabled.

### 2.5 Monitors are participants but cannot check in — design consequence

`updateSessionPresence` explicitly blocks check-in for `participant_activities.role = monitor`,
and monitors are not counted as participants. So monitor certificates cannot use attendance as
eligibility.

**Recommendation:** monitor eligibility = having a `monitor` assignment in the event (and, in
per-activity mode, in that activity). Suggested workload = sum of the declared workloads of
those activities; editable in the preview. State this in the UI so it is not confused with
participant attendance.

### 2.6 Speakers may not be linked to a user — blocking for speaker certificates

`speakers.participant_id` is nullable and speakers are often static cards. A certificate is
keyed by user, so an unlinked speaker has no holder to certify.

**Recommendation:** v1 only issues certificates for **linked** speakers
(`speakers.participant_id IS NOT NULL`). The preview lists unlinked speakers with an
“ineligible — link to a participant” state and a shortcut to the existing speaker linking
action. Do not invent a user or use the speaker’s display name as the certificate holder.
Also note that the brief says the name comes from the user profile; the speaker card name may
differ, so the preview must show the user name that will be printed.

### 2.7 Archive is stored but not enforced — blocking

`is_archived` exists, but only `submitAnswers` checks it. `updateProject` can set/unset it, and
the preferences button is disabled. Nothing prevents editing activities, forms or participants
after archive, despite the UI copy saying the event cannot change.

**Recommendation for v1:** make the archive button call a dedicated `setProjectArchived`
mutation (audited), and enforce the archive gate on **certificate issuing** only. Make the UI
copy truthful (“o evento fica apto à emissão de certificados”; not “nenhuma alteração”). If the
owner wants a full freeze, that is a separate cross-cutting issue (every mutation needs a guard)
and should be scheduled explicitly.

### 2.8 Users can already edit their name globally — decision needed

`updateUser` and the account settings form let any user change `user.name` at any time.
`submitAnswers` also writes `input.name` at registration. The brief’s optional per-event
“participants may edit their name before issuing” setting therefore already exists in a broader
form.

**Recommendation:** do not add a second name-edit mechanism. Keep the global name edit (it is an
account feature), snapshot the name at issue, and replace the optional setting with a
“review your name” notice on “My certificates” and the availability email. If the owner truly
wants to block name edits after the event is archived, gate `updateUser` on archived events
where the user has a certificate — but that is a product decision, not an implementation detail.

### 2.9 `/validar` collides with the event slug namespace — blocking

The app has a root dynamic segment `app/(event)/[eventUrl]`. A static `/validar` route will win
over `[eventUrl]` in Next, but `projects.url` is user-chosen and `RESERVED_URLS` in
`packages/api/routers/projects.ts` currently lists only `account`, `api`, `auth`, `dashboard`,
`dev`. An event could be created with the slug `validar`.

**Recommendation:** add `validar` (and `certificados` if we use that route) to `RESERVED_URLS`
before shipping. Add a test next to the existing project URL tests.

### 2.10 Server rendering does not exist — blocking

The only PDF generation path today is the browser (`apps/web/lib/badges/client.ts`). The API
router only supplies batch data. The brief requires a pure server function and server-side cache.

**Recommendation:** add a pure renderer to the shared package and a server orchestration layer.
Keep `@libpdf/core` behind the existing adapter boundary. Do not call the browser client from
the server.

### 2.11 Font loading is browser-centric — blocking

`packages/document-editor/fonts.ts` resolves TTF files from gwfh/fonts.gstatic.com and is used with a
same-origin proxy. The server renderer needs the same bytes, including `latin-ext` for
Portuguese accents and Poppins weights. `packages/fonts` only has catalog metadata.

**Recommendation:** move `FontLoader`, `resolveFontWeight`, `collectFontKeys` and the fetchers to
`packages/fonts/loader.ts` (exported as `@verific/fonts/loader`). Browser uses the proxied
fetcher; server uses the static fetcher with an in-memory cache. Add a first-use test that the
chosen family/weight covers `ã`, `õ`, `ç`, `á`, `â`, `ê`, `ª`, and long names. Consider
self-hosting later per `docs/font-self-hosting.md`; not required for v1.

### 2.12 Artwork re-encode is not possible today — blocking for the stated output

`badge-artwork` is passthrough, and there is no `sharp` dependency. Certificate art can be
several MB and is embedded into every lazily rendered PDF.

**Recommendation:** add `sharp` to `@verific/api` (Node runtime only). For certificate art,
upload through a server route or a post-upload job that:

1. validates MIME/size,
2. rotates by EXIF, strips metadata,
3. fits within A4 landscape at 300 dpi (`3508 × 2480`),
4. re-encodes to JPEG for gradient backgrounds (keep PNG only when alpha is essential),
5. stores the derivative and deletes the original after success.
   The editor can still show the original locally, but the saved template points at the derivative.

### 2.13 There is no application rate limiter — blocking for verification

Only better-auth has rate rules (`packages/auth/auth.config.ts`). There is no generic limiter.

**Recommendation for v1:** add a small Postgres-backed limiter (`verification_rate_limits`:
key, window_start, count) or an in-memory per-instance limiter if the owner accepts best-effort.
Postgres is more correct across serverless instances and is one indexed upsert per lookup.
Document that it is basic, and leave Upstash Redis as a later upgrade. Never reveal whether a
near-match exists; throttled and malformed requests get the same neutral response.

### 2.14 Storage has no private objects or server writes — blocking for PDF cache

`storage` only builds presigned PUTs for browser uploads, returns public URLs, and deletes. PDFs
must not be public, and the server must write them.

**Recommendation:** extend `packages/api/lib/storage.ts` with:

- `putObject(key, bytes, contentType, cacheControl)`,
- `getObjectStream(key)`,
- `createPresignedGet(key, expiresIn)`,
- a `certificate-pdf`/`certificate-artwork` purpose set.
  Keep the public image purposes unchanged. Add a bucket policy note: `certificates/*` private.

### 2.15 The QR payload guard rejects verification URLs — blocking

`packages/document-editor/qr-payload.ts` asserts the payload matches `/profile/<id>` and rejects UUIDs and
emails. A certificate QR encodes `/validar/<code>`, so it will throw.

**Recommendation:** generalize the guard to allow exactly two public shapes: the existing profile
path and `/validar/<normalized-code>`, still rejecting UUIDs, emails and auth tokens. Add tests
for both and for malicious payloads.

### 2.16 Template versioning is required for stable re-renders — design decision

The brief says a certificate stores the template id and version, and the PDF cache key includes
the version. If only the mutable template row exists, editing the layout after issuing changes
how an old certificate re-renders after cache eviction.

**Recommendation:** add `document_template_versions` (template id + version + immutable layout
snapshot). Autosave updates the draft; “mark ready” creates a version and increments
`document_templates.version`. Certificates store `template_id` and `template_version`; the
renderer loads that version. This also avoids version explosion from debounced autosave.

### 2.17 Public `getProject` returns the whole row — minor privacy issue

`getProject` is public and returns the entire project row. Adding certificate settings there
would expose organizer-only settings (e.g. public-field allowlist, name-masking mode). They are
not secrets, but they are unnecessary.

**Recommendation:** keep certificate settings out of the public projection, or explicitly strip
them in `getProject`. The verification page should use a dedicated public query that only
returns the fields the page displays.

### 2.18 The brief’s issue order puts schema after the editor — conflict

The brief suggests “template editor refactor” (7) before “schema and migrations” (9), but the
editor additions (autosave, ready flag, verification element, template identity) need the
generic template table/version model. The pure refactor can happen first, but the persistence
change cannot wait until after the editor features.

**Recommendation:** split phase 2 into:

- 2a pure package refactor (no DB);
- 2b generic template table + version table + API adapter (badges still work);
- 2c editor features on top.
  This keeps badges behavior-neutral while unblocking the certificates editor.

### 2.19 Per-activity date requires sessions — gap

Activities have no date column; dates come from `activity_sessions`. An activity with no sessions
has no activity date and no attendance records.

**Recommendation:** per-activity certificates require at least one session. The preview marks
activities without sessions as ineligible for per-activity issuing (or asks the organizer to add
a session). The snapshot stores the session range derived from the activity’s sessions, using the
same pt-BR date formatter as the event range.

### 2.20 Notifications are participant-keyed; certificates are user-keyed — design decision

The notification pipeline’s refs are centered on `participantId`; certificate delivery should be
one email per user per issuing action listing all their certificates. A user can have multiple
participants across events, and a certificate is per event/user.

**Recommendation:** add `issuance_batch_id` to certificates and key
`certificate_available` by `(projectId, userId, issuanceBatchId)`. The registry’s `buildProps`
queries all non-revoked certificates in that batch for that user. This avoids one email per
certificate and works with the existing idempotency/retry pipeline.

### 2.21 Participant profile workload will disagree with certificate workload — visible inconsistency

`getParticipant` currently sums `participantOnActivity.activity.workload` for all enrollments,
regardless of attendance. The certificate workload is attendance-based and adds reception
credit.

**Recommendation:** either update the profile to use the same `computeParticipantWorkload` (and
label it “carga horária certificável”), or label the current profile number as “carga horária
inscrita”. Do not show two different numbers with the same label. This is a small UI change but
important for trust.

### 2.22 Article handling in starter text — product decision

Portuguese articles make a generic institution placeholder awkward (“O Instituto…”, “A
Universidade…”). The brief already suggests keeping the intro as editable plain text.

**Recommendation:** add an `institutionArticle` field (`"O" | "A" | ""`) to certificate settings,
defaulting to `"O"`, and generate starter text with it. If the institution is empty, fall back to
a neutral “Certificamos que” sentence. The organizer can always edit the text. Do not infer
gender or article from the institution name.

---

## 3. Target data model

All new tables use `uuid` primary keys and the existing `instant` helper for timestamps.

### 3.1 Event certificate settings

Add `projects.certificate_settings jsonb` validated by a versioned Zod schema (same pattern as
`projects.gamification`). Draft shape:

```ts
{
  version: 1,
  issuer: {
    institution: string,          // "Instituto de Computação da Universidade Federal de Alagoas (UFAL)"
    institutionArticle: "O" | "A" | "",
    edition: string | null,       // "8ª"
    acronym: string | null,       // "Secomp"
    modality: "presencial" | "online" | "hibrido",
  },
  reception: {
    mode: "fixed" | "periods",
    fixedMinutesPerDay: number,   // default 0 until configured
    periods: Array<{
      id: string,
      label: "morning" | "afternoon" | "night",
      start: "HH:mm",
      end: "HH:mm",
      minutes: number,
    }>,
  },
  minimumWorkload: {
    enabled: false,
    minutes: 0,
    notify: true,                 // "minimum not met" email
  },
  publicPage: {
    nameMode: "full" | "masked",
    allowedFormFieldKeys: string[], // default []
  },
  allowNameEdit: false,           // see 2.8; likely unused in v1
  speakerMode: "aggregate" | "per_activity",
  monitorMode: "aggregate" | "per_activity",
  perActivityParticipantActivityIds: string[], // default []
  roleMap: Record<ActivityCategory, {
    role: string,                 // "palestrante" | "integrante" | "ministrante" ...
    gender: "m" | "f",            // drives do_da/no_na/realizado
  }>,
  notifications: {
    sendAvailable: true,
    sendMinimumNotMet: true,
  },
}
```

Validation rules:

- `mode = "periods"` requires non-overlapping periods, valid `HH:mm`, `start < end`, and at
  least one period.
- `minimumWorkload.enabled` requires `minutes > 0`.
- `allowedFormFieldKeys` must reference active event form fields at save time.
- For `speakerMode`/`monitorMode = "per_activity"`, the preview enforces per-person/per-activity
  uniqueness.

Where to put it: `packages/drizzle/certificate-settings.ts` (pure Zod + defaults + labels),
exported from `@verific/drizzle`. Add `certificateSettings: jsonb` to `project`.

### 3.2 Templates and template versions

New tables in `packages/drizzle/schema/document-template.ts`:

`document_templates`

- `id uuid pk`
- `project_id uuid not null` (cascade)
- `kind` enum: `badge`, `certificate_participant`, `certificate_monitor`, `certificate_speaker`
- `scope` enum: `event`, `activity`
- `name text not null`
- `layout jsonb not null` (draft; validated by `documentTemplateSchema`)
- `version integer not null default 1`
- `ready boolean not null default false`
- `created_by_user_id`, `created_at`, `updated_at`
- unique `(project_id, kind, scope)`; badge always `scope = event`

`document_template_versions`

- `template_id uuid not null`
- `version integer not null`
- `layout jsonb not null`
- `created_by_user_id`, `created_at`
- primary key `(template_id, version)`

`badge_layouts` is migrated into `document_templates(kind='badge', scope='event')` and then
dropped (or kept read-only for one deploy). The `layout` JSON is upgraded by a migration function
that maps the old badge layout to the generic layout with `kind: "badge"`.

### 3.3 Generic layout schema

New `packages/templates/schema.ts` (see 4.1). Page dimensions are in mm, element rects are
**page-relative fractions** (`x`, `y`, `w`, `h` from 0 to 1), font sizes in points. This matches
the brief and keeps preview and PDF aligned. The renderer converts to points once at draw time.

Element union:

- `text`: static rich text with placeholders and `**bold**`; `anchor: "top" | "bottom"`,
  `align`, `font`, `fontSizePt`, `minFontSizePt`, `lineHeight`, `color`, `maxLines`,
  `shrinkToFit`.
- `dynamic_field`: `field` from the typed catalog; same text styling.
- `qr`: `source: "verification_url"` (certificates) or `"profile_url"` (badges); `quietModules`.
- `verification_code`: `format: "grouped"`; same text styling.
- `image`: `assetKey`/`url`; optional `fit: "contain" | "cover"`.
- `verification`: composite element with `message` (placeholders), `showQr`, `showCode`,
  `layout: "stacked" | "inline"`, `qrSizeMm`, `gapMm`; its own rect defines the whole block.
  `showQr` defaults true, `qrSizeMm` >= 15, message >= 7 pt.

Badge-only fields (`freeArea`, `page.marginMm`, `gutterMm`, `bleedMm`, crop marks, manual grid,
calibration, sheet imposition) stay in the badge print layer, not in the shared certificate
schema. The editor can keep a `badgePrint` section keyed by `kind === "badge"`.

### 3.4 Certificates

`event_certificates` in `packages/drizzle/schema/event-certificate.ts`:

- `id uuid pk`
- `project_id uuid not null` (cascade)
- `user_id uuid not null` (cascade; no participant FK — certificates must survive participant removal)
- `participant_id uuid null` (set null; convenience for joins)
- `kind` enum: `participant`, `monitor`, `speaker`
- `scope` enum: `event`, `activity`
- `activity_id uuid null` (set null; snapshot keeps title)
- `template_id uuid not null` (restrict)
- `template_version integer not null`
- `snapshot jsonb not null`:
    ```ts
    {
      holderName: string,
      workloadMinutes: number,
      roleLabel: string,
      formFields: Record<string, { label: string; value: string }>,
      activities: Array<{
        id: string,
        title: string,
        type: string,
        dateStart: string,   // ISO
        dateEnd: string,     // ISO
        durationMinutes: number,
      }>,
      event: { name: string, startDate, endDate, institution, edition, acronym, modality },
      overrides: { activityTitle?: string, rolePhrase?: string, workloadMinutes?: number },
    }
    ```
- `code text not null unique`
- `issued_at timestamptz not null default now()`
- `issued_by_user_id uuid null`
- `issuance_batch_id uuid not null`
- `revoked_at timestamptz null`
- `revoked_reason text null`
- `superseded_by_certificate_id uuid null` (self FK, set null)
- `pdf_key text null`
- `pdf_rendered_at timestamptz null`
- `created_at`, `updated_at`

Indexes:

- unique partial index on `(project_id, user_id, kind, scope, coalesce(activity_id, zero_uuid))`
  **where `revoked_at is null`** — gives idempotent issuing and allows a new row after re-issue.
  Drizzle 0.45 supports `.where(sql\`...\`)`; if the `coalesce`in an index is awkward, store a
  generated/derived`activity_key text not null default ''`and index that instead. Prefer the
  coalesce index if drizzle-kit generates it cleanly; otherwise add the`activity_key` column.
- index on `(project_id, user_id, issued_at desc)` for “my certificates”.
- index on `(issuance_batch_id)`.
- index on `(code)` (unique already creates one).

### 3.5 Certificate exports

`certificate_exports`

- `id uuid pk`, `project_id`, `created_by_user_id`
- `status`: `queued | rendering | bundling | ready | failed | expired`
- `filter jsonb` (kind, scope, activityId, search)
- `total integer`, `rendered integer`, `failed integer`
- `zip_key text null`, `error text null`
- `expires_at timestamptz null`, `created_at`, `updated_at`

`certificate_export_items`

- `export_id`, `certificate_id`, `status`: `pending | rendering | done | failed`, `error`
- primary key `(export_id, certificate_id)`, index `(export_id, status)`

### 3.6 Reception source

Add to `participant_checkins`:

- `source text not null default 'manual'` — values `manual | derived` (text, no enum migration).
- optional `derived_reason text`.

The unique `(participant_id, day)` already gives idempotency.

### 3.7 Notifications

Add to `NOTIFICATION_TYPE_KEYS` and registry:

- `certificate_available` — participant, transactional, event scope, default on.
  Refs: `projectId`, `userId`, `issuanceBatchId`.
  Props: all non-revoked certificates in the batch for that user, grouped by event; the link points
  to `/certificados`. No attachments.
- `certificate_minimum_not_met` — participant, transactional, event scope, default on (subject to
  `minimumWorkload.notify`).
  Refs: `projectId`, `userId`, `issuanceBatchId`.
  Neutral wording; no workload/attendance details beyond “não atingiu a carga horária mínima”.

Add email templates under `packages/api/notifications/emails/` and preview files under
`emails/previews/`. The registry test requires `templateVersion`, `previewProps`, etc.

### 3.8 Cache tags

Add to `packages/api/cache-tags.ts`:

- `certificateVerificationTag(code)` → `certificate-verification:<normalized-code>`.
- optional `projectCertificatesTag(projectId)` if a public event page ever lists certificate
  availability.

Add mutation rules in `packages/api/cache-invalidation.ts` for `revokeCertificate`,
`reissueCertificate` (and any bulk revoke) to revalidate the code tags of affected certificates.
The public verification data function uses `"use cache"`, `cacheTag(...)`, and a short
`cacheLife` (e.g. stale 60s, revalidate 300s, expire 1h).

---

## 4. Pure domain modules and renderer

### 4.1 Package layout

Create `packages/templates/` (or rename `packages/document-editor` and keep a compatibility re-export).
Recommended incremental approach:

- `packages/templates/schema.ts` — generic template/element schemas, field catalog, defaults.
- `packages/templates/units.ts` — mm/pt/page-relative conversions.
- `packages/templates/geometry.ts` — rect helpers, anchoring, overlap/clamp.
- `packages/templates/text-fit.ts` — reuse/adapt `packages/document-editor/text-fit.ts`; add `anchor`.
- `packages/templates/rich-text.ts` — `**bold**` parser, whitespace collapse, placeholder
  tokenization (`{{name}}`), and run splitting.
- `packages/templates/pt-br.ts` — date range, workload, activity list, gender helpers.
- `packages/templates/placeholders.ts` — typed catalog per kind/scope and resolver.
- `packages/templates/starter-text.ts` — SECOMP 26 starter bodies from event settings.
- `packages/templates/verification-code.ts` — alphabet, generate, normalize, group.
- `packages/templates/qr-payload.ts` — generalized public URL guard.
- `packages/templates/display-list.ts` — template + data + fonts → primitives.
- `packages/templates/pdf-writer.ts` — primitives → PDF bytes; page size, title, links, fonts.
- `packages/templates/fonts.ts` — re-export or move to `@verific/fonts/loader`.
- `packages/document-editor/` — keep badge-specific `sheet.ts`, `imposition.ts`, print calibration,
  and re-export the shared modules during the transition. Remove after badges are rewired.

`@verific/fonts/loader.ts` gets `FontLoader`, `createMemoryFontStore`,
`createStaticTtfFetcher`, `resolveFontWeight`, `collectFontKeys`. Browser keeps
`createProxiedTtfFetcher("/api/badge-fonts/file")`.

### 4.2 Rendering contract

The single pure function required by the brief:

```ts
export interface RenderCertificateInput {
	template: DocumentTemplate; // validated layout
	data: CertificateRenderData; // resolved placeholders + catalog values
	artwork: { bytes: Uint8Array; mime: "png" | "jpeg" } | null;
	fonts: Map<string, Uint8Array>; // family@weight → TTF bytes
	appUrl: string; // for links, never hardcoded
}

export async function renderCertificatePdf(
	input: RenderCertificateInput,
): Promise<Uint8Array>;
```

It must:

- build one display list from the template + data (same code as the editor preview);
- draw the background art first, then elements;
- draw real selectable text with subset-embedded fonts;
- draw the QR as dark modules on a light tile with a quiet zone;
- add link annotations for the QR rect and the printed verification URL;
- set the PDF title;
- never read from the database, storage, env, or the request.

The orchestration layer (`packages/api/certificates/pdf.ts`) loads rows, art and fonts and calls
this function.

### 4.3 Editor preview parity

The editor must consume the same display list builder as the renderer. The font bytes used for
measurement must be the same bytes embedded in the PDF. Do not use DOM `measureText`.

### 4.4 pt-BR formatters

Required outputs from the brief:

- same month: `dos dias 26 a 30 de outubro de 2026`
- across months: `de 28 de outubro a 2 de novembro de 2026`
- single day: `no dia 26 de outubro de 2026`
- workload: `40 horas`, `1 hora`, `40 horas e 30 minutos`, `45 minutos`, `1 hora e 30 minutos`
- activity list: `A, B e C`, fallback `5 atividades` when too long for the block
- gender helpers: `do`/`da`, `no`/`na`, `realizado`/`realizada`
- collapse repeated spaces and trim names in both template text and dynamic values.

Tests must pin timezone behavior and month boundaries. Use `eventTimeZone(event)` (currently
`America/Sao_Paulo`).

### 4.5 Reference fixtures

Edu should add the two SECOMP 26 mockups (PNG, 1684×1190) to
`packages/templates/fixtures/secomp26/` with a README describing expected text and layout.
The sample-render test can compare dimensions, text extraction (if available), and manual visual
review; do not make CI depend on missing binary assets. Add a small synthetic fixture for CI
(a generated background with the same aspect ratio) so render tests run without the mockups.

---

## 5. Routes and UI map

### 5.1 Organizer

Dashboard:

- `/dashboard/certificates` — overview: templates by kind, readiness, issuing status, exports.
- `/dashboard/certificates/templates/[kind]` — generic template editor (event scope).
- `/dashboard/certificates/issue` — preview table, filters (kind, scope, activity), overrides,
  issue button, pre-flight overflow flags.
- `/dashboard/certificates/exports/[exportId]` — ZIP progress and download.
- `/dashboard/settings/certificates` — event certificate settings (issuer, reception, minimum,
  public page, modes, role map, notifications).
- `/dashboard/settings/preferences` — make archive button functional.
- `/dashboard/badges` — keep as a badge-specific route; reuse the generic editor with the badge
  print layer.

The dashboard nav (`apps/web/app/dashboard/layout.tsx`) gets a “Certificados” link gated by
`certificates.manage`. Settings sidebar (`apps/web/app/dashboard/settings/layout.tsx`) gets a
“Certificados” link.

### 5.2 Participant

- `/certificados` — dedicated page (outside `/account`, which is for organizers), listing
  certificates across events, grouped by event, event-wide first, per-activity nested. Download
  links and verification links.
- Notification email links to `/certificados/<eventUrl>`, which resolves the event on the server
  (slug → id) and opens it with the issuance tab. `/certificados` alone lists every event.

### 5.3 Public

- `/validar` — manual code entry.
- `/validar/[code]` — result page (valid / revoked / superseded with link).
- Add `validar` to `RESERVED_URLS`.

### 5.4 API endpoints / tRPC

Organizer (`certificates.manage`):

- `getCertificateTemplates`, `getCertificateTemplate`, `saveCertificateTemplate` (draft),
  `publishCertificateTemplate` (ready/version), `duplicateCertificateTemplate`,
  `getCertificateFieldCatalog`, `renderCertificateSample`.
- `getCertificateIssuancePreview`, `issueCertificates`, `reissueCertificate`,
  `revokeCertificate`, `listCertificates`, `getCertificateExport`, `startCertificateExport`,
  `exportCertificatesCsv`.
- `getCertificateSettings`, `updateCertificateSettings`.

Participant:

- `getMyCertificates`.

Public:

- `getPublicCertificateByCode` (used by the cached data function; not a raw public tRPC path that
  bypasses the app cache).

HTTP:

- `GET /api/certificates/[id]/pdf` — auth, ownership/organizer, revoked check, stream/cache.
- `GET /api/certificates/sample` — organizer sample render (or keep as tRPC mutation returning
  bytes).
- `POST /api/jobs/certificate-render` — QStash worker for one certificate.
- `POST /api/jobs/certificate-export` — QStash worker for ZIP bundling.
- `GET /api/certificates/exports/[id]/download` — signed/streamed ZIP.

Every organizer handler calls `requireProjectPermission(projectId, userId, "certificates.manage")`
(or `requireProjectAccess` for read-only views if we split permissions later).

---

## 6. Migrations

Current latest migration is `0019_inclusive_event_end.sql`. Generate with
`pnpm db:generate`, review the SQL, and keep the custom guards below.

1. `0020_certificate_settings.sql`
    - `ALTER TABLE projects ADD COLUMN certificate_settings jsonb;`
    - no backfill; defaults are applied by the Zod parser.

2. `0021_document_templates.sql`
    - create `document_templates`, `document_template_versions`,
      `document_template_kind`/`scope` enums (or text + check, matching repo style; the repo uses
      `pgEnum` for stable enums).
    - copy `badge_layouts` rows into `document_templates` with `kind='badge'`, `scope='event'`,
      `version=1`, `ready=true`, and a version row.
    - drop `badge_layouts` only after the app has been deployed reading the new table twice, or
      keep it for one release and dual-write. Recommended: two releases.
    - custom guard: abort if a project has more than one badge layout (it cannot, due to unique
      index, but assert).

3. `0022_event_certificates.sql`
    - **guard**: `DO $$ BEGIN IF EXISTS (SELECT 1 FROM certificates) OR EXISTS (SELECT 1 FROM
      templates) THEN RAISE EXCEPTION 'Legacy certificate/template rows exist; migrate manually
      before dropping.'; END IF; END $$;`
    - drop `certificates` then `templates` (order matters for FKs).
    - create `event_certificates`, `certificate_exports`, `certificate_export_items`, enums.
    - add `participant_checkins.source` with default `'manual'`.
    - create indexes, including the partial unique index for active certificates.

4. `0023_verification_rate_limits.sql` (if using the DB limiter)
    - create `verification_rate_limits` with `(key, window_start)` primary key, `count`, index on
      `window_start`.

5. `0024_certificate_audit_types.sql`
    - none; `event_logs.type` is `text`. Only TypeScript union changes.

After migrating:

- `pnpm db:seed` must still build (the seed does not yet create certificates; add a
  `certificates` seed profile later if useful).
- Run `pnpm db:migrate` on a fresh database and on a copy of the seeded database.
- Run `pnpm db:generate` again and confirm no schema drift.

---

## 7. Phased execution plan (issue order)

The brief’s order is mostly kept. The only reordering is 2a/2b/2c (see 2.18): the generic
template persistence must land before the certificate editor features, while the pure refactor
can still be behavior-neutral first.

### Issue 0 — Spike and safety checks (0.5–1 day)

Goal: de-risk the renderer before writing product code.

Files:

- `packages/document-editor/spike/certificate-spike.ts` (new; not shipped).
- `packages/templates/fixtures/secomp26/` (Edu adds the two PNGs).

Verify:

- `page.addLinkAnnotation` works with the pinned `@libpdf/core@0.5.2`.
- Poppins 300/400/700 static TTF embeds; `ã`, `õ`, `ç`, `ª`, long names render.
- `sharp` installs/runs on the deployment target (Node runtime, not Edge).
- `SELECT count(*)` on legacy `certificates` and `templates` (decide 2.1).
- Render one A4 landscape page with art + text + QR links.

Tests: throwaway script only; add the findings to this doc.

### Issue 1 — Permissions and route namespace (0.5 day)

Goal: no certificate route ships without the shared access helper; `/validar` is reserved.

Files:

- `packages/drizzle/permissions.ts` — add `certificates.manage`, label/description, admin default.
- `packages/api/lib/project-access.ts` — no new helper needed; reuse
  `requireProjectPermission`. Add tests if a convenience wrapper is added.
- `packages/api/routers/projects.ts` — add `validar` (and any new static routes) to
  `RESERVED_URLS`.
- `apps/web/app/dashboard/layout.tsx` — nav link.
- `apps/web/app/dashboard/settings/layout.tsx` — settings link.
- `packages/api/routers/certificates.ts` (new skeleton) — all organizer procedures use
  `requireProjectPermission(..., "certificates.manage")`.

Tests:

- `packages/api/routers/certificates.authz.test.ts` — owner/admin/staff/stranger matrix.
- `packages/api/routers/projects.url.test.ts` — `validar` rejected.
- `packages/api/lib/project-access.test.ts` — existing coverage still passes.

Done when: a staff member without `certificates.manage` cannot hit any certificate mutation;
owner/admin can; `/validar` cannot be used as an event slug.

### Issue 2 — Name normalization (1–2 days)

Goal: the name that ends up on certificates is consistently cased.

Files:

- `packages/drizzle/normalize-name.ts` (new, pure) — `normalizeDisplayName`, `isAllUpper`,
  `isAllLower`, particle list, apostrophes, roman numerals.
- `packages/drizzle/index.ts` (or package export) — export it.
- `packages/auth/auth.config.ts` — `user.create.before` normalizes `userData.name` (Google
  sign-in/first sign-up).
- `packages/api/routers/forms.ts` — `submitAnswers` normalizes `input.name` before the conditional
  `UPDATE`.
- `packages/api/routers/users.ts` — optionally normalize `updateUser`; recommended for
  consistency (see 2.8).
- `packages/api/scripts/normalize-user-names.ts` (new) — dry-run by default, `--apply`,
  `--prod` to target `PRODUCTION_DATABASE_URL`, prints old → new, idempotent.
- `packages/api/package.json` — add `"normalize:user-names": "tsx ./scripts/normalize-user-names.ts"`.

Tests:

- `packages/drizzle/normalize-name.test.ts` — `"JOAO DA SILVA"` → `"Joao da Silva"`,
  `"maria d'ávila"` → `"Maria d'Ávila"`, `"ANA PAULA DE SOUZA III"` →
  `"Ana Paula de Souza III"`, `"João da Silva"` unchanged, `"MC"`/`"II"` handling, empty/single
  token, multiple spaces.
- `packages/api/routers/forms.*.test.ts` — registration writes the normalized name and still
  detects `nameChanged` correctly.
- Script test (dry-run output) if the repo has a script-test pattern; otherwise manual runbook.

Done when: dry-run reports only all-upper/all-lower names (or names dominated by uppercase);
re-running is a no-op; Google sign-up and registration both normalize.

### Issue 3 — Functional archive + certificate gate (1–2 days)

Goal: certificates can only be issued for archived events, with a safe dev bypass.

Files:

- `packages/api/routers/projects.ts` — `setProjectArchived({ id, archived })`, permission
  `event.manage`, audit log, returns updated state. Keep `isArchived` out of the generic
  `updateProject` schema or guard it there.
- `apps/web/app/dashboard/settings/preferences/form.tsx` — wire the button, confirmation,
  optimistic state, toast, revert action.
- `packages/env/index.ts` — `CERTIFICATES_ARCHIVE_GATE` (default `"on"`) or
  `CERTIFICATES_ALLOW_UNARCHIVED` (default `"false"`).
- `turbo.json` — add the env var to the build task.
- `packages/api/certificates/archive.ts` (new) — `assertCertificateArchiveGate(project)`.
  In production it always requires archived; in dev/test the env flag may bypass. If the env
  tries to disable it in production, log a loud error and ignore the bypass.
- `packages/api/routers/certificates.ts` — call the gate in `issueCertificates`,
  `reissueCertificate`, and any per-activity issue path.

Tests:

- `packages/api/certificates/archive.test.ts` — archived passes; unarchived fails in production
  even with the env flag; unarchived passes in dev with the flag; mutation audit row written.
- UI test for the button state if the preferences form has tests; otherwise manual.

Done when: the archive button works and reverses; issuing is blocked with a clear message;
production cannot be bypassed by env.

### Issue 4 — Workload and attendance (2–3 days)

Goal: one function returns the breakdown, reception credit and total used by preview and issue.

Files:

- `packages/api/certificates/attendance.ts` (new) — the single `hasAttendedActivity` predicate,
  day/period bucketing helpers.
- `packages/api/certificates/workload.ts` (new) — `computeParticipantWorkload({ eventId, userId })`.
  Returns:
    ```ts
    {
      activities: Array<{ activityId, name, category, minutes, source: "attended" | "monitor" | "speaker", sessionIds }>,
      reception: Array<{ day, minutes, reason: "checkin" | "attendance" | "period", periodId? }>,
      totalMinutes: number,
      minimumWorkload: { enabled, minutes, met },
    }
    ```
- `packages/drizzle/schema/gamification.ts` — `participantCheckins.source`.
- Migration: add `source` (section 6.3).
- `packages/api/routers/participants.ts` — use the same function for “carga horária” or label it
  as enrollment-based (2.21).

Rules:

- activity minutes = `Math.round(activity.workload * 60)` or session-duration fallback;
- count an activity once per user, even with multiple sessions;
- fixed reception mode: each event day gets `fixedMinutesPerDay` if the user has a reception
  check-in **or** attended an activity whose session starts that day;
- period mode: each period gets its minutes if the user has a check-in inside the period **or**
  attended an activity whose session overlaps the period on that day;
- reception credit applies to the event-wide participant certificate only (see 11.1);
- total = activities + reception;
- minimum workload only applies to the event-wide participant certificate.

Tests (`packages/api/certificates/workload.test.ts`):

- attended activity without reception still gets daily credit (the bug being fixed);
- reception without activity still gets credit;
- neither gets no credit;
- multi-day event, one check-in per day;
- activity spanning a day boundary counts once by start day in fixed mode;
- period mode: morning/afternoon/night, overlap on boundaries, no double credit;
- activity with null workload falls back to session duration;
- monitor assignment and speaker link are counted for their kinds, not as participant attendance;
- minimum workload enabled/disabled;
- timezone edge around midnight.

Done when: the preview table and the issued snapshot call this one function; no other module
recomputes hours.

### Issue 5 — Reception backfill script (0.5–1 day)

Goal: repair last week’s event if the organization needs stored reception rows.

Files:

- `packages/api/scripts/backfill-reception-credit.ts` (new).
- `packages/api/package.json` — script entry.

Behavior:

- args: `--event-id <uuid>`, `--apply` (default dry-run), optional `--day`.
- computes, per user/day, whether attendance exists but no `participant_checkins` row;
- dry-run prints a table: day, user name, activity/attendance evidence, action;
- `--apply` inserts missing rows with `source='derived'`, `checked_in_at` = first attendance of
  that day (or 23:59 of the day), `checked_in_by_user_id = null`;
- idempotent via the existing unique index; re-running prints “already present”;
- records a `certificate.backfill_run` event log? Scripts may not have an actor; log to console
  and optionally insert an event log with `actorUserId = null`, metadata `{ day, inserted }`.

Tests:

- pure planning function test (`planReceptionBackfill`) with fixtures;
- dry-run output test if the repo has CLI test patterns; otherwise a unit test for the planner.

Done when: running without `--apply` changes nothing; running twice inserts once; the printed
counts match the preview table.

### Issue 6 — Period mode + certificate settings UI (2 days)

Goal: organizer can configure reception periods, minimum workload, issuer, public page and
per-activity modes.

Files:

- `packages/drizzle/certificate-settings.ts` (new) — Zod schema, defaults, overlap validation,
  label maps, role map defaults.
- `packages/drizzle/schema/project.ts` — `certificateSettings` jsonb.
- Migration 0020.
- `packages/api/routers/certificates.ts` — `getCertificateSettings`,
  `updateCertificateSettings` (validate, audit, cache invalidation if public settings leak).
- `apps/web/app/dashboard/settings/certificates/page.tsx` + `content.tsx` + `form.tsx` (new).
- `apps/web/app/dashboard/settings/layout.tsx` — link.
- `apps/web/components/settings/` — reuse the settings card/form patterns; add a period editor
  with overlap validation and a workload preview.

Tests:

- schema: overlapping periods rejected; `start >= end` rejected; empty periods rejected when
  mode is periods; defaults applied; role map fallback.
- router: permission, audit, invalid config rejected.
- UI: period editor validation (if component tests exist).

Done when: fixed and period modes both produce the same total from `computeParticipantWorkload`;
settings persist and survive reload.

### Issue 7 — Pure template refactor (behavior-neutral, 3–4 days)

Goal: rename/move badge code to generic document vocabulary without changing badge output.

Files:

- `packages/templates/` — move/rename `schema.ts`, `units.ts`, `coords.ts`, `text-fit.ts`,
  `display-list.ts`, `pdf-writer.ts`, `qr-payload.ts`, `fonts.ts`; keep `sheet.ts`,
  `imposition.ts`, `snapping.ts`, `batch.ts` badge-only in `packages/document-editor/`.
- `packages/document-editor/index.ts` — re-export shared modules for compatibility.
- `packages/api/routers/badges.ts` — import from the new paths; no behavior change.
- `apps/web/lib/badges/client.ts` — import from the new paths; no behavior change.
- `apps/web/app/dashboard/badges/*` — move shared editor files to
  `apps/web/components/templates/*`; keep badge print panel in the badge route.
- `packages/templates/fonts.ts` — move `FontLoader` to `@verific/fonts/loader` and re-export.

Tests:

- Move the existing `packages/document-editor/*.test.ts` to the new package or keep them importing the
  compatibility layer.
- Add a golden test that a known badge layout + fixture fonts produces the same display list and
  same page count/bytes as before (byte equality if deterministic; otherwise primitive equality).
- Run the full `@verific/document-editor` and `apps/web` test suites.

Done when: badges render identically; no user-visible change; all imports compile.

### Issue 8 — Generic template persistence (2 days)

Goal: templates are stored by kind/scope, with versions and a ready flag; badges still work.

Files:

- `packages/drizzle/schema/document-template.ts` (new).
- Migration 0021 + `badge_layouts` copy.
- `packages/api/routers/templates.ts` (new) — `getTemplate`, `saveTemplate` (draft),
  `publishTemplate` (version), `duplicateTemplate`, `getTemplateFieldOptions`.
- `packages/api/routers/badges.ts` — keep `getBadgeBatch`/print endpoints; delegate layout reads
  to `templates`.
- `apps/web/components/templates/content.tsx` — load by kind/scope.
- `apps/web/app/dashboard/badges/page.tsx` — pass `kind="badge"`, `scope="event"`.

Tests:

- migration: badges copied; version row created; colors/items preserved.
- API: save draft does not bump version; publish bumps version and creates a version row;
  duplicate copies background/layout; permission checks.
- UI: badge editor still loads/saves/prints.

Done when: the badge route works from the new table; the old table can be dropped after one
release.

### Issue 9 — Editor features for certificates (4–5 days)

Goal: the generic editor supports text blocks, dynamic fields, verification element, autosave,
ready, sample render, fonts, starter text and overflow preflight.

Files:

- `packages/templates/schema.ts` — element union, defaults, validation (verification required for
  ready; QR min size; message min 7 pt).
- `packages/templates/placeholders.ts` — catalog per kind/scope; form field fields; sensitive
  warnings.
- `packages/templates/rich-text.ts` — bold/placeholders/whitespace.
- `packages/templates/starter-text.ts` — SECOMP 26 bodies; event settings; article handling.
- `packages/templates/pt-br.ts` — formatters.
- `packages/templates/verification-code.ts` — code alphabet/normalize/group.
- `apps/web/components/templates/editor.tsx` — autosave (debounced), saved indicator, ready
  toggle, sample-render button, text/verification panels, field picker, anchor/fit controls,
  QR size warning, aspect-ratio/resolution warning.
- `apps/web/components/templates/preview.tsx` — render the same display list.
- `apps/web/components/templates/canvas.tsx` — new element types; square QR; anchor handles.
- `packages/api/routers/templates.ts` — `renderCertificateSample`, `publishTemplate` validation.
- `packages/fonts/loader.ts` — server/browser loader.
- `apps/web/app/api/badge-fonts/file/route.ts` — keep for browser; optionally rename later.

Tests:

- schema: ready without verification rejected; QR < 15 mm warning (not hard error for draft);
  message < 7 pt warning; invalid rect rejected; duplicate element ids rejected.
- rich text: `**bold**`, unmatched `**`, placeholders, double spaces, trimming.
- formatters: all date/workload/list cases from 4.4.
- starter text: participant/monitor/speaker event and per-activity; missing edition/acronym
  drops the phrase cleanly; article `O`/`A`/empty.
- autosave: debounce calls once; failure keeps dirty state and shows error; saved indicator.
- sample render: calls the same pure function; returns a PDF; no DB writes.
- font: `collectFontKeys` covers all text elements; Poppins accents render.

Done when: an organizer can design the SECOMP 26 participant certificate, mark it ready, and see
a sample PDF that matches the mockup closely; the badge editor still works.

### Issue 10 — Certificate schema and issuing flow (5–7 days)

Goal: preview, eligibility, overrides, idempotent issuing, re-issue, revoke, audit.

Files:

- `packages/api/certificates/candidates.ts` (new) — loads participants/monitors/speakers for a
  kind/scope, applies eligibility, merges overrides.
- `packages/api/certificates/issue.ts` (new) — transaction: validate archive gate, compute
  snapshots, generate codes, insert rows, audit, return batch.
- `packages/api/certificates/codes.ts` (new) — generate with crypto, unique retry.
- `packages/api/routers/certificates.ts` — preview/issue/reissue/revoke/list/my-certificates.
- `packages/drizzle/schema/event-certificate.ts` (new) + migration 0022.
- `packages/drizzle/schema/event-log.ts` — new types.
- `apps/web/app/dashboard/certificates/issue/*` — preview table, filters, group by activity,
  expandable workload breakdown, override editors, pre-flight overflow badges, confirm dialog.
- `apps/web/app/dashboard/certificates/content.tsx` — overview.

Rules:

- preview and issue use `computeParticipantWorkload`;
- per-activity participant eligibility = attended that activity + activity in the allowlist;
- per-activity monitor/speaker eligibility = assignment/link for that activity; speaker must be
  linked to a user;
- minimum workload only for event-wide participant; skipped rows show the reason;
- overrides: workload minutes, role phrase, activity title; stored in `snapshot.overrides` and
  audit metadata (ids/counts, not full snapshot);
- re-issue: new row, old row `revoked_at=now`, `revoked_reason='re-issued'`,
  `superseded_by_certificate_id=new.id`;
- revoke: `revoked_at`, reason, audit, cache invalidation;
- idempotency: partial unique index; existing active row is skipped, not duplicated;
- `issuance_batch_id` per confirm action, shared by all rows created in that action;
- after commit: enqueue one `certificate_available` per user in the batch; enqueue
  `certificate_minimum_not_met` for skipped users if enabled.

Tests:

- `candidates.test.ts` — participant/monitor/speaker matrices, per-activity allowlist, linked vs
  unlinked speaker, activity without sessions.
- `issue.test.ts` — idempotency (same preview twice), re-issue links, revoke, minimum workload,
  overrides, snapshot immutability, code uniqueness retry (mock collision).
- `codes.test.ts` — alphabet excludes O/0/I/1, length 12, normalize/group, invalid rejected.
- `certificates.authz.test.ts` — permission matrix; archive gate.
- UI: preview table filters/grouping/overflow (testing-library).

Done when: the organizer can issue the SECOMP 26 certificates, re-issue one person, revoke one,
and the database state/audit reflect it.

### Issue 11 — Server render, cache, download (3–4 days)

Goal: a single pure renderer, lazy PDF cache, protected download, concurrency guard.

Files:

- `packages/templates/pdf-writer.ts` — certificate page path, links, title, subset fonts.
- `packages/api/certificates/pdf.ts` (new) — `getOrRenderCertificatePdf`.
- `packages/api/certificates/artwork.ts` (new) — load/re-encode art.
- `packages/api/lib/storage.ts` — `putObject`, `getObjectStream`, `createPresignedGet`, private
  purposes.
- `apps/web/app/api/certificates/[id]/pdf/route.ts` (new) — auth, owner/organizer, revoked check,
  cache, stream; `maxDuration`.
- `packages/api/routers/certificates.ts` — `getCertificateDownloadUrl` if useful.
- `apps/web/lib/templates/client.ts` or server helper — shared font/art loading.
- `next.config.ts` — `serverExternalPackages: ["sharp"]` if needed.

Rules:

- authorize before any storage access;
- revoked → 410 (no PDF);
- cached `pdf_key` → stream/signed URL;
- missing → acquire a DB advisory lock keyed by certificate id; re-check; render; upload; update
  `pdf_key`; release. If another request holds the lock, wait briefly for `pdf_key`, then return
  409/202 “generating” rather than rendering twice;
- key includes template version;
- title, filename and link annotations from the same data.

Tests:

- `pdf.test.ts` — revoked blocked; owner/organizer allowed; stranger forbidden; cache hit does not
  render; concurrent first downloads render once (mock lock/render); key includes version.
- `pdf-writer.test.ts` — page size/orientation, title, link annotations, embedded font subset,
  QR dark-on-light.
- Render fixture test with the synthetic background + Poppins; accents and long names.

Done when: a participant and an organizer can download the same cached PDF; a second simultaneous
request does not render twice; a revoked certificate cannot be downloaded.

### Issue 12 — “My certificates” + notifications (2–3 days)

Files:

- `apps/web/app/certificados/layout.tsx` + `page.tsx` (new, outside `/account`).
- `packages/api/routers/certificates.ts` — `getMyCertificates`.
- `packages/api/notifications/types.ts` — new keys + labels.
- `packages/api/notifications/registry.ts` — definitions, refs, buildProps, idempotency.
- `packages/api/notifications/emails/certificate-available.tsx`,
  `certificate-minimum-not-met.tsx` (new).
- `packages/api/notifications/emails/previews/` — preview files.
- `packages/api/notifications/triggers.ts` — `notifyCertificatesAvailable`,
  `notifyMinimumWorkloadNotMet`.
- `packages/api/notifications/settings.ts` — no schema change; the registry auto-appears.
- `packages/api/certificates/issue.ts` — call the triggers after commit
  (`scheduleAfterResponse`).

Rules:

- one email per user per `issuance_batch_id`, listing all certificates (event name, role, activity
  title, link to `/certificados`);
- respect the per-event notification toggle and the daily quota (existing pipeline);
- no attachments; no PDF bytes in email;
- minimum-not-met email neutral, no attendance details.

Tests:

- registry test (automatic) covers new types; add preview props.
- notification buildProps groups certificates and excludes revoked.
- trigger test: one email per user, not per certificate.
- “my certificates” grouping/order test.

Done when: issuing N certificates for 10 people sends 10 emails (not N); the page lists
event-wide first and per-activity under it.

### Issue 13 — Public verification (3–4 days)

Files:

- `apps/web/app/validar/page.tsx` (new) — manual code form.
- `apps/web/app/validar/[code]/page.tsx` (new) — result.
- `apps/web/lib/data.ts` — `getPublicCertificate(code)` with `"use cache"`, `cacheTag`,
  short `cacheLife`.
- `packages/api/routers/certificates.ts` — `getPublicCertificateByCode` (public).
- `packages/api/cache-tags.ts` — `certificateVerificationTag`.
- `packages/api/cache-invalidation.ts` — revoke/re-issue rules.
- `packages/drizzle/schema/certificate-rate-limit.ts` (new) + migration 0023, or in-memory
  limiter.
- `packages/api/certificates/rate-limit.ts` (new).
- `packages/api/routers/projects.ts` — `RESERVED_URLS` already updated in issue 1.

Rules:

- code normalization: uppercase, strip spaces/hyphens, validate alphabet/length;
- single indexed lookup; no joins to registration data;
- status: valid / revoked / superseded (link to newer code);
- show event name and dates, holder name (masked if configured), role, activity title (if any),
  workload, issue date, institution, and only allowlisted custom fields;
- no near-match hints; same neutral message for malformed and absent codes;
- rate limit before the DB lookup; neutral 429;

Tests:

- normalization/code tests (shared with issue 10);
- `getPublicCertificate` cache tags set correctly; revoke invalidates;
- page test: valid/revoked/superseded; masked name; allowlisted field; malformed code gives the
  same message as absent; no registration fields leak;
- rate limit test: over limit returns 429 without querying.

Done when: scanning the certificate QR lands on the result; a revoked certificate stops showing
as valid promptly after revocation.

### Issue 14 — Bulk ZIP and CSV (3–4 days)

Files:

- `packages/api/scheduler/index.ts`, `qstash.ts`, `console.ts` — add
  `scheduleCertificateRender` / `scheduleCertificateExport`.
- `apps/web/app/api/jobs/certificate-render/route.ts` (new).
- `apps/web/app/api/jobs/certificate-export/route.ts` (new).
- `packages/api/certificates/exports.ts` (new) — create export, enqueue, update counters, build
  ZIP, expire links.
- `packages/api/routers/certificates.ts` — `startCertificateExport`, `getCertificateExport`,
  `exportCertificatesCsv`.
- `apps/web/app/dashboard/certificates/exports/[exportId]/page.tsx` (new).
- `packages/api/package.json` — add `archiver` (or `jszip`) dependency.
- `packages/api/lib/storage.ts` — ZIP upload + signed GET.

Rules:

- one QStash message per missing PDF (per the brief); each renders and updates its export item;
- when all items are done, one bundling job creates the ZIP, uploads it, sets `expires_at`;
- progress shown in the dashboard (poll or tRPC query);
- per-activity export filter;
- CSV columns: code, name, kind, activity, workload (minutes and formatted), status, issue date,
  revocation date; UTF-8 BOM for Excel; streamed or stored;
- audit `certificate.bulk_export` with filter/count, no names.

Tests:

- export state machine (pending → rendering → bundling → ready/failed/expired);
- QStash payload validation/signature (reuse `readVerifiedQStashBody`);
- CSV escaping and BOM;
- ZIP contains one PDF per active certificate, skipped revoked.

Done when: a 400-certificate export completes with progress; the ZIP link expires; CSV opens
correctly in Excel pt-BR.

### Issue 15 — Audit, LGPD, docs (1–2 days)

Files:

- `packages/drizzle/schema/event-log.ts` — add types:
  `certificate.issued`, `certificate.revoked`, `certificate.reissued`,
  `certificate.template_published`, `certificate.settings_changed`,
  `certificate.bulk_export`, `certificate.backfill_run`, `project.archived`,
  `project.unarchived`.
- `packages/api/routers/logs.ts` / dashboard log UI — labels/filters for the new types.
- `apps/web/app/dashboard/certificates/*` — audit calls in the same transaction.
- `docs/certificates-privacy.md` (new) — what a certificate stores and why; snapshot, code,
  verification, retention; link from the auth/terms text or a static privacy page.
- `docs/certificates.md` (new) — operator guide: archive, settings, templates, issuing,
  re-issue, revoke, exports, verification, backfill.
- `apps/web/app/auth/page.tsx` — link the privacy note (text-only is fine).
- `apps/web/app/dashboard/settings/certificates/form.tsx` — sensitive-field warnings; public field
  allowlist; name masking.

Rules:

- audit actor, event, affected ids/counts; never full snapshots;
- settings changed logs the changed keys, not the whole settings object;
- backfill logs run counts;
- LGPD: public page never joins registration data; only snapshot + allowlist; sensitive field
  types/heuristics warned; privacy note explains snapshot immutability.

Tests:

- audit rows written for issue/revoke/reissue/settings/export/backfill;
- log filter labels;
- public field allowlist: non-allowlisted fields absent; allowlisted present; sensitive field
  warning in the editor.

Done when: the audit log shows every notable certificate action; the privacy note is published.

---

## 8. Test matrix

| Layer                | What to test                                                                    | Where                                                                             |
| -------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Pure template schema | element union, ready/verification, QR/message minimums, rect bounds             | `packages/templates/schema.test.ts`                                               |
| Rich text            | bold, placeholders, whitespace, trimming, unmatched markers                     | `packages/templates/rich-text.test.ts`                                            |
| pt-BR formatters     | date ranges, workload, list fallback, gender helpers, timezone                  | `packages/templates/pt-br.test.ts`                                                |
| Starter text         | participant/monitor/speaker, event/per-activity, missing settings, article      | `packages/templates/starter-text.test.ts`                                         |
| Verification code    | alphabet, length, normalize/group, collision retry                              | `packages/templates/verification-code.test.ts`                                    |
| QR payload           | profile and `/validar` allowed; UUID/email/token rejected                       | `packages/templates/qr-payload.test.ts`                                           |
| Text fit/anchor      | wrap, shrink, min size, truncation, top/bottom anchor                           | `packages/templates/text-fit.test.ts`                                             |
| Display list         | placeholders resolved, missing fields, QR, links, images                        | `packages/templates/display-list.test.ts`                                         |
| PDF writer           | page size/orientation, title, fonts, QR contrast, link annotations              | `packages/templates/pdf-writer.test.ts`                                           |
| Workload             | fixed/period reception, attendance-only day, monitor/speaker, minimum, timezone | `packages/api/certificates/workload.test.ts`                                      |
| Attendance           | single definition, multi-session, no sessions                                   | `packages/api/certificates/attendance.test.ts`                                    |
| Candidates           | participant/monitor/speaker eligibility, per-activity, linked speaker           | `packages/api/certificates/candidates.test.ts`                                    |
| Issuing              | idempotency, re-issue, revoke, overrides, snapshot immutability, audit          | `packages/api/certificates/issue.test.ts`                                         |
| Archive gate         | archived/unarchived, production bypass refusal                                  | `packages/api/certificates/archive.test.ts`                                       |
| Permissions          | owner/admin/staff/stranger, every organizer procedure                           | `packages/api/routers/certificates.authz.test.ts`                                 |
| PDF cache            | cache hit, concurrency, revoked, key includes version                           | `packages/api/certificates/pdf.test.ts`                                           |
| Notifications        | registry completeness, grouping, toggles, quota                                 | `packages/api/notifications/*.test.ts`                                            |
| Public verification  | cache tags, masking, allowlist, malformed/absent equivalence, rate limit        | `apps/web/app/validar/*.test.tsx`, `packages/api/certificates/rate-limit.test.ts` |
| Exports              | state machine, CSV, ZIP contents, expiry                                        | `packages/api/certificates/exports.test.ts`                                       |
| Migrations           | fresh DB, seeded DB, legacy guard, badge copy, no drift                         | CI `db:migrate` job / manual checklist                                            |
| Visual reference     | SECOMP 26 mockups, Poppins accents, long names, one/two-line names              | manual + fixture test                                                             |

PDF byte-for-byte comparison is usually brittle (metadata timestamps, subset tags). Prefer
primitive/display-list equality and structural PDF assertions; keep a manual visual checklist for
the mockups.

---

## 9. Rollout and operations

1. **Before migration:** run the legacy row-count check; back up the database; confirm S3
   `certificates/*` is private; confirm `sharp` works in the target runtime.
2. **Name normalization:** run the dry-run, review the diff, then apply; do it before issuing.
3. **Archive:** communicate to organizers that only archived events can issue; archive the event
   after the new code is deployed.
4. **Reception backfill:** run dry-run for last week’s event, review, apply if stored rows are
   desired. Issuing already derives credit at read time, so this is not required for correctness.
5. **Templates:** create/publish the three certificate templates; verify sample render against
   the mockups; lock the background art.
6. **Issuing:** start with a small preview (a few people), inspect one PDF, then issue the batch.
7. **Verification:** scan a QR from the generated PDF; revoke a test certificate and confirm the
   public page flips to revoked.
8. **Exports:** test a small ZIP and CSV before the full batch.
9. **Monitor:** audit log, notification status page, S3 usage, render failures.

Environment:

- `CERTIFICATES_ARCHIVE_GATE` (default on; production cannot disable).
- Existing `NEXT_PUBLIC_APP_URL` is the public base URL; never bake `verific.app` into art/text.
- `S3_*` must be configured; certificate PDFs are private.
- `QSTASH_*` for bulk exports; without it, the console scheduler logs instead.
- `EMAIL_*` and `EMAIL_DAILY_LIMIT` for availability emails.
- Consider `CERTIFICATE_EXPORT_TTL_MINUTES` (default 60) and `CERTIFICATE_MAX_BATCH` if needed.

Vercel:

- PDF download route and job routes on Node runtime, `maxDuration` as high as the plan allows
  (30s Hobby / 60s Pro).
- `sharp` externalized from the client bundle.
- Large bulk exports may need to split ZIPs or run on a worker; keep the render function pure so it
  can move without changes.

---

## 10. Explicit non-goals for this iteration

- PAdES / digital signatures.
- In-app signature editor and share links (signatures stay baked into the background art).
- Gender inference or storing gender; only the per-event role map.
- A full event freeze after archive (unless separately approved).
- Multi-language certificate text (pt-BR only in v1).
- Redesigning the participant profile beyond the workload label fix.

---

## 11. Open questions for Edu

Blocking (need a decision before the relevant issue):

1. **Legacy tables:** can we confirm `certificates` and `templates` are empty and drop them? If
   not, who owns the mapping?
2. **Reception check-in:** approve decoupling `participant_checkins` from gamification? Without
   it, fixed-mode credit depends on gamification being enabled.
3. **Name editing:** keep the existing global account name edit and drop the optional per-event
   setting, or restrict name edits after archive/issue? (See 2.8.)
4. **Speaker certificates:** confirm v1 only issues for speakers linked to a participant/user.
5. **Archive scope:** only issuing is gated, or the whole event freezes? (See 2.7.)
6. **Rate limiting:** is a Postgres-backed limiter acceptable, or is Upstash Redis available?

Defaults I will take unless told otherwise:

- Activity workload in hours; minutes computed as `round(hours * 60)`; fallback to session
  duration.
- Per-activity certificates require at least one session (date source).
- Reception credit applies to the event-wide participant certificate only.
- Monitor eligibility = assignment, not attendance.
- `institutionArticle` defaults to `"O"`; starter text is always editable.
- Template versions are created on “mark ready”, not on every autosave.
- Public page masks names only when configured; default is full name.
- Public custom fields default to none; sensitive fields warn, not hard-block (except obvious
  email/phone/CPF keys, which are hidden by default).

---

## 12. Quick reference: files to create/change

New packages/modules:

- `packages/templates/` (schema, geometry, text-fit, rich-text, pt-br, placeholders,
  starter-text, verification-code, qr-payload, display-list, pdf-writer, fonts).
- `packages/fonts/loader.ts`.
- `packages/drizzle/normalize-name.ts`, `packages/drizzle/certificate-settings.ts`.
- `packages/drizzle/schema/document-template.ts`, `event-certificate.ts`,
  `certificate-export.ts`, `certificate-rate-limit.ts`.
- `packages/api/certificates/` (attendance, workload, codes, candidates, issue, pdf, artwork,
  exports, rate-limit, archive).
- `packages/api/routers/certificates.ts`, `templates.ts`.
- `packages/api/scripts/normalize-user-names.ts`, `backfill-reception-credit.ts`.
- `packages/api/notifications/emails/certificate-*.tsx`.
- `apps/web/app/dashboard/certificates/*`, `apps/web/app/certificados/*`,
  `apps/web/app/validar/*`, `apps/web/app/api/certificates/*`,
  `apps/web/app/api/jobs/certificate-*`.
- `apps/web/components/templates/*` (moved from badges).
- `apps/web/app/dashboard/settings/certificates/*`.
- `docs/certificates.md`, `docs/certificates-privacy.md`.

Changed:

- `packages/drizzle/permissions.ts`, `packages/drizzle/schema/project.ts`,
  `packages/drizzle/schema/gamification.ts`, `packages/drizzle/schema/event-log.ts`.
- `packages/auth/auth.config.ts`.
- `packages/api/routers/forms.ts`, `users.ts`, `projects.ts`, `participants.ts`, `logs.ts`.
- `packages/api/lib/storage.ts`, `packages/api/cache-tags.ts`,
  `packages/api/cache-invalidation.ts`, `packages/api/scheduler/*`.
- `packages/api/notifications/types.ts`, `registry.ts`, `triggers.ts`.
- `apps/web/app/dashboard/layout.tsx`, `settings/layout.tsx`, `settings/preferences/form.tsx`.
- `apps/web/lib/data.ts`, `apps/web/lib/badges/client.ts`.
- `packages/env/index.ts`, `turbo.json`, `next.config.ts`.
- `packages/document-editor/*` (compatibility/re-exports; badge print layer stays).
