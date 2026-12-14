# Certificates — on-demand issuance and holder confirmation

Status: **plan for review**. No production code has been changed by this document.

Scope: the second iteration of the certificate feature. Organizers choose between issuing
certificates themselves (today's flow) and inviting participants to issue their own, based on the
activities they attended. The holder confirms and corrects the data that will be printed before
issuing. Reception hours become an issuable unit. Participants can ask the organization to review
hours they believe were not counted.

The plan is grounded in the current code. Every file reference below was read in this repo, not
recalled from the first iteration's plan.

## Decisions settled by Edu

1. The event-scope certificate **survives** in `on_demand` mode; it is not replaced by
   per-activity certificates.
2. Issuance options are **sealed** once the event has any certificate. Changing them afterwards is
   what lets a person accumulate overlapping documents that an HR department may sum.
3. Reception credit requires **at least one attended activity**. A check-in alone no longer mints a
   certificate.

## 1. What exists today

| Area             | Current implementation                                                                                                                                                      | Consequence for this iteration                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Issuing          | `packages/api/routers/certificates.ts:605` → `certificates/issue.ts`; organizer-only (`certificates.manage`), gated on the event being archived (`certificates/archive.ts`) | One flow, one actor. The holder flow is new code, not a parameter of this one.                                          |
| Eligibility      | `certificates/candidates.ts` — loads **every** participant, attendance row, enrollment, speaker, check-in and active certificate of the event, then maps in memory          | Fine for a paginated organizer preview; wrong shape for a per-holder request on a large event.                          |
| Workload         | `certificates/workload.ts` — activities in minutes, plus reception credits kept **outside** `activities` and summed into `totalMinutes`                                     | Reception is already its own bucket. Promoting it to a certificate unit is additive, not structural.                    |
| Snapshot         | `packages/drizzle/certificate-template.ts` — `holderName`, `workloadMinutes`, `roleLabel`, `formFields`, `activities[]`, `reception[]`, `event`, `overrides`                | Everything the PDF needs is frozen at issue. Confirmed corrections before issuing therefore need no extra plumbing.     |
| PDF              | `certificates/certificate-pdf.ts` renders from the `documentTemplateVersion` row matching `certificate.templateVersion`; cache key `…/v{templateVersion}.pdf`               | Template edits cannot alter an issued document. Layout is already immutable per certificate; no seal needed there.      |
| Identity         | `user.name` (account), `participants.display_name` (per event), `formAnswer` rows; the certificate prints `displayName ?? user.name`                                        | Three sources. The confirmation dialog is the first place where the printed value is shown to the person it belongs to. |
| Post-signup edit | `updateMyAnswers` and `updateMyDisplayName` (`routers/forms.ts`, `routers/participants.ts`), plus `components/forms/dynamic/EditAnswersForm.tsx`                            | The widget to reuse. Both mutations are unsuitable as-is (see 3.4).                                                     |
| Settings         | `packages/drizzle/certificate-settings.ts` — zod object with defaults, stored in `projects.certificate_settings`                                                            | New fields need no migration and no version bump (see 3.1).                                                             |
| Notifications    | `notifications/registry.ts` — `certificate_available`, `certificate_minimum_not_met`; idempotency keyed on `projectId:userId:issuanceBatchId`                               | Two new types needed: invitation and correction request.                                                                |
| Requests         | Nothing. `event_logs` only.                                                                                                                                                 | Organizers have no inbox, so an alert without a table would be lost.                                                    |
| Scope storage    | `event_certificates.scope` is a plain `text` column; `activityKey` defaults to `""`                                                                                         | Adding a `reception` scope needs no migration. `documentTemplate.scope` stays `event \| activity`.                      |
| Verification     | `getPublicCertificateByCode` reports `official` / `part` / `additional` (`certificates/summary.ts`); superseded certificates point at their replacement                     | This is the only real defence against a printed duplicate. It must keep working after the changes.                      |

## 2. Target behaviour

### 2.1 Issuance mode

`settings.issuance.mode: "organizer" | "on_demand"`, default `organizer`.

- `organizer` — unchanged. The dashboard keeps the preview table and the issue button.
- `on_demand` — the dashboard keeps "Emitir" and adds "Convite". The organizer can still issue to
  specific people (the same preview table, `origin: "organizer"`), which is what covers the cases
  the invitation cannot: someone who asked for a review, an exception granted by hand. Beyond that,
  holders open `/certificados` and issue their own certificates, choosing between the event-scope
  certificate (official total) and per-activity certificates. Reception appears as its own unit when
  the holder has no other activity in scope. `holderScopes` limits what the _holder_ sees; the
  issuance table says so when the selected scope is hidden from them.

Self-issue never accepts `workloadMinutes`, `holderName`, `roleLabel` or `activityTitle` from the
client. Those stay organizer-only overrides; the holder flow recomputes everything server-side from
`candidates.ts`.

### 2.2 The seal

The first certificate issued writes `projects.certification_sealed_at`. While that instant is set,
the settings that can change what a certificate certifies are immutable.

It is a stored instant, not a derivation from "does `event_certificates` have rows". Both express
"the event has issued", but only the stored one survives revocation: if `revokeCertificate` unsealed
the event the duplicate path would be to revoke the event certificate, re-enable per-activity
issuance for someone who already downloaded the PDF, and add both. The clear-side is
`reopenCertificationSeal` alone.

| Sealed                                       | Still editable    | Why the editable set is safe                                                                    |
| -------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `issuance`                                   | `issuer.*`        | Copied into `snapshot.event` at issue (`institution`, `edition`, `acronym`, `modality`)         |
| `reception.*` (including the new floor flag) | `roleMap`         | Frozen as `snapshot.roleLabel`                                                                  |
| `minimumWorkload.*`                          | `publicPage.*`    | Affects only the verification render; tightening it is a privacy improvement, not a data change |
| `overlapPolicy`                              | `notifications.*` | No effect on certified hours, and the invitation type has its own idempotency key               |
| `speakerMode`, `monitorMode`                 | `nameEdit.*`      | No effect on certified hours                                                                    |
| `perActivityParticipantActivityIds`          | `confirmation.*`  | Only picks which answers the holder may correct; the workload is untouched                      |
|                                              | Template layout   | Version-pinned at render (`certificate-pdf.ts:116`), cache key carries the version              |

`issuance` is in the sealed set even though it looks harmless: switching modes mid-event produces a
population where some holders have event-scope certificates and others have per-activity ones,
which is the mixing the seal exists to prevent.

Enforcement lives in `updateCertificateSettings` — the only write path for these settings — as a
deep comparison of the sealed subset, `PRECONDITION_FAILED` on mismatch. The settings page disables
the same fields and explains why, but the server decides.

Leaving the sealed state requires an explicit `reopenCertificationSeal`: owner-only, reason
required, revokes every active certificate in the same transaction, writes
`certificate.seal_reopened`. It is deliberately painful, and it does not recall PDFs already
downloaded — only the public verification page turns those into "revogado", which is also why each
revoked code must drop its verification cache tag.

### 2.3 Reception as a certificate scope

New scope value `"reception"`:

- `event_certificates.scope = "reception"`, `activityId = null`, `activityKey = "reception"`.
  Unique per `(project, user, kind, scope, activityKey)` with `revoked_at IS NULL`, like the others.
- Rendered with the **event** template: `getActiveTemplateVersion` and `ensureCertificateTemplate`
  map `reception → { kind: certificate_<kind>, scope: "event" }`. `template.ts` switches on
  `scope === "activity"`, so a reception certificate automatically gets the event body — "atesta a
  participação de …, totalizando a carga horária de …" — which is exactly the requested phrasing.
- The snapshot carries one synthetic entry in `activities[]`:
  `{ id: "reception", title: "Recepção", type: "reception", dateStart, dateEnd, durationMinutes }`.
  `{{activities}}`, `buildWorkloadBreakdown` and the activity-scope title placeholder keep working
  without special cases. The existing `reception[]` credit array stays for compatibility.
- `"reception"` must **not** be added to `activityCategories` — that enum is the app-wide activity
  palette used by the activity editor. `pdf.ts:217` has to become defensive instead (see 3.2).

### 2.4 Reception floor

`settings.reception.requiresActivity` (default `true`): reception credits count only when the holder
attended at least one activity. Applied inside `computeWorkloadFromRecords`, so the preview, the
snapshot and the holder flow all agree.

Consequences to accept:

- A reception-only participant becomes ineligible instead of receiving a reception-only certificate.
  `candidate.reason` must say so ("Recepção só conta com participação em atividade") rather than
  showing a silent zero.
- Total 0 is also below `minimumWorkload`, so the `certificate_minimum_not_met` dispatch must be
  gated on the floor first, or the event mails people who did nothing.
- Because the seal counts any row, the fallback only changes events with no certificates yet. It is
  still a visible change for organizers who already ran previews.

### 2.5 Holder confirmation

Before issuing, the holder sees a confirmation sheet with two steps: **edit**, then **review**.

- Name: `participants.display_name`, editable here, always.
- Form fields: the event form's **currently published** version. Which of them the holder may correct
  is the organizer's call — `settings.confirmation.editableFieldKeys` on the certificate settings
  page, a checklist of the published form's fields, empty by default. A field outside the list is not
  rendered as an input, and it is not repeated in the review either.
- Fields created after the holder subscribed (blank) are always fillable, even outside the list:
  the confirmation is the only place where they can be answered, so a required one would otherwise
  deadlock issuance for the whole event. Required-but-unanswered fields block the first step, with
  the field highlighted and the event form's help text.
- The second step has **no inputs**: it lists the name and the answers the holder could edit, read
  from the local draft, and its button is the only one that acts. Fields they cannot change are not
  repeated: what the certificate actually prints for them would require resolving the template's
  placeholders (per kind/scope layout, including `{{form:key}}` inside free text), which the
  confirmation sheet deliberately does not do. Going back to the first step is always possible and
  keeps the draft — the form reopens with it, not with the stored data.
- Copy states that correcting the name here changes the name on this event's badge and profile too,
  since `display_name` is shared, and that the printed data cannot change after issuance.
- **Nothing is written while the holder edits or reviews.** The final button runs
  `confirmMyCertificateData` first and issues only after it resolves, because issuance reads the
  snapshot from what was stored. Abandoning at the review step therefore leaves no partial
  correction, and the button on the first step only advances ("Continuar"), it does not save. When
  the sheet is opened straight from the event profile there is no issuance to trigger, so the same
  button only stores.
- The write lands before the snapshot is taken, so `loadSnapshotFormFields` picks the corrected
  values up with no extra work. Empty answers are skipped by that loader (`if (!value) continue`),
  so a blank field does not leave a dangling label on the certificate.
- Audit: `participant.certificate_data_confirmed` logging the changed field **keys** only, never
  values.
- `confirmation` stays out of the seal: letting the holder fix a field does not change what a
  certificate certifies, since the workload comes from attendance, activities and reception.

### 2.6 Correction requests

An alert on `/certificados`, inside each event card: "Achou que faltou alguma atividade?" It opens a
dialog preseeded with the activities the holder is enrolled in but which were not counted —
`candidate.notCountedActivities` already computes that list, so the dialog can name them instead of
showing an empty textarea.

Stored in a new `certificate_requests` table so organizers have an inbox with state, and so the
dashboard can show a badge. Free-form threads, replies by email and SLAs are out of scope.

## 3. Conflicts and gaps to resolve before coding

### 3.1 `parseCertificateSettings` silently resets everything — blocking

`packages/drizzle/certificate-settings.ts` falls back to `certificateSettingsSchema.parse({})` when
`safeParse` fails, and `version` is `z.literal(1)`. Bumping the literal makes every existing row fail
and lose its configuration. Add `issuance` and `reception.requiresActivity` with `.default(...)` and
leave `version` at `1`.

### 3.2 `activityTypeGender` throws on an unknown type — blocking for the reception scope

`certificates/pdf.ts:217` reads `DEFAULT_CERTIFICATE_ROLE_MAP[type].gender` without a guard. A
snapshot activity with `type: "reception"` would crash the render. Add the `reception` entry to the
role map (or guard the lookup) and cover it with a test. Do not widen `activityCategories`.

### 3.3 `buildCertificateCandidates` is O(event) per call — blocking for the holder flow

The function loads every participant, attendance row, enrollment, speaker, check-in and active
certificate of the event before filtering. The organizer preview paginates after loading, which is
acceptable at current sizes but not for a per-holder request. Add a `userId` filter that narrows the
participant query and every attendance/check-in query derived from it, and keep the pure mapping
shared. Do not fork the logic.

### 3.4 The existing holder mutations cannot serve the confirmation dialog — blocking

- `updateMyDisplayName` refuses when the event is archived (`participants.ts`, message "Evento
  arquivado: o nome só pode ser corrigido pela organização"). Issuance requires an archived event, so
  the dialog could never save a name.
- `updateMyAnswers` filters on `editableAfterSignup && isVisible`. A required field created later
  with `editableAfterSignup: false` would deadlock issuance permanently, and there is no way for the
  participant to fix it.

Add `confirmMyCertificateData`, sharing the normalize/validate/upsert code, with the wider rule:
fields with no answer yet are always fillable, plus any `editableAfterSignup` field for corrections;
required fields validated across the resulting set. `updateMyAnswers` keeps its current narrower
rule for the profile page.

### 3.5 Issuance notifications are awaited inline — blocking for invitations

`issueCertificates` does `Promise.all` over recipients inside the request. The invitation is worse: it
targets every eligible holder, not a selection. Route both through the batch/QStash dispatch path and
keep the per-notification idempotency key.

### 3.6 An invitation cannot be re-sent with a per-user key — design decision

`certificate_available` keys on `issuanceBatchId`. The invitation needs the same shape, otherwise a
second round after the organizer fixes attendance is silently deduplicated. Use
`certificate_ready_to_issue:{projectId}:{userId}:{invitationBatchId}` and log
`certificate.invitations_sent` per round.

### 3.7 Origin is not distinguishable — decision

`issuedByUserId` is nullable and an organizer issuing for themselves looks identical to self-issue.
Add `event_certificates.origin` (`organizer` | `self`, default `organizer`) rather than inferring.
It is the only column this iteration adds to the certificate table.

### 3.8 `summary.ts` assumes one official document per kind — design consequence

`buildWorkloadSummary` picks the event-scope row as `officialMinutes` and classifies the rest as
`part` / `additional` / `standalone`. Reception units must be classified as parts. With event scope
kept in `on_demand` mode this stays coherent, but the classification rules need a reception row and a
test for the "reception issued alone, event certificate issued later" sequence.

## 4. Target model

### 4.1 Settings additions

```ts
issuance: z
    .object({
        mode: z.enum(["organizer", "on_demand"]).default("organizer"),
    })
    .default({ mode: "organizer" }),
reception: z
    .object({
        mode: z.enum(["fixed", "periods"]).default("fixed"),
        fixedMinutesPerDay: z.number().int().min(0).max(24 * 60).default(0),
        periods: z.array(certificateReceptionPeriodSchema).default([]),
        requiresActivity: z.boolean().default(true),
    })
    // …
```

Both are sealed. No migration: the column is already JSONB and missing keys take the defaults.

### 4.2 Seal helpers

`packages/api/certificates/seal.ts`:

- `SEALED_SETTING_KEYS` and `SEALED_SETTING_LABELS` — drive the guard and the settings UI.
- `changedSealedSettings(before, after)` — pure, order-insensitive comparison of the sealed subset.
- `assertSealedSettingsUnchanged({ before, after, seal })` — throws `PRECONDITION_FAILED` naming the
  changed keys.
- `getCertificateSeal(projectId)` — `{ sealed, certificateCount, sealedAt }`.
- `sealCertification(tx, projectId)` — sets the instant once, inside the issuance transaction.
- `reopenCertificationSeal({ projectId, actorUserId, reason })` — owner-only, revokes every active
  certificate, clears the instant, logs `certificate.seal_reopened`, and invalidates the public
  verification tag of each revoked code.

Migration `0026`: adds `projects.certification_sealed_at` and backfills every project that already
has certificates, so a deploy cannot silently unseal a live event.

### 4.3 Reception scope

- `certificateScopeSchema` gains `"reception"`; `CertificateScope` union updated.
- `getActiveTemplateVersion` / `ensureCertificateTemplate` map `reception` to the event template.
- Snapshot gets one synthetic `activities[]` entry; `reception[]` stays as the per-day itemization
  source (day labels and counts), not as a compatibility path.
- `buildWorkloadBreakdown` renders the synthetic activity line and skips the separate reception
  block when it is present, so hours are never shown twice.
- `buildWorkloadSummary` classifies `scope === "reception"` as a part.

### 4.4 Requests

`certificate_requests`:

| Column                | Type                                                    |
| --------------------- | ------------------------------------------------------- |
| `id`                  | uuid pk                                                 |
| `project_id`          | uuid → `projects`, cascade                              |
| `participant_id`      | uuid → `participants`, cascade                          |
| `user_id`             | uuid → `users`, set null                                |
| `activity_id`         | uuid → `activities`, set null                           |
| `reason`              | text: `missing_activity` \| `wrong_hours` \| `other`    |
| `message`             | text, max 1000, optional for `missing_activity`         |
| `status`              | text: `open` \| `resolved` \| `dismissed`, default open |
| `created_at`          | instant, default now                                    |
| `resolved_at`         | instant, null                                           |
| `resolved_by_user_id` | uuid → `users`, set null                                |

Index `(project_id, status)`. One open request per `(participant, activity)` to stop double submits.

### 4.5 Notification types

| Key                            | Audience    | Idempotency                                                           |
| ------------------------------ | ----------- | --------------------------------------------------------------------- |
| `certificate_ready_to_issue`   | participant | `certificate_ready_to_issue:{projectId}:{userId}:{invitationBatchId}` |
| `certificate_request_received` | organizer   | `certificate_request_received:{projectId}:{requestId}:{userId}`       |

Both respect the existing per-event toggles and the daily quota.

The organizer key carries the recipient: a project can have several people with `certificates.manage`, and
without `{userId}` the first row inserted would deduplicate the e-mail for everyone else in the team.

## 5. Routes and UI map

### Organizer

- `dashboard/settings/certificates/page.tsx` — `issuance.mode` radio, `reception.requiresActivity`
  switch, sealed-field lock states and the "N certificados emitidos" explanation, reopen dialog.
- `dashboard/certificates/page.tsx` — "Emitir" available in both modes (in `on_demand` it is the
  hand-issued path); "Convite" with a confirmation step showing eligible / already-issued /
  below-minimum counts; new "Solicitações" tab. The Tipo/Escopo/Atividade card lives inside the tabs
  that consume it. "Emitidos" marks documents the holder issued themselves.
- `dashboard/certificates/requests.tsx` — request list, resolve/dismiss, link straight to the
  participant page and to the activity's attendance screen.

### Holder

- `certificados/content.tsx` — per-event card gains: "Emitir certificado" (when `on_demand` and
  eligible), the correction-request alert, and an inline "o que entra na sua carga" preview using
  `getMyCertificateOffer`.
- `components/certificates/confirm-data-dialog.tsx` — the two-step review/issue sheet, reusing
  `EditAnswersForm` internals (`DynamicField`, `buildAnswersSchema`, visibility rules).
- `components/certificates/request-review-dialog.tsx` — preseeded activity picker plus message.
- Use existing shadcn primitives (`Dialog`, `Sheet`, `Tabs`, `Alert`, `RadioGroup`, `Switch`); no new
  one-off widgets.

### Public

- `/validar/[code]` — unchanged, except that a reception certificate reports its unit and amount, and
  superseded/revoked behaviour keeps pointing at the replacement.

## 6. API endpoints

New procedures in `routers/certificates.ts`:

| Procedure                    | Access    | Notes                                                                                         |
| ---------------------------- | --------- | --------------------------------------------------------------------------------------------- |
| `getMyCertificateOffer`      | protected | Kinds/scopes the holder can issue, counted and not-counted activities, totals, minimum status |
| `confirmMyCertificateData`   | protected | Name and form answers; returns what will be printed                                           |
| `issueMyCertificate`         | protected | Server-authoritative snapshot, idempotent on the partial unique index                         |
| `requestCertificateReview`   | protected | One open request per participant+activity                                                     |
| `listCertificateRequests`    | organizer | `certificates.manage`, paginated                                                              |
| `resolveCertificateRequest`  | organizer | status + log                                                                                  |
| `sendCertificateInvitations` | organizer | Batch dispatch, returns counts, idempotent per round                                          |
| `reopenCertificationSeal`    | owner     | Reason required, revokes active certificates                                                  |

`issueMyCertificate` reuses `supersedeActivityCertificates` and `overlapPolicy` exactly as
`issue.ts` does: issuing the event certificate supersedes the holder's per-activity certificates, and
per-activity issuance stays blocked for anyone holding an active event certificate. A duplicate
attempt returns the existing certificate instead of a new code.

## 7. Phased execution plan

### Issue 0 — Settings schema and the seal (1–2 days)

- Add `issuance` and `reception.requiresActivity` with defaults; leave `version` alone (3.1).
- `seal.ts` helpers plus the guard in `updateCertificateSettings`.
- Settings UI: lock the sealed controls, show the reason.
- Write `docs/certificates-seal.md` note or extend `certificates-privacy.md` if privacy-facing.

Done when: an event with one certificate rejects every sealed-field change with
`PRECONDITION_FAILED`, and an event with none accepts all of them. Ships before anything else —
every later issue assumes options cannot move under an issued certificate.

### Issue 1 — Reopen and revoke-all (1 day)

- `reopenCertificationSeal`, `revokeCertificate` unchanged in behaviour but documented as
  seal-counting, `certificate.seal_reopened` log type.
- Confirm modal stating that downloaded PDFs are not recalled.

Done when: reopening an event with three active certificates revokes all three, logs once, and only
then permits settings changes.

### Issue 2 — Reception floor (1–2 days)

- Flag in `computeWorkloadFromRecords`; `candidate.reason` copy; gate
  `certificate_minimum_not_met` on the floor.
- Update `workload.test.ts`, `candidates` coverage, and the email preview.

Done when: a participant with check-ins and no attended activity is ineligible with the new reason,
and no minimum-not-met notification is dispatched for them.

### Issue 3 — Reception scope (2–3 days)

- `certificateScopeSchema` + template mapping + synthetic snapshot activity + `activityTypeGender`
  guard (3.2).
- Breakdown, summary classification, holder and organizer labels.
- Migration only if `origin` lands here; `scope` needs none.

Done when: a holder with one attended activity and reception credit can receive an event certificate
and a reception certificate that never double-counts, and `/validar` shows the reception unit
correctly.

### Issue 4 — Per-holder candidate query (2 days)

- `userId` narrowing in `buildCertificateCandidates` (3.3); no second implementation.
- `getMyCertificateOffer`, read-only, no issuance.

Done when: the query count for one holder is independent of the event's participant count, proven by
a test that seeds many participants and asserts a bounded number of statements or rows scanned.

### Issue 5 — Confirmation dialog (3–4 days)

- `confirmMyCertificateData` with the wider fillable rule (3.4).
- Dialog, required-field blocking, name-in-badge warning, audit keys (2.5).

Done when: a holder fills a required field created after their subscription, sees it on the rendered
certificate, and an empty required field blocks issuance with a visible reason.

### Issue 6 — Self-issue (3–4 days)

- `issueMyCertificate` with `origin: "self"`, advisory-lock-free idempotency on the unique index,
  supersede reuse, `certificate_available` to the holder.
- Mode gate, archive gate, rate limit (new Upstash prefix; the existing limiter is verification-only).

Done when: double-clicking "Emitir" yields one certificate, issuing the event certificate supersedes
the activity ones, and an organizer-mode event refuses the call.

### Issue 7 — Invitations (2 days)

- `certificate_ready_to_issue` template, preview props, registry entry, batch dispatch (3.5),
  `invitationBatchId` (3.6), dashboard invite flow with counts.

Done when: an invitation round to 500 holders dispatches through the queue in bounded time, a second
round after attendance fixes reaches the same people again, and nobody receives two copies of one
round.

### Issue 8 — Correction requests (2–3 days)

- Table, migration, procedures, alert, dashboard tab, organizer notification.

Done when: a holder files a request against an uncounted activity, the organizer sees it in the
dashboard, resolves it, and the holder's next offer reflects the corrected attendance.

## 8. Test matrix

| Layer            | What to test                                                                          | Where                                             |
| ---------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Settings parsing | unknown keys keep defaults; `version` untouched; new fields default on old rows       | `packages/drizzle/certificate-settings.test.ts`   |
| Seal             | sealed subset rejected, editable subset accepted, revoked rows still seal             | `packages/api/certificates/seal.test.ts`          |
| Reopen           | revokes active set, logs once, permits edits afterwards                               | `packages/api/certificates/seal.test.ts`          |
| Reception floor  | floor on/off, preview reason, notification suppressed                                 | `packages/api/certificates/workload.test.ts`      |
| Reception scope  | snapshot shape, template resolution, no double count in breakdown                     | `packages/api/certificates/candidates.test.ts`    |
| PDF placeholders | `type: "reception"` renders; unknown type does not throw                              | `packages/api/certificates/pdf.test.ts`           |
| Summary          | reception classified as part; official stays the event row                            | `packages/api/certificates/summary.test.ts`       |
| Per-holder query | bounded work regardless of participant count                                          | `packages/api/certificates/candidates.test.ts`    |
| Confirmation     | new required field fills; non-editable required field does not deadlock; archive-safe | `packages/api/routers/forms.confirm-data.test.ts` |
| Self-issue       | idempotent, supersede, origin, archives gate, mode gate, no client overrides          | `packages/api/certificates/issue.test.ts`         |
| Invitations      | batching, idempotency per round, re-send after fixes                                  | `packages/api/notifications/*.test.ts`            |
| Requests         | one open per participant+activity, authz, resolve                                     | `packages/api/routers/certificates.authz.test.ts` |

## 9. Rollout and operations

1. **Seal first.** Deploy issues 0 and 1 before anything else, and tell organizers that reception
   and minimum-workload settings freeze after the first certificate. This is a real behaviour change
   for the current flow.
2. **Decide per event, once.** `issuance.mode` and the reception floor must be chosen before the
   first certificate; afterwards they are locked. Put that sentence in the settings UI, near the
   controls.
3. **Existing events.** The floor defaults to on and applies to events with no certificates yet.
   Check a couple of live previews before enabling `on_demand` anywhere.
4. **Pilot one event** in `on_demand` mode with a small cohort: invitation, confirmation dialog,
   self-issue, and one correction request end to end.
5. **Verify the anti-duplication story**: issue the event certificate, confirm per-activity issuance
   is blocked, revoke it, confirm the seal still holds, reopen, confirm the old code reports
   "substituído".
6. **Monitor**: `event_logs` for `certificate.self_issued`, `certificate.invitations_sent`,
   `certificate.seal_reopened`; the email status page for invitation failures; the requests tab for
   volume.

Optional global brake: `CERTIFICATES_SELF_ISSUE=off` to disable `issueMyCertificate` without a
deploy. The per-event setting remains the primary switch.

## 10. Explicit non-goals

- Recall or invalidation of already-downloaded PDFs beyond the `/validar` status.
- Reply threads, email answers or SLAs on correction requests.
- Per-activity reception configuration, or reception credit for monitors.
- Automatic re-issue when the organizer fixes attendance; the organizer re-issues explicitly.
- Removing the global account name edit (`updateUser`); the printed name stays the per-event
  `display_name`.
- Multi-language certificate text.

## 11. Settled decisions

Confirmed by Edu on 2026-02 (see "Decisions settled by Edu"): keep event scope, seal after the
first certificate, reception requires an activity.

No backward compatibility is required. The system ran one event so far and every certificate issued
to date is test data, so `event_certificates` can be wiped when the feature is finished. There is no
legacy snapshot shape to support: no `scope` migration, no compat branch in `buildWorkloadBreakdown`
for rows without a reception unit, no read fallback in `summary.ts`.

Resolved with my recommendation:

1. **Reception floor for existing events** — defaults to on for everyone. Only events with no
   certificate are affected, and none of them are real.
2. **Reopen authority** — owner only. It revokes every active certificate, so it should not be
   available to `certificates.manage` holders.
3. **Holder-issued certificates in organizer mail** — no per-issue notification. The dashboard
   counter, the audit log (`certificate.self_issued`) and the "Solicitações" tab cover it.
4. **Minimum workload copy** — the holder sees exactly how many minutes are missing, since that is
   the main trigger for a correction request.

Defaults I am taking, unless told otherwise:

- Seal compares only the listed keys, deep equality, and counts any certificate row.
- `origin` defaults to `organizer`; self-issue leaves `issuedByUserId` as the holder.
- Reception synthetic activity id is `"reception"`, title "Recepção".
- Invitations are one email per holder per round, never a digest across events.
- Requests are one open per participant + activity, message optional for `missing_activity`.

## 12. Quick reference: files to create/change

New:

- `packages/api/certificates/seal.ts` (+ test).
- `packages/api/certificates/confirm-data.ts` or the equivalent shared validation extracted from
  `routers/forms.ts`.
- `packages/api/notifications/emails/certificate-ready-to-issue.tsx`,
  `certificate-request-received.tsx`, and their previews.
- `packages/drizzle/schema/certificate-request.ts`.
- `apps/web/components/certificates/confirm-data-dialog.tsx`,
  `request-review-dialog.tsx`, `issue-certificate-dialog.tsx`.
- `apps/web/app/dashboard/certificates/requests.tsx`.
- Migration `0025_certificate_requests_and_origin.sql` (requests table + `origin` column).

Changed:

- `packages/drizzle/certificate-settings.ts` (`issuance`, `reception.requiresActivity`).
- `packages/drizzle/certificate-template.ts` (`reception` scope).
- `packages/drizzle/schema/event-certificate.ts` (`origin`), `event-log.ts` (`self_issued`,
  `invitations_sent`, `seal_reopened`, `data_confirmed`).
- `packages/api/certificates/workload.ts` (floor), `candidates.ts` (per-user narrowing, reason copy),
  `pdf.ts` (`activityTypeGender` guard), `breakdown.ts`, `summary.ts`, `issue.ts` (origin, shared
  snapshot builder).
- `packages/api/routers/certificates.ts` (seal guard, new procedures), `forms.ts` (extracted
  validation), `participants.ts` (only if the confirmation path needs a shared helper).
- `packages/api/notifications/{types,registry,triggers}.ts`.
- `apps/web/app/certificados/content.tsx`, `apps/web/app/dashboard/certificates/page.tsx`,
  `apps/web/app/dashboard/settings/certificates/page.tsx`.
- `apps/web/app/validar/[code]/page.tsx` (reception unit label).
