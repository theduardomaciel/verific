# Certificates — remote signature collection and document seal

Status: **implemented** on `feat/certificates-signatures`. O comportamento atual está em
[`../certificates-signatures-implementation.md`](../certificates-signatures-implementation.md)
(arquitetura e desvios) e [`../signatures-setup.md`](../signatures-setup.md) (como rodar e
testar). O que segue abaixo é o plano original, mantido como registro.

Scope: the third iteration of the certificate feature. Today a signature is a PNG an organizer
uploads into a library (`event_signatures`). This iteration makes the signature something the
signatory gives themselves, over a private link sent by e-mail, with identity evidence attached —
and makes the resulting PDF a digitally signed document instead of a picture of a signature on a
PDF.

Every file reference below was read in this repo. Section 2 states which decisions are still open;
section 9 lists the ones that block code.

---

## 1. What exists today

| Area                 | Current implementation                                                                                                                                                        | Consequence for this iteration                                                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signature library    | `packages/drizzle/schema/event-signature.ts` — `event_signatures` (`name`, `title`, `imageUrl`); CRUD in `packages/api/routers/signatures.ts` behind `certificates.manage`    | The signature is **organizer-authored**. Nothing binds an image to the person it depicts. This iteration adds the binding; the table itself survives.                 |
| Signature capture UI | `apps/web/components/certificates/signature-form.tsx` — name + title + PNG upload, client-side `compressImageToBudget`, `usePresignedUpload` with purpose `signature-artwork` | Reusable pieces (`compressImageToBudget`, `FileUpload`), but the flow is authenticated-organizer-only. The public flow needs its own page and its own upload purpose. |
| Upload purposes      | `packages/api/uploads.ts` — `signature-artwork` is `passthrough`, 2 MiB, **public** `cacheControl`                                                                            | A signature collected from the public cannot go into a public bucket with an unguessable-but-permanent URL. Needs a private purpose + presigned GET.                  |
| Template element     | `packages/drizzle/certificate-template.ts:172` — `image` element carries `signatureId`; the PDF draws the PNG                                                                 | There is no way to print **who** signed, **when**, or **how they were authenticated**. Needs a `signature` element type.                                              |
| PDF render           | `packages/api/certificates/certificate-pdf.ts:146` — key `certificate-pdf/{project}/{cert}/v{templateVersion}.pdf`; `pdfKey` is reused verbatim when present (line 75)        | Already effectively frozen after first render. Good foundation — signing turns "effectively" into "by contract".                                                      |
| PDF library          | `apps/web` depends on **`@libpdf/core@0.5.2`**, pinned exactly                                                                                                                | This is the load-bearing discovery of this plan. See 2.1.                                                                                                             |
| Verification         | `/validar/[code]`, `certificates/summary.ts`, `getPublicCertificateByCode`; codes from `certificates/codes.ts`                                                                | The public page is the product's authority for "is this real". The seal extends it; it does not replace it.                                                           |
| Notifications        | `packages/api/notifications/` — registry-driven, `sendNotification({ type, idempotencyKey, to, eventId, entityRefs })`, per-event toggles, daily quota, QStash retries        | `to` is an arbitrary address, so mailing an **external** signatory works without a `user` row. Confirmed at `service.ts:207`.                                         |
| Settings             | `packages/drizzle/certificate-settings.ts` — zod object in `projects.certificate_settings` jsonb                                                                              | `signaturePolicy` needs no migration. It **does** need to join `SEALED_SETTING_KEYS` (`certificates/seal.ts`).                                                        |
| Issuance gate        | `certificates/archive.ts` `assertCertificateArchiveGate`                                                                                                                      | The pattern to copy for "cannot issue until the signatures exist".                                                                                                    |
| Audit                | `event_logs`, `EVENT_LOG_TYPES` union in `packages/drizzle/schema/event-log.ts` (column is `text`)                                                                            | Add types, no migration.                                                                                                                                              |
| Rate limiting        | `certificates/rate-limit.ts` — Upstash sliding window, fail-open                                                                                                              | Needs its own limiters; the existing 30/min is for a different threat.                                                                                                |

---

## 2. Decisions this plan depends on

### 2.1 The PDF signing stack is already installed — use it (settled)

`@libpdf/core@0.5.2` is a direct dependency of `apps/web` and it is not only a renderer. Its type
declarations expose a complete AdES stack:

- `PAdESLevel = "B-B" | "B-T" | "B-LT" | "B-LTA"`, `SubFilter = "ETSI.CAdES.detached"`
- `Signer` interface, `P12Signer.create(bytes, password)`, `CryptoKeySigner`, `GoogleKmsSigner`
- `TimestampAuthority` interface + `HttpTimestampAuthority`
- `RevocationProvider` + `DefaultRevocationProvider`
- `pdf.sign({ signer, level, timestampAuthority, revocationProvider, ... })`, `pdf.addTimestamp()`,
  `pdf.addValidationData()`

This means the "higher level of security" half of the request does **not** require a new PDF
library, a Java service, or `@signpdf`. The plan targets **PAdES Baseline B-T** (signature +
RFC 3161 timestamp) with an upgrade path to **B-LT** (`addValidationData()` embeds OCSP/CRL in the
DSS) once we have a real revocation source.

Caveat to accept up front: this is a `0.x` package. Pin the exact version (already done), and keep
the seal behind `packages/api/signatures/seal-pdf.ts` so a version bump touches one file.

### 2.2 Who signs: two signatures, not one (settled)

The research is unambiguous that a platform cannot mint a _qualified_ signature (Lei 14.063/2020,
art. 4º, III requires ICP-Brasil). What it can do is two separable things, and conflating them is
how these features go wrong:

|                   | **Holder attestation**                                                                                        | **Issuer seal**                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| What it is        | The individual's electronic signature: drawn/uploaded image + identity evidence                               | A real PAdES digital signature over the certificate PDF bytes              |
| Who holds the key | Nobody — it is a recorded act                                                                                 | The platform, from an X.509 identity in secrets                            |
| Strength          | _Assinatura eletrônica_ — legally "simples", engineered to _avançada_ grade (art. 4º, II three-property test) | Verifiable by any PDF reader; tamper-evident without trusting our database |
| If it fails       | The certificate is unsigned but still issued                                                                  | The PDF is unverifiable — this is the blocking one                         |

The plan ships **both**, and the seal is the one that gets the engineering budget.

### 2.3 Open — needs a decision before phase 5

The following change what we build. Recommended answer given; flag any you disagree with.

1. **Signing identity.** (a) Self-issued X.509 via `@peculiar/x509`, free, but Adobe says "signer
   unknown" and it cannot become LTV-enabled (no revocation endpoint). (b) ICP-Brasil e-CNPJ A1,
   R$150–250/yr, publicly trusted in Adobe and in Brazilian law, and _the only option that lets the
   word "ICP-Brasil" appear on the verification page_. **Recommendation: build the interface for
   both, ship (a) to unblock, buy (b) before any real event uses this.** The code path is identical
   — both are a `.p12` plus a passphrase.
2. **Timestamp authority.** Free/public TSAs (`freetsa.org`, DigiCert, Sectigo) have no SLA.
   ICP-Brasil ACT is contracted. **Recommendation: `TIMESTAMP_AUTHORITY_URL` in env, default
   FreeTSA, and degrade to B-B with `timestampPending` when the TSA is down** — never fail issuance
   because a third party is offline. Backfill the timestamp in a job.
3. **Identity strength for the holder.** Email OTP only, or email OTP + CPF match?
   **Recommendation: email OTP mandatory (it is what makes the link non-transferable in practice —
   see 5.2), CPF optional but prompted.** A full CPF↔name bureau lookup (Serpro Datavalid, idwall)
   is a separate integration and should not gate phase 2.
4. **Per-certificate signature vs. per-event deed.** See 6.2. **Recommendation: both, with
   different jobs** — the deed is signed once per event, each certificate is signed lazily on first
   render. Never sign 10k PDFs synchronously.
5. **Biometrics / selfie.** **Recommendation: explicitly out of scope for this iteration.** Facial
   biometrics are _sensitive data_ under LGPD art. 5º, II, need specific consent (art. 11, I), a
   DPIA, and a human review path for automated rejections (art. 20). It is the largest legal cost
   in the whole feature and the smallest security gain over OTP for a participation certificate.

---

## 3. How the reference platforms do it, and what we take

Condensed from the research (sources in section 11).

|                     | D4Sign                                                                                           | Clicksign                                                                                   | DocuSign                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Auth methods        | e-mail, SMS token, WhatsApp, PIX, doc com foto, doc+selfie, vídeo selfie, ICP-Brasil, presencial | the same plus Facematch, biometria, prova de vida, IdRC                                     | e-mail access, SMS/phone, access code, knowledge-based (KBA), IDV for QES         |
| Always captured     | IP, timestamps per step, document hash, auth method                                              | **device IP on every journey regardless of method**, geolocation (consent-gated)            | IP, UA, timestamps, auth method, ESIGN disclosure acceptance                      |
| Evidence artifact   | "Certificado de assinaturas" dossier                                                             | a **Log page appended to the signed PDF**; `signed_file_checksum` via API; public validator | "Certificate of Completion" — envelope ID, signer events, IP, executed disclosure |
| Honest about limits | —                                                                                                | —                                                                                           | states the IP "might not pinpoint the exact physical location"                    |

**What we take.** The minimum bar every one of them meets:

1. verified identity of the signer (name + e-mail, optional CPF)
2. an authenticator proving exclusive control of a channel (OTP)
3. explicit intent, with the terms shown at signing time and accepted
4. document hash computed at issue
5. a trusted timestamp
6. IP + User-Agent
7. an append-only record

**What we deliberately do not take.** Selfie/liveness, geolocation-by-default, and behavioural
biometrics. Each is a LGPD liability larger than its evidentiary value for a university extension
certificate.

**What we take that they have and we lack:** the evidence travels _inside the artifact_. Clicksign
appends the log page to the PDF; DocuSign ships the Certificate of Completion with the envelope.
Our `/validar/<código>` page currently dies with the platform — a downloaded PDF that cannot be
checked offline is the single most common flaw in this class of feature.

---

## 4. Target model

```
organizer                      signatory (no account)              public
    │                                   │                              │
    │ create signature_request          │                              │
    │ (name, e-mail, cargo, templates)  │                              │
    ├────────────── e-mail ────────────►│                              │
    │        private link + "não        │                              │
    │        transferível" notice       │                              │
    │                                   │ open /assinar/<token>        │
    │                                   │ ─ identity confirm (e-mail OTP)
    │                                   │ ─ draw or upload
    │                                   │ ─ accept terms
    │                                   │ ─ (optional) hand off to phone via QR
    │◄──── certificate_signature_completed ─┤                         │
    │                                   │                              │
    │ signature lands in event_signatures                              │
    │ templates may reference it                                       │
    │ issuance unblocked (signaturePolicy=required)                    │
    │                                                                  │
    │ certificate rendered → PAdES B-T sealed → pdfKey + pdfSha256 ────┤
    │                                                                  │ /validar/<código>
```

---

## 5. The link: issuance, non-transferability, and the QR handoff

### 5.1 Token

- 32 bytes from `randomInt`/`randomBytes`, base64url. **Store only `sha256(token)`** in
  `signature_request.tokenHash`; the raw token exists in the e-mail and nowhere else.
- Lookup is by hash; comparison is `timingSafeEqual`.
- TTL `SIGNATURE_REQUEST_TTL_DAYS` (default 7), per request, shown in the e-mail.
- Re-sending mints a **new** token and revokes the old hash — one live link per request.
- Every org-level action (create / resend / revoke) writes `event_logs`.

### 5.2 What "non-transferable" actually means here

The brief asks the e-mail to _state_ that the link is non-transferable. A statement is copy; the
property has to be enforced or the sentence is a lie that costs us the dispute. Three controls make
it true, in decreasing order of strength:

1. **The OTP is the real lock.** The link alone is worthless: signing requires a code delivered to
   `signerEmail`, which the forwardee does not have. A forwarded e-mail therefore yields a page that
   refuses to proceed. This is the control the whole design leans on — and it is why OTP is not
   optional (open decision 3).
2. **Single consumer.** The first successful OTP verification binds the request to a session
   fingerprint (IP + UA hash). A later verification from a materially different fingerprint does not
   hard-fail (mobile networks roam; that would lock out legitimate users) — it appends a
   `fingerprint_changed` evidence row, re-requires OTP, and surfaces a warning to the organizer on
   the dashboard. Reuse after `signed` is `token_reuse_suspected` and is a hard block.
3. **Explicit acceptance.** The signing page shows the same sentence the e-mail shows — "este link é
   pessoal e intransferível" — and the acceptance is an evidence row with timestamp and IP.

Tell the organizer the residual risk in the UI: a forwarded link plus a shared mailbox still works.
That is true of D4Sign and Clicksign too; nobody solves it without an identity tier.

### 5.3 Preventing mail-scanner auto-signing

Corporate security gateways and link-preview bots issue `GET` on every URL in an e-mail. A
`GET` must never authenticate, advance state, or consume the token. Consequences:

- `GET /assinar/<token>` renders a shell plus a summary fetched by a read-only procedure that
  records `link_viewed` but changes no state machine value and does not extend the TTL.
- Every state transition is a `POST` through tRPC: `requestOtp`, `verifyOtp`, `submitSignature`.
- No mutation runs on `GET`, including in the handoff claim path (5.4).

### 5.4 QR handoff (desktop → phone)

The requirement is "the page also displays a QR code, should the user prefer to sign using their
phone screen". The naive implementation — put the signing URL in the QR — _breaks 5.2_: a
photograph of the screen becomes a transferable credential. The correct flow hands over a
**session**, not the right to sign.

```
desktop POST signatureHandoff.create(requestIdToken)
        → { handoffId, code, deviceSecret }        // deviceSecret stays in memory, never in the QR

QR encodes  https://<app>/assinar/h/<code>          // code = 8 chars, 120 s TTL

phone opens it → server validates code, marks claimed,
                 sets a short-lived, request-scoped handoff cookie,
                 then STILL requires the e-mail OTP before signing

desktop polls handoff.status(handoffId, deviceSecret) → pending | claimed | consumed | expired
        on consumed: desktop shows "Assinado no celular" and stops offering the form
```

Controls: code is single-use via `UPDATE ... WHERE status='pending' RETURNING`; 120 s TTL; bound to
`requestId`; the desktop must present `deviceSecret` to poll; **claiming does not consume** — only a
completed signature does, so an accidental scan is recoverable; rate-limited per request and per IP.

Generation: `qrcode.react@4.2.0` is already a dependency (client-side, SVG, no server round trip).

---

## 6. Data model

New file `packages/drizzle/schema/signature-request.ts`, registered in
`packages/drizzle/schema/index.ts`. Migration via `pnpm db:generate`.

### 6.1 `signature_request`

One row per person asked to sign, per event.

```
id                uuid pk
project_id        uuid → project (cascade)
signer_name       text notNull
signer_title      text                    -- cargo, printed next to the signature
signer_email      text notNull            -- normalized lower-case
signer_cpf        text                    -- 11 digits, nullable
signer_user_id    uuid → user (set null)  -- optional: signer may already have an account
template_ids      uuid[] notNull default '{}'  -- empty = every event-scope template
role              text notNull            -- coordinator | director | teacher | ...
status            text notNull default 'pending'
                  -- pending | sent | viewed | authenticated | signed | declined | expired | revoked
token_hash        text notNull
token_expires_at  instant notNull
otp_hash          text
otp_expires_at    instant
otp_attempts      integer notNull default 0
auth_method       text                    -- email_otp | none (what was actually used)
sent_at           instant
first_viewed_at   instant
signed_at         instant
declined_at       instant
decline_reason    text
signature_id      uuid → event_signature (set null)  -- the library row produced
created_by_user_id uuid → user (set null)
created_at / updated_at
```

Indexes: `(project_id, status)`, unique `(project_id, signer_email)` **where status is live** — the
same person must not be asked twice for the same event at the same time. Unique `token_hash`.

### 6.2 `signature_evidence` — append-only, hash-chained

```
id          uuid pk
request_id  uuid → signature_request (cascade)
seq         integer notNull
type        text notNull
            -- link_issued | link_viewed | otp_requested | otp_verified | otp_failed
            -- | fingerprint_changed | consent_accepted | signature_captured
            -- | handoff_created | handoff_claimed | completed | declined | revoked
ip          text
user_agent  text
payload     jsonb notNull default '{}'   -- never secrets; hashes and non-sensitive scalars
prev_hash   text notNull
hash        text notNull                 -- sha256(canonical({seq,type,ip,ua,payload,prevHash}))
created_at  instant notNull
unique (request_id, seq)
```

`prev_hash` of the first row is 64 zeros. **No `UPDATE`, no `DELETE`** — enforced by convention plus
a test that greps the query builders, and by never exposing a mutation that writes here. Rows are
written in the same transaction as the state change they describe.

Honest framing for the docs and the verification page: this chain makes tampering _detectable given
a previously published hash_; it is not cryptographic proof, because we hold the database. The
proof is the PAdES seal (section 7).

### 6.3 `signature_handoff`

```
id                 uuid pk
request_id         uuid → signature_request (cascade)
code_hash          text notNull unique
device_secret_hash text notNull
status             text notNull default 'pending'   -- pending | claimed | consumed | expired
expires_at         instant notNull
claimed_at / consumed_at
created_at
```

### 6.4 Changes to existing tables

| Table                                   | Change                                                                                                                             | Why                                                                                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event_signatures`                      | `+ source_request_id uuid → signature_request (set null)`, `+ evidence_hash text`, `+ auth_method text`                            | Distinguishes an organizer-uploaded PNG from a signatory's own signature. The library UI must show which is which — an unverified uploaded image and a collected signature are not the same artifact. |
| `event_certificates`                    | `+ pdf_sha256 text`, `+ sealed_at instant`, `+ seal_kind text`, `+ seal_warnings jsonb`                                            | The hash is what the verification page recomputes and what the deed commits to.                                                                                                                       |
| `projects.certificate_settings` (jsonb) | `+ signaturePolicy: { mode: "none" \| "required", enforceOnIssue: boolean }`                                                       | No migration. Must join `SEALED_SETTING_KEYS`.                                                                                                                                                        |
| `EVENT_LOG_TYPES`                       | `+ certificate.signature_requested`, `certificate.signature_collected`, `certificate.signature_declined`, `certificate.pdf_sealed` | No migration, but `docs/permissions.md`-style documentation and the logs UI label map need the new keys.                                                                                              |

### 6.5 The `signature` template element

`certificateTemplateElementSchema` in `packages/drizzle/certificate-template.ts` gains an additive
branch. The parser is already tolerant (`parseCertificateTemplateLayout` falls back to defaults), so
existing layouts are unaffected.

```
type: "signature"
signatureId:   uuid
showName:      boolean  default true
showTitle:     boolean  default true
showTimestamp: boolean  default true    -- "Assinado eletronicamente em 03/05/2026 14:22 (UTC-3)"
showEvidence:  boolean  default true    -- "SHA-256 4f3a…c19e · verificável em /validar/<código>"
```

Two rendering contexts: an `event_signature` produced by a `signature_request` renders full detail;
one uploaded by an organizer renders the image plus name/title and **no** "assinado
eletronicamente" line, because it was not. That distinction is the whole point of the feature and
must be visible on the document.

---

## 7. The seal: PAdES signature over the certificate PDF

### 7.1 Shape

New `packages/api/signatures/signing-identity.ts`:

```ts
export interface SigningIdentity {
	signer: Signer; // @libpdf/core, from P12Signer.create()
	certificateDer: Uint8Array;
	fingerprintSha256: string; // hex, shown on /validar and in the deed
	commonName: string;
	notAfter: Date;
	kind: "icp_brasil" | "self_issued";
}
export async function loadSigningIdentity(): Promise<SigningIdentity>;
```

Sources, in order: `SIGNING_IDENTITY_P12` (base64) + `SIGNING_IDENTITY_PASSPHRASE` from env;
otherwise a documented `pnpm tsx scripts/dev-signing-identity.ts` that mints a self-issued cert for
local development. **Production must throw, not silently self-issue** — a self-issued seal in
production is a support incident waiting for its first complaint.

New `packages/api/signatures/seal-pdf.ts`:

```ts
export async function sealCertificatePdf(
	bytes: Uint8Array,
): Promise<SealResult> {
	const pdf = await PDF.load(bytes);
	const identity = await loadSigningIdentity();
	const tsa = env.TIMESTAMP_AUTHORITY_URL
		? new HttpTimestampAuthority(env.TIMESTAMP_AUTHORITY_URL)
		: undefined;
	try {
		const { bytes: signed } = await pdf.sign({
			signer: identity.signer,
			level: tsa ? "B-T" : "B-B",
			timestampAuthority: tsa,
			subFilter: "ETSI.CAdES.detached",
			reason: "Certificado emitido por <evento>",
			location: "<instituição>",
			signingTime: sealedAt,
		});
		return { bytes: signed, kind: tsa ? "B-T" : "B-B", warnings: [] };
	} catch (e) {
		/* TSA down → retry at B-B, record warning */
	}
}
```

`seal_kind` stores what actually happened (`B-B`, `B-T`, `B-LT`) so the verification page never
over-claims. `seal_warnings` stores `SignWarning[]`.

### 7.2 Where it runs, and the freeze

Current path: `certificate-pdf.ts:146` builds `.../v{templateVersion}.pdf`, `:75` reuses `pdfKey`
verbatim. Signing slots in between render and `putObject` (`:155`).

The contract changes and must be written down for the next reader:

> Once a certificate PDF is sealed it is **final**. `pdfKey` is never overwritten, `templateVersion`
> is recorded, and any change — typo in a name, a template edit — requires revoke + reissue, which
> already has plumbing (`reissue`, `supersededByCertificateId`).

This is stricter than today, where a `templateVersion` bump would produce a new key and a new
render. It has to be stricter, because a sealed PDF is a signed promise. Certificates rendered
before this feature ships stay unsigned; `seal_kind` is null and the verification page says
"emitido antes do selo digital" rather than pretending.

### 7.3 Cost

One PDF render + one TSA round trip per certificate. The existing render pipeline is already
asynchronous (`apps/web/app/api/jobs/certificate-render`, QStash, `maxDuration = 60`).
`processCertificateExportItem` in `packages/api/certificates/exports.ts` gains a seal step. TSA
latency (~200–800 ms) is acceptable in a job that already renders a PDF; it is not acceptable inline
in the download route, so the download route keeps serving `pdfKey` and triggers a job on miss.

Bulk export of 10k certificates therefore becomes 10k TSA calls. Mitigation, in order:
(1) the TSA token is the only new network cost and it is per-document by necessity;
(2) if it proves slow, seal at export-batch granularity with a **deed** (7.4) and leave individual
PDFs at B-B, upgrading on demand.

### 7.4 The deed (termo de assinaturas)

A new generated PDF per event, listing every signature request, its signer, role, auth method,
timestamps, the evidence chain head, and a Merkle root over the `pdf_sha256` of every certificate in
the event. Sealed with the same identity.

It is the artifact that makes "the certificates of this event were signed by these people, and here
is the tamper-evident proof" a single checkable download — which is what a HR department actually
asks for. It also decouples "prove the event was signed" from "sign every PDF", so a TSA outage
degrades the deed and not the certificates.

Sent to the organizer (`certificate_signature_deed_ready`) and linked from the dashboard and from
`/validar/<código>` alongside the individual certificate.

### 7.5 Publishing the identity so third parties can check

New route `apps/web/app/.well-known/verific-signing-cert.pem/route.ts` (and a `.crt` alias) serving
the der→pem of `certificateDer`, plus copy-and-paste instructions on `/validar` for adding it to
Adobe's Trusted Identities. Without this, "assinado digitalmente" is unverifiable outside our site.
With it, a sceptical recipient can validate offline.

Also publish a daily Merkle root of all seal hashes at `/.well-known/seal-log/<YYYY-MM-DD>.json`.
Cheap, and it is what makes back-dating detectable.

---

## 8. Phases

Each phase is independently shippable and has an acceptance criterion that can be tested.

### Phase 1 — data model, no UI

Schema files, migration, `event-signature` columns, `EVENT_LOG_TYPES`, settings key, seal keys.
`signaturePolicy` added to `SEALED_SETTING_KEYS` with a label.

**Accept when:** `pnpm db:generate` produces one migration; `pnpm typecheck` and `pnpm test` pass;
the migration applies to a seeded DB and rolls back cleanly.

### Phase 2 — the public signing page

`/assinar/<token>`: identity confirm → OTP → draw or upload → accept → done.
Components: `signature-pad.tsx` (new `signature_pad@5.x` dependency, ~13 kB, PointerEvents, HiDPI;
wrap it rather than adding `react-signature-canvas`, which is unmaintained), `signature-capture-form.tsx`.
Public tRPC router in `routers/signing.ts` using `publicProcedure` — **not** `protectedProcedure`, and
`archiveFreezeMiddleware` must not block it (archived event ≠ unsigned certificate: if the event is
archived the request is expired instead, decided in phase 3).
New private upload purpose `signature-captured` (2 MiB, PNG/JPEG, `no-store`, presigned GET) plus a
`sharp` normalization step: re-encode to PNG, trim whitespace, cap at 1200×400.
Accessibility: keyboard-entry fallback (typed name rendered to PNG) and the image-upload path both
satisfy WCAG 2.5.1; the canvas alone does not.

**Accept when:** a link can be opened, OTP'd, signed and stored end to end against a local DB;
evidence rows are chained and contiguous; a replayed `GET` changes nothing; a second `verifyOtp`
after completion is rejected; the captured PNG renders legibly at 300 DPI in the PDF.

### Phase 3 — e-mail, reminders, dashboard

Four notification types (`certificate_signature_requested`, `_reminder`, `_completed`,
`_deed_ready`) and `signature_otp` (transactional, not disableable), 4 e-mail templates under
`packages/api/notifications/emails/`, `urls.ts` helpers, preview props, `previews.test.ts` fixtures,
and the registry entries.
The requested e-mail **must** carry, verbatim: the personal/non-transferable sentence, the expiry
date, who is asking, what is being signed, the list of data collected (LGPD art. 9º), and "the
organization will never ask for this code by phone".
Dashboard: `signature-requests-card.tsx` + `signature-request-dialog.tsx`, wired into
`apps/web/app/dashboard/certificates/signatures/page.tsx` above the existing library, with status,
resend, revoke, copy-link.
Sweep job for expiry + reminder (`apps/web/app/api/jobs/signature-request-sweep`, or fold into
`/api/cron/sweep`).

**Accept when:** an external address receives a working link; the rendered HTML and text both contain
the non-transferable sentence (asserted in a test); resend rotates the token and the old link 404s;
expiry flips status and stops the page.

### Phase 4 — template element and issuance gate

`signature` element in the layout schema, rendering in `certificates/certificate-pdf.ts` (both
contexts, 6.5), editor control in the templates page, `assertCertificateSignatureGate` in
`certificates/` mirroring `archive.ts`, called from the same place `assertCertificateArchiveGate` is.

**Accept when:** a template with a `signature` element referencing a _collected_ signature renders
the evidence line, and one referencing an _uploaded_ image does not; issuing is refused with a
readable message while a required request is `pending`; the refusal is covered by a test.

### Phase 5 — the seal

`signing-identity.ts`, `seal-pdf.ts`, `pdf_sha256`/`sealed_at`/`seal_kind`/`seal_warnings`, seal
step inside `processCertificateExportItem`, TSA env, self-issued dev bootstrap script, `.well-known`
route, Merkle root job.

**Accept when:** a rendered certificate opens in Adobe showing the signature and "document has not
been modified since the signature was applied" (identity unknown is expected for a self-issued
cert — record that in the phase notes); `pdf_sha256` matches the stored bytes byte-for-byte; with the
TSA URL pointed at a black hole, sealing still completes at B-B and records a warning; a tampered
byte in the stored PDF fails the hash check on `/validar`.

### Phase 6 — verification surface and docs

`/validar/[code]`: seal block (kind, signer CN, fingerprint, RFC 3161 time), holder-attestation
block (who, how, when), `pdf_sha256` with a "compare this with your file" affordance,
`sha256sum` instructions, download of the public cert, and the honest disclaimer that a self-issued
seal is not ICP-Brasil qualified. Link to the deed.
`docs/certificates-privacy.md` gains a section on signature collection: what is stored, why, for how
long, and how to exercise LGPD rights. `docs/email-notifications.md` gains the four types.

**Accept when:** a stranger with only the PDF and the printed code can reach a page that tells them
whether the file is intact, who signed it, and when — and can do the hash comparison themselves.

---

## 9. Blocking decisions

Repeating section 2.3 as a checklist, because phases 2 and 5 cannot start without them:

1. Self-issued now / ICP-Brasil before first real event? _(recommended: both paths, ship self-issued)_
2. Which TSA, and is a free one acceptable for production? _(recommended: env-configurable, FreeTSA default, degrade to B-B)_
3. Email OTP only, or OTP + CPF match? _(recommended: OTP mandatory, CPF optional)_
4. Confirm selfie/biometrics are out of scope _(recommended: out)_

---

## 10. Risks

| Risk                                                      | Likelihood     | Mitigation                                                                                                                                        |
| --------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@libpdf/core` 0.x breaks an API on a minor bump          | Medium         | Exact version pin (already the case), seal isolated in `seal-pdf.ts`, a fixture PDF signed in CI so a bump fails the build rather than production |
| TSA downtime blocks issuance                              | Medium         | Degrade to B-B, record `seal_warnings`, backfill timestamp in a job                                                                               |
| "Non-transferable" claimed but a forwarded link works     | Low (with OTP) | OTP is the enforcement; the residual risk is stated to the organizer, not hidden                                                                  |
| Signing freezes PDFs and someone expects an edit to apply | High           | Explicit contract in 7.2, revoke+reissue is the documented path, `/validar` shows the seal date                                                   |
| Seal over-promised as ICP-Brasil                          | Medium         | `seal_kind` on the document and the page; the disclaimer is part of the acceptance criteria of phase 6                                            |
| Public signing endpoint abused                            | Medium         | Dedicated limiters (per token, per IP, per e-mail), launch-attempt lockout, Turnstile on the OTP form, `Retry-After`                              |
| LGPD complaint over IP/UA retention                       | Low            | Purpose-limited, disclosed in the e-mail and on the page, stated retention, no biometrics, no geolocation by default                              |
| Evidence chain mistaken for a signature                   | Medium         | Docs and page say plainly it is audit evidence, and the PAdES seal is the cryptographic part                                                      |
| QR handoff photographed and reused                        | Low            | QR carries a 120 s single-use session code, never the request token; OTP still required on the phone (5.4)                                        |

---

## 11. Sources

Legal: [MP 2.200-2/2001](https://www.planalto.gov.br/ccivil_03/mpv/antigas_2001/2200-2.htm) ·
[Lei 14.063/2020](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm) ·
[Decreto 10.543/2020](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/decreto/D10543.htm) ·
[ANPD — guia de legítimo interesse](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_legitimo_interesse.pdf/@@display-file/file)

Standards: [ETSI EN 319 142-1 (PAdES)](https://www.etsi.org/deliver/etsi_en/319100_319199/31914201/01.01.01_60/en_31914201v010101p.pdf) ·
[ITI DOC-ICP-15.03 (IN 03/2021)](https://www.gov.br/iti/pt-br/assuntos/legislacao/documentos-principais/IN2021_03_DOCICP15.03_compilada.pdf) ·
[ITI DOC-ICP-11 (carimbo do tempo)](https://www.gov.br/iti/pt-br/central-de-conteudo/doc-icp-11-v-1-0-pdf) ·
[SERPRO — API Carimbo do Tempo (demo)](https://doc-apitimestamp.estaleiro.serpro.gov.br/demonstracao/) ·
[Adobe AATL](https://helpx.adobe.com/acrobat/kb/approved-trust-list1.html)

Vendors: [D4Sign — autenticações](https://ajuda.d4sign.com.br/autentica%C3%A7%C3%B5es) ·
[D4Sign — trilha de auditoria](https://blog.d4sign.com.br/trilha-de-auditoria/) ·
[Clicksign — autenticações](https://www.clicksign.com/en/autenticacoes) ·
[Clicksign — log no documento assinado](https://ajuda.clicksign.com/article/230-log-presente-nos-documentos-assinados) ·
[Clicksign — validador público](https://document-validator.clicksign.com/) ·
[DocuSign — Certificate of Completion](https://support.docusign.com/s/document-item?language=en_US&bundleId=oeq1643226594604&topicId=gpa1578456339545.html) ·
[DocuSign — standards-based signatures](https://www.docusign.com/sites/default/files/DocuSign_Standards_Based_Signatures.pdf)
