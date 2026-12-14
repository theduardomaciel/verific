import "server-only";
import { createHash } from "node:crypto";

import { db } from "@verific/drizzle";
import {
	CERTIFICATE_REQUEST_REASON_LABELS,
	type CertificateRequestReason,
} from "@verific/drizzle/certificate-requests";
import { and, eq, isNull } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	activityWaitlist,
	eventCertificate,
	participant,
	certificateRequest,
	participantOnActivity,
	project,
	signatureRequest,
	user,
} from "@verific/drizzle/schema";
import { eventTimeZone } from "@verific/drizzle/time";

import { eventDisplayName } from "../certificates/candidates";
import { groupCertificateCode } from "../certificates/codes";
import { formatWorkloadMinutes } from "../certificates/format";
import { buildHolderCertificateOffer } from "../certificates/holder-offer";
import { authMethodLabel } from "../signatures/labels";
import { isLiveStatus as isSignatureRequestLive } from "../signatures/requests";
import { buildSignatureToken } from "../signatures/tokens";
import {
	CERTIFICATE_AVAILABLE_VERSION,
	certificateAvailablePreviewProps,
	certificateAvailableSubject,
	renderCertificateAvailable,
} from "./emails/certificate-available";
import {
	CERTIFICATE_MINIMUM_NOT_MET_VERSION,
	certificateMinimumNotMetPreviewProps,
	certificateMinimumNotMetSubject,
	renderCertificateMinimumNotMet,
} from "./emails/certificate-minimum-not-met";
import {
	CERTIFICATE_READY_TO_ISSUE_VERSION,
	certificateReadyToIssuePreviewProps,
	certificateReadyToIssueSubject,
	renderCertificateReadyToIssue,
} from "./emails/certificate-ready-to-issue";
import {
	CERTIFICATE_REQUEST_RECEIVED_VERSION,
	certificateRequestReceivedPreviewProps,
	certificateRequestReceivedSubject,
	renderCertificateRequestReceived,
} from "./emails/certificate-request-received";
import {
	CERTIFICATE_SIGNATURE_COMPLETED_VERSION,
	certificateSignatureCompletedPreviewProps,
	certificateSignatureCompletedSubject,
	renderCertificateSignatureCompleted,
} from "./emails/certificate-signature-completed";
import {
	CERTIFICATE_SIGNATURE_OTP_VERSION,
	certificateSignatureOtpPreviewProps,
	certificateSignatureOtpSubject,
	renderCertificateSignatureOtp,
} from "./emails/certificate-signature-otp";
import {
	CERTIFICATE_SIGNATURE_REMINDER_VERSION,
	certificateSignatureReminderPreviewProps,
	certificateSignatureReminderSubject,
	renderCertificateSignatureReminder,
} from "./emails/certificate-signature-reminder";
import {
	CERTIFICATE_SIGNATURE_REQUESTED_VERSION,
	certificateSignatureRequestedPreviewProps,
	certificateSignatureRequestedSubject,
	renderCertificateSignatureRequested,
} from "./emails/certificate-signature-requested";
import {
	EVENT_REGISTRATION_CONFIRMATION_VERSION,
	eventRegistrationConfirmationPreviewProps,
	eventRegistrationConfirmationSubject,
	renderEventRegistrationConfirmation,
} from "./emails/event-registration-confirmation";
import { sanitizeLogoUrl } from "./emails/layout";
import {
	EMAIL_QUOTA_WARNING_VERSION,
	emailQuotaWarningPreviewProps,
	emailQuotaWarningSubject,
	renderEmailQuotaWarning,
} from "./emails/organizer-emails";
import {
	ACTIVITY_CANCELLED_VERSION,
	ACTIVITY_ENROLLMENT_CANCELLED_VERSION,
	ACTIVITY_ENROLLMENT_CONFIRMED_VERSION,
	ACTIVITY_ENROLLMENT_REMOVED_VERSION,
	ACTIVITY_UPDATED_VERSION,
	ACTIVITY_WAITLIST_PROMOTED_VERSION,
	ACTIVITY_WAITLISTED_VERSION,
	ACTIVITY_WAITLIST_OFFERED_VERSION,
	ACTIVITY_WAITLIST_OFFER_REVOKED_VERSION,
	ACTIVITY_WAITLIST_REMOVED_VERSION,
	activityCancelledPreviewProps,
	activityCancelledSubject,
	activityEnrollmentCancelledPreviewProps,
	activityEnrollmentCancelledSubject,
	activityEnrollmentConfirmedPreviewProps,
	activityEnrollmentConfirmedSubject,
	activityEnrollmentRemovedPreviewProps,
	activityEnrollmentRemovedSubject,
	activityUpdatedPreviewProps,
	activityUpdatedSubject,
	activityWaitlistOfferedPreviewProps,
	activityWaitlistOfferedSubject,
	activityWaitlistOfferRevokedPreviewProps,
	activityWaitlistOfferRevokedSubject,
	activityWaitlistPromotedPreviewProps,
	activityWaitlistPromotedSubject,
	activityWaitlistRemovedPreviewProps,
	activityWaitlistRemovedSubject,
	activityWaitlistedPreviewProps,
	activityWaitlistedSubject,
	renderActivityCancelled,
	renderActivityEnrollmentCancelled,
	renderActivityEnrollmentConfirmed,
	renderActivityEnrollmentRemoved,
	renderActivityUpdated,
	renderActivityWaitlistOffered,
	renderActivityWaitlistOfferRevoked,
	renderActivityWaitlistPromoted,
	renderActivityWaitlistRemoved,
	renderActivityWaitlisted,
	EVENT_REGISTRATION_REMOVED_VERSION,
	eventRegistrationRemovedPreviewProps,
	eventRegistrationRemovedSubject,
	renderEventRegistrationRemoved,
} from "./emails/participant-emails";
import {
	PROJECT_CONTRIBUTOR_ADDED_VERSION,
	projectContributorAddedPreviewProps,
	projectContributorAddedSubject,
	renderProjectContributorAdded,
} from "./emails/project-contributor-added";
import {
	PROJECT_CONTRIBUTOR_REMOVED_VERSION,
	projectContributorRemovedPreviewProps,
	projectContributorRemovedSubject,
	renderProjectContributorRemoved,
} from "./emails/project-contributor-removed";
import {
	PROJECT_DELETED_VERSION,
	projectDeletedPreviewProps,
	projectDeletedSubject,
	renderProjectDeleted,
} from "./emails/project-deleted";
import {
	formatActivitySessionsText,
	formatDateText,
	formatDeadlineText,
	formatEventDateText,
} from "./format";
import {
	activityUrl,
	adminEmailsUrl,
	emailUrl,
	eventUrl,
	profileUrl,
	signatureRequestUrl,
	signatureRequestsDashboardUrl,
} from "./urls";

import type { RenderedTemplate } from "./templates";
import type { EntityRefs, NotificationType, SkipReason } from "./types";

export type NotificationAudience = "participant" | "organizer";
export type NotificationCategory = "transactional" | "optional";
export type NotificationScope = "event" | "activity";

export type ValidationResult = { ok: true } | { ok: false; reason: SkipReason };

/** Per-batch cache so bulk sends do not reload activity/event per row. */
export interface SharedProject {
	id: string;
	name: string;
	url: string;
	address: string | null;
	startDate: Date;
	endDate: Date;
	largeLogoDarkUrl: string | null;
	ownerId: string;
}

export interface SharedActivity {
	id: string;
	name: string;
	address: string | null;
	cancelledAt: Date | null;
	project: SharedProject;
	sessions: Array<{
		startsAt: Date;
		endsAt: Date;
		address: string | null;
	}>;
}

export interface BuildContext {
	activities: Map<string, SharedActivity>;
	projects: Map<string, SharedProject>;
}

export function createBuildContext(): BuildContext {
	return { activities: new Map(), projects: new Map() };
}

export interface NotificationTypeDefinition {
	key: NotificationType;
	audience: NotificationAudience;
	category: NotificationCategory;
	/** Event-level types appear in the "evento" group of the settings UI. */
	scope: NotificationScope;
	defaultEnabled: boolean;
	/** pt-BR description shown in the per-event settings toggles. */
	description: string;
	/** Refs this type reads; documented in the settings/admin surfaces. */
	entityRefs: readonly string[];
	/** Human-readable idempotency key format (documentation + tests). */
	idempotencyKeyFormat: string;
	buildIdempotencyKey(refs: EntityRefs): string;
	validate(refs: EntityRefs): Promise<ValidationResult>;
	/**
	 * Rebuilds the template props from `entityRefs`.
	 *
	 * Ausente quando o e-mail carrega um **segredo efêmero** (o código de
	 * assinatura): aí as props vêm prontas de `sendNotificationNow` e não há
	 * como reconstruí-las depois, o que é o ponto. `payloadMode: "supplied"`
	 * marca esses tipos.
	 */
	buildProps?(
		refs: EntityRefs,
		ctx?: BuildContext,
	): Promise<Record<string, unknown>>;
	/**
	 * `derived` (padrão): `buildProps` reconstrói as props a qualquer momento.
	 * `supplied`: as props são passadas no envio e morrem com ele.
	 */
	payloadMode?: "derived" | "supplied";
	subject(props: Record<string, unknown>): string;
	render(props: Record<string, unknown>): Promise<RenderedTemplate>;
	/** Current template version written to the notification row. */
	templateVersion: string;
	/** Sample props for the dev preview script and registry tests. */
	previewProps: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Ref helpers                                                         */
/* ------------------------------------------------------------------ */

/** Thrown at creation time when `entityRefs` is missing or malformed. */
export class InvalidEntityRefsError extends Error {
	readonly notificationType: string;
	readonly issues: readonly string[];

	constructor(type: string, issues: readonly string[]) {
		super(
			`[notifications] ${type}: refs de entidade inválidos — ${issues.join("; ")}.`,
		);
		this.name = "InvalidEntityRefsError";
		this.notificationType = type;
		this.issues = issues;
	}
}

/**
 * Validates `entityRefs` against the refs declared for the type — the same
 * names the processing step reads through requiredString/optionalString, so
 * the declaration in the registry is the single source of truth. Throws
 * `InvalidEntityRefsError` listing every issue before any row is inserted.
 * Unknown types are ignored here (they become `unsupported_type` later).
 */
export function validateEntityRefs(type: string, refs: EntityRefs): void {
	const definition = getNotificationDefinition(type);
	if (!definition) return;

	const issues: string[] = [];
	const declared = new Set<string>();
	for (const entry of definition.entityRefs) {
		const optional = entry.endsWith("?");
		const name = optional ? entry.slice(0, -1) : entry;
		declared.add(name);

		const value = refs[name];
		if (value === undefined) {
			if (!optional) issues.push(`faltando "${name}"`);
			continue;
		}
		if (value === null) {
			issues.push(`"${name}" é null`);
			continue;
		}
		if (
			typeof value !== "string" &&
			typeof value !== "number" &&
			typeof value !== "boolean"
		) {
			issues.push(`"${name}" deve ser um valor escalar`);
			continue;
		}
		if (typeof value === "string" && value.trim() === "") {
			issues.push(`"${name}" está vazio`);
		}
	}
	for (const key of Object.keys(refs)) {
		if (!declared.has(key)) issues.push(`ref desconhecida "${key}"`);
	}
	if (issues.length > 0) throw new InvalidEntityRefsError(type, issues);
}

function requiredString(refs: EntityRefs, key: string): string {
	const value = refs[key];
	if (typeof value !== "string" || value.trim() === "") {
		throw new Error(
			`[notifications] missing required entityRef "${key}" (got ${String(value)}).`,
		);
	}
	return value;
}

function optionalString(refs: EntityRefs, key: string): string | undefined {
	const value = refs[key];
	return typeof value === "string" && value.trim() !== ""
		? value.trim()
		: undefined;
}

function optionalNumber(refs: EntityRefs, key: string): number | undefined {
	const value = refs[key];
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
}

/** Stable JSON (sorted keys) for hashing props without storing them. */
export function stableStringify(value: unknown): string {
	if (value === null || typeof value !== "object")
		return JSON.stringify(value);
	if (Array.isArray(value)) {
		return `[${value.map((item) => stableStringify(item)).join(",")}]`;
	}
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return `{${entries
		.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
		.join(",")}}`;
}

/** sha256 of the props used in an attempt. Audit only; props are not stored. */
export function hashProps(props: Record<string, unknown>): string {
	return createHash("sha256").update(stableStringify(props)).digest("hex");
}

/**
 * Email-safe logo prop from the project's dark wide logo. Sanitized here so
 * the WebP warning surfaces in the send path (the layout sanitizes again as
 * a safety net; when the logo is unusable, the header falls back to text).
 */
/* ------------------------------------------------------------------ */
/* Convite de assinatura                                              */
/* ------------------------------------------------------------------ */

/**
 * Carrega o pedido de assinatura para montar props ou validar o envio.
 *
 * Fica aqui, e não em `signatures/requests.ts`, porque o registry só precisa
 * da linha crua — importar o módulo de operações do organizador traria
 * `recordEvent` e o portão de emissão para dentro do caminho de e-mail.
 */
async function loadSignatureRequestRow(requestId: string) {
	const rows = await db
		.select()
		.from(signatureRequest)
		.where(eq(signatureRequest.id, requestId));
	return rows[0] ?? null;
}

function logoRef(
	logoUrl: string | null | undefined,
	eventId?: string,
): { logoUrl?: string } {
	const trimmed = logoUrl?.trim();
	if (!trimmed) return {};
	const sanitized = sanitizeLogoUrl(trimmed);
	if (!sanitized) {
		if (/\.webp([?#]|$)/i.test(trimmed)) {
			console.warn(
				`[notifications] logo horizontal escuro é WebP e não pode ir no e-mail; reenvie como PNG${eventId ? ` (evento ${eventId})` : ""}.`,
			);
		}
		return {};
	}
	return { logoUrl: sanitized };
}

/* ------------------------------------------------------------------ */
/* Shared loaders                                                      */
/* ------------------------------------------------------------------ */

function projectToShared(row: {
	id: string;
	name: string;
	url: string;
	address: string | null;
	startDate: Date;
	endDate: Date;
	largeLogoDarkUrl: string | null;
	ownerId: string;
}): SharedProject {
	return {
		id: row.id,
		name: row.name,
		url: row.url,
		address: row.address,
		startDate: row.startDate,
		endDate: row.endDate,
		largeLogoDarkUrl: row.largeLogoDarkUrl,
		ownerId: row.ownerId,
	};
}

/** Loads activity + project + sessions in ONE query. */
export async function loadSharedActivity(
	activityId: string,
	ctx?: BuildContext,
): Promise<SharedActivity | null> {
	const cached = ctx?.activities.get(activityId);
	if (cached) return cached;
	const rows = await db
		.select({
			id: activity.id,
			name: activity.name,
			address: activity.address,
			cancelledAt: activity.cancelledAt,
			projectId: project.id,
			projectName: project.name,
			projectUrl: project.url,
			projectAddress: project.address,
			projectStartDate: project.startDate,
			projectEndDate: project.endDate,
			projectLogoDarkUrl: project.largeLogoDarkUrl,
			projectOwnerId: project.ownerId,
			sessionStartsAt: activitySession.startsAt,
			sessionEndsAt: activitySession.endsAt,
			sessionAddress: activitySession.address,
		})
		.from(activity)
		.innerJoin(project, eq(project.id, activity.projectId))
		.leftJoin(activitySession, eq(activitySession.activityId, activity.id))
		.where(eq(activity.id, activityId));
	const first = rows[0];
	if (!first) return null;
	const shared: SharedActivity = {
		id: first.id,
		name: first.name,
		address: first.address,
		cancelledAt: first.cancelledAt,
		project: projectToShared({
			id: first.projectId,
			name: first.projectName,
			url: first.projectUrl,
			address: first.projectAddress,
			startDate: first.projectStartDate,
			endDate: first.projectEndDate,
			largeLogoDarkUrl: first.projectLogoDarkUrl,
			ownerId: first.projectOwnerId,
		}),
		sessions: rows
			.filter((row) => row.sessionStartsAt && row.sessionEndsAt)
			.map((row) => ({
				startsAt: row.sessionStartsAt!,
				endsAt: row.sessionEndsAt!,
				address: row.sessionAddress,
			})),
	};
	ctx?.activities.set(activityId, shared);
	return shared;
}

async function loadSharedProject(
	projectId: string,
	ctx?: BuildContext,
): Promise<SharedProject> {
	const cached = ctx?.projects.get(projectId);
	if (cached) return cached;
	const rows = await db
		.select({
			id: project.id,
			name: project.name,
			url: project.url,
			address: project.address,
			startDate: project.startDate,
			endDate: project.endDate,
			largeLogoDarkUrl: project.largeLogoDarkUrl,
			ownerId: project.ownerId,
		})
		.from(project)
		.where(eq(project.id, projectId));
	const row = rows[0];
	if (!row) {
		throw new Error(`[notifications] project ${projectId} not found.`);
	}
	const shared = projectToShared(row);
	ctx?.projects.set(projectId, shared);
	return shared;
}

async function getSharedActivity(
	activityId: string,
	ctx?: BuildContext,
): Promise<SharedActivity | null> {
	return loadSharedActivity(activityId, ctx);
}

/** Participant + event display data in ONE query. */
async function loadParticipantEvent(
	participantId: string,
	ctx?: BuildContext,
): Promise<{
	participantName: string;
	shortId: string;
	project: SharedProject;
} | null> {
	const rows = await db
		.select({
			participantName: user.name,
			shortId: participant.shortId,
			projectId: project.id,
			projectName: project.name,
			projectUrl: project.url,
			projectAddress: project.address,
			projectStartDate: project.startDate,
			projectEndDate: project.endDate,
			projectLogoDarkUrl: project.largeLogoDarkUrl,
			projectOwnerId: project.ownerId,
		})
		.from(participant)
		.innerJoin(user, eq(user.id, participant.userId))
		.innerJoin(project, eq(project.id, participant.projectId))
		.where(eq(participant.id, participantId));
	const row = rows[0];
	if (!row) return null;
	const shared = ctx?.projects.get(row.projectId);
	return {
		participantName: row.participantName,
		shortId: row.shortId,
		project:
			shared ??
			projectToShared({
				id: row.projectId,
				name: row.projectName,
				url: row.projectUrl,
				address: row.projectAddress,
				startDate: row.projectStartDate,
				endDate: row.projectEndDate,
				largeLogoDarkUrl: row.projectLogoDarkUrl,
				ownerId: row.projectOwnerId,
			}),
	};
}

/**
 * Builds activity e-mail props. With a preloaded `ctx.activity` this queries
 * only the per-participant row; otherwise it is a single joined query.
 */
async function buildActivityProps(
	refs: EntityRefs,
	ctx?: BuildContext,
): Promise<Record<string, unknown>> {
	const activityId = requiredString(refs, "activityId");
	const participantId = requiredString(refs, "participantId");

	if (ctx?.activities.has(activityId)) {
		const perParticipant = await loadParticipantEvent(participantId, ctx);
		if (!perParticipant) {
			throw new Error(
				`[notifications] participant ${participantId} not found.`,
			);
		}
		const shared = ctx.activities.get(activityId)!;
		return assembleActivityProps(refs, perParticipant, shared);
	}

	const rows = await db
		.select({
			participantName: user.name,
			projectName: project.name,
			projectUrl: project.url,
			projectAddress: project.address,
			projectLogoDarkUrl: project.largeLogoDarkUrl,
			projectId: project.id,
			projectStartDate: project.startDate,
			projectEndDate: project.endDate,
			projectOwnerId: project.ownerId,
			activityName: activity.name,
			activityAddress: activity.address,
			activityCancelledAt: activity.cancelledAt,
			sessionStartsAt: activitySession.startsAt,
			sessionEndsAt: activitySession.endsAt,
			sessionAddress: activitySession.address,
		})
		.from(activity)
		.innerJoin(project, eq(project.id, activity.projectId))
		.innerJoin(
			participant,
			and(
				eq(participant.id, participantId),
				eq(participant.projectId, project.id),
			),
		)
		.innerJoin(user, eq(user.id, participant.userId))
		.leftJoin(activitySession, eq(activitySession.activityId, activity.id))
		.where(eq(activity.id, activityId));

	const first = rows[0];
	if (!first) {
		throw new Error(
			`[notifications] activity ${activityId} or participant ${participantId} not found.`,
		);
	}
	const shared: SharedActivity = {
		id: activityId,
		name: first.activityName,
		address: first.activityAddress,
		cancelledAt: first.activityCancelledAt,
		project: projectToShared({
			id: first.projectId,
			name: first.projectName,
			url: first.projectUrl,
			address: first.projectAddress,
			startDate: first.projectStartDate,
			endDate: first.projectEndDate,
			largeLogoDarkUrl: first.projectLogoDarkUrl,
			ownerId: first.projectOwnerId,
		}),
		sessions: rows
			.filter((row) => row.sessionStartsAt && row.sessionEndsAt)
			.map((row) => ({
				startsAt: row.sessionStartsAt!,
				endsAt: row.sessionEndsAt!,
				address: row.sessionAddress,
			})),
	};
	return assembleActivityProps(
		refs,
		{
			participantName: first.participantName,
			project: shared.project,
		},
		shared,
	);
}

function assembleActivityProps(
	refs: EntityRefs,
	perParticipant: { participantName: string; project: SharedProject },
	shared: SharedActivity,
): Record<string, unknown> {
	const activityDateText = formatActivitySessionsText(
		shared.sessions,
		eventTimeZone(shared.project),
	);
	const activityLocation =
		shared.address?.trim() || shared.project.address?.trim() || undefined;
	return {
		participantName: perParticipant.participantName,
		eventName: shared.project.name,
		activityName: shared.name,
		activityDateText,
		activityLocation,
		accessUrl: activityUrl(shared.project.url, shared.id),
		...logoRef(shared.project.largeLogoDarkUrl, shared.project.id),
		...(optionalString(refs, "reason")
			? { reason: optionalString(refs, "reason") }
			: {}),
		...(optionalString(refs, "changeSummary")
			? { changeSummary: optionalString(refs, "changeSummary") }
			: {}),
		...(optionalNumber(refs, "position")
			? { position: optionalNumber(refs, "position") }
			: {}),
	};
}

/** Whether the participant currently has a `participant` enrollment. */
async function hasActiveEnrollment(
	activityId: string,
	participantId: string,
): Promise<boolean> {
	const rows = await db
		.select({ activityId: participantOnActivity.activityId })
		.from(participantOnActivity)
		.where(
			and(
				eq(participantOnActivity.activityId, activityId),
				eq(participantOnActivity.participantId, participantId),
				eq(participantOnActivity.role, "participant"),
			),
		);
	return rows.length > 0;
}

async function activityExists(activityId: string): Promise<boolean> {
	const rows = await db
		.select({ id: activity.id })
		.from(activity)
		.where(eq(activity.id, activityId));
	return rows.length > 0;
}

async function waitlistStatus(
	enrollmentId?: string,
	activityId?: string,
	participantId?: string,
): Promise<string | null> {
	if (enrollmentId) {
		const rows = await db
			.select({ status: activityWaitlist.status })
			.from(activityWaitlist)
			.where(eq(activityWaitlist.id, enrollmentId));
		return rows[0]?.status ?? null;
	}
	if (activityId && participantId) {
		const rows = await db
			.select({ status: activityWaitlist.status })
			.from(activityWaitlist)
			.where(
				and(
					eq(activityWaitlist.activityId, activityId),
					eq(activityWaitlist.participantId, participantId),
				),
			);
		return rows[0]?.status ?? null;
	}
	return null;
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * Chave do aviso de certificados sem o sufixo de reenvio.
 *
 * O reenvio manual acrescenta um id à chave para o `onConflictDoNothing` não
 * engolir o segundo envio. Quem precisa saber se a pessoa **já foi avisada**
 * compara pelo prefixo desta chave.
 */
export function certificateAvailableKeyBase(refs: {
	projectId: string;
	userId: string;
	issuanceBatchId: string;
}): string {
	return `certificate_available:${refs.projectId}:${refs.userId}:${refs.issuanceBatchId}`;
}

export const notificationRegistry = {
	event_registration_confirmation: {
		key: "event_registration_confirmation",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Confirmação enviada logo após a inscrição no evento, com data, local e link de acesso à inscrição.",
		entityRefs: ["registrationId"],
		idempotencyKeyFormat:
			"event_registration_confirmation:{registrationId}",
		buildIdempotencyKey: (refs) =>
			`event_registration_confirmation:${requiredString(refs, "registrationId")}`,
		async validate(refs) {
			const registrationId = requiredString(refs, "registrationId");
			const rows = await db
				.select({ id: participant.id })
				.from(participant)
				.where(eq(participant.id, registrationId));
			return rows.length > 0
				? { ok: true }
				: { ok: false, reason: "entity_gone" };
		},
		async buildProps(refs, ctx) {
			const registrationId = requiredString(refs, "registrationId");
			const row = await loadParticipantEvent(registrationId, ctx);
			if (!row) {
				throw new Error(
					`[notifications] participant ${registrationId} not found.`,
				);
			}
			return {
				participantName: row.participantName,
				eventName: row.project.name,
				eventDateText: formatEventDateText(
					row.project.startDate,
					row.project.endDate,
					eventTimeZone(row.project),
				),
				eventLocation: row.project.address ?? undefined,
				accessUrl: profileUrl(row.project.url, row.shortId),
				...logoRef(row.project.largeLogoDarkUrl, row.project.id),
			};
		},
		subject: (props) =>
			eventRegistrationConfirmationSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderEventRegistrationConfirmation(props),
		previewProps: eventRegistrationConfirmationPreviewProps,
		templateVersion: EVENT_REGISTRATION_CONFIRMATION_VERSION,
	} satisfies NotificationTypeDefinition,

	event_registration_removed: {
		key: "event_registration_removed",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso ao participante quando a organização remove a inscrição dele do evento, com motivo opcional.",
		// O participante já foi apagado: o nome vem nos refs
		entityRefs: [
			"registrationId",
			"projectId",
			"participantName",
			"reason?",
		],
		idempotencyKeyFormat: "event_registration_removed:{registrationId}",
		buildIdempotencyKey: (refs) =>
			`event_registration_removed:${requiredString(refs, "registrationId")}`,
		async validate(refs) {
			const registrationId = requiredString(refs, "registrationId");
			const rows = await db
				.select({ id: participant.id })
				.from(participant)
				.where(eq(participant.id, registrationId));
			return rows.length > 0
				? { ok: false, reason: "state_changed" }
				: { ok: true };
		},
		async buildProps(refs, ctx) {
			const shared = await loadSharedProject(
				requiredString(refs, "projectId"),
				ctx,
			);
			const reason = optionalString(refs, "reason");
			return {
				participantName: requiredString(refs, "participantName"),
				eventName: shared.name,
				accessUrl: eventUrl(shared.url),
				...(reason ? { reason } : {}),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			eventRegistrationRemovedSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderEventRegistrationRemoved(props),
		previewProps: eventRegistrationRemovedPreviewProps,
		templateVersion: EVENT_REGISTRATION_REMOVED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_enrollment_confirmed: {
		key: "activity_enrollment_confirmed",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Confirmação de inscrição em uma atividade, com data, horário e local.",
		entityRefs: ["activityId", "participantId", "subscribedAt"],
		idempotencyKeyFormat:
			"activity_enrollment_confirmed:{activityId}:{participantId}:{subscribedAt}",
		buildIdempotencyKey: (refs) =>
			`activity_enrollment_confirmed:${requiredString(refs, "activityId")}:${requiredString(refs, "participantId")}:${requiredString(refs, "subscribedAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			return (await hasActiveEnrollment(activityId, participantId))
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityEnrollmentConfirmedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityEnrollmentConfirmed(props),
		previewProps: activityEnrollmentConfirmedPreviewProps,
		templateVersion: ACTIVITY_ENROLLMENT_CONFIRMED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_waitlisted: {
		key: "activity_waitlisted",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Confirmação de entrada na fila de espera de uma atividade lotada, com a posição atual.",
		entityRefs: [
			"activityId",
			"participantId",
			"enrollmentId",
			"position?",
		],
		idempotencyKeyFormat: "activity_waitlisted:{enrollmentId}",
		buildIdempotencyKey: (refs) =>
			`activity_waitlisted:${requiredString(refs, "enrollmentId")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			const status = await waitlistStatus(
				optionalString(refs, "enrollmentId"),
				activityId,
				requiredString(refs, "participantId"),
			);
			if (!status) return { ok: false, reason: "entity_gone" };
			return status === "waiting" || status === "offered"
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityWaitlistedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityWaitlisted(props),
		previewProps: activityWaitlistedPreviewProps,
		templateVersion: ACTIVITY_WAITLISTED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_waitlist_offered: {
		key: "activity_waitlist_offered",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso de que uma vaga abriu e está reservada por tempo limitado: o participante precisa confirmar dentro do prazo antes de ser inscrito.",
		entityRefs: [
			"activityId",
			"participantId",
			"enrollmentId",
			"offeredAt",
			"offerExpiresAt",
		],
		idempotencyKeyFormat:
			"activity_waitlist_offered:{enrollmentId}:{offeredAt}",
		buildIdempotencyKey: (refs) =>
			`activity_waitlist_offered:${requiredString(refs, "enrollmentId")}:${requiredString(refs, "offeredAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			const status = await waitlistStatus(
				optionalString(refs, "enrollmentId"),
				activityId,
				requiredString(refs, "participantId"),
			);
			if (status === null) return { ok: false, reason: "entity_gone" };
			// Only worth sending while the spot is still reserved for them.
			return status === "offered"
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		async buildProps(refs, ctx) {
			const base = await buildActivityProps(refs, ctx);
			const expires = optionalString(refs, "offerExpiresAt");
			return {
				...base,
				...(expires
					? {
							offerExpiresAtText: formatDeadlineText(
								new Date(expires),
								eventTimeZone({ id: base.projectId }),
							),
						}
					: {}),
			};
		},
		subject: (props) =>
			activityWaitlistOfferedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityWaitlistOffered(props),
		previewProps: activityWaitlistOfferedPreviewProps,
		templateVersion: ACTIVITY_WAITLIST_OFFERED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_waitlist_offer_revoked: {
		key: "activity_waitlist_offer_revoked",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso de que a vaga reservada na fila foi desfeita porque a organização reduziu as vagas; o participante continua na fila.",
		entityRefs: [
			"activityId",
			"participantId",
			"enrollmentId",
			"revokedAt",
		],
		idempotencyKeyFormat:
			"activity_waitlist_offer_revoked:{enrollmentId}:{revokedAt}",
		buildIdempotencyKey: (refs) =>
			`activity_waitlist_offer_revoked:${requiredString(refs, "enrollmentId")}:${requiredString(refs, "revokedAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			const status = await waitlistStatus(
				optionalString(refs, "enrollmentId"),
				activityId,
				requiredString(refs, "participantId"),
			);
			if (status === null) return { ok: false, reason: "entity_gone" };
			// Uma nova oferta (ou a saída da fila) já tornou o aviso velho
			return status === "waiting"
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityWaitlistOfferRevokedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityWaitlistOfferRevoked(props),
		previewProps: activityWaitlistOfferRevokedPreviewProps,
		templateVersion: ACTIVITY_WAITLIST_OFFER_REVOKED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_waitlist_promoted: {
		key: "activity_waitlist_promoted",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso de que uma vaga abriu e o participante saiu da fila de espera já inscrito.",
		entityRefs: [
			"activityId",
			"participantId",
			"enrollmentId",
			"promotedAt",
		],
		idempotencyKeyFormat:
			"activity_waitlist_promoted:{enrollmentId}:{promotedAt}",
		buildIdempotencyKey: (refs) =>
			`activity_waitlist_promoted:${requiredString(refs, "enrollmentId")}:${requiredString(refs, "promotedAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			const status = await waitlistStatus(
				optionalString(refs, "enrollmentId"),
			);
			if (status === null) return { ok: false, reason: "entity_gone" };
			if (status !== "enrolled")
				return { ok: false, reason: "state_changed" };
			return (await hasActiveEnrollment(activityId, participantId))
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityWaitlistPromotedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityWaitlistPromoted(props),
		previewProps: activityWaitlistPromotedPreviewProps,
		templateVersion: ACTIVITY_WAITLIST_PROMOTED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_waitlist_removed: {
		key: "activity_waitlist_removed",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso quando a organização remove o participante da fila de espera de uma atividade.",
		entityRefs: ["activityId", "participantId", "removedAt"],
		idempotencyKeyFormat:
			"activity_waitlist_removed:{activityId}:{participantId}:{removedAt}",
		buildIdempotencyKey: (refs) =>
			`activity_waitlist_removed:${requiredString(refs, "activityId")}:${requiredString(refs, "participantId")}:${requiredString(refs, "removedAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			// Os refs não trazem a entrada: busca pela atividade e pessoa
			const status = await waitlistStatus(
				undefined,
				activityId,
				participantId,
			);
			if (status === null) return { ok: false, reason: "entity_gone" };
			if (status !== "removed")
				return { ok: false, reason: "state_changed" };
			return { ok: true };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityWaitlistRemovedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityWaitlistRemoved(props),
		previewProps: activityWaitlistRemovedPreviewProps,
		templateVersion: ACTIVITY_WAITLIST_REMOVED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_enrollment_cancelled: {
		key: "activity_enrollment_cancelled",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Confirmação após o próprio participante cancelar a inscrição em uma atividade.",
		entityRefs: ["activityId", "participantId", "cancelledAt"],
		idempotencyKeyFormat:
			"activity_enrollment_cancelled:{activityId}:{participantId}:{cancelledAt}",
		buildIdempotencyKey: (refs) =>
			`activity_enrollment_cancelled:${requiredString(refs, "activityId")}:${requiredString(refs, "participantId")}:${requiredString(refs, "cancelledAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			// Only valid while the enrollment is actually gone.
			return (await hasActiveEnrollment(activityId, participantId))
				? { ok: false, reason: "state_changed" }
				: { ok: true };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityEnrollmentCancelledSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityEnrollmentCancelled(props),
		previewProps: activityEnrollmentCancelledPreviewProps,
		templateVersion: ACTIVITY_ENROLLMENT_CANCELLED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_enrollment_removed: {
		key: "activity_enrollment_removed",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso quando a organização remove o participante de uma atividade, com motivo opcional.",
		entityRefs: ["activityId", "participantId", "removedAt", "reason?"],
		idempotencyKeyFormat:
			"activity_enrollment_removed:{activityId}:{participantId}:{removedAt}",
		buildIdempotencyKey: (refs) =>
			`activity_enrollment_removed:${requiredString(refs, "activityId")}:${requiredString(refs, "participantId")}:${requiredString(refs, "removedAt")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			if (!(await activityExists(activityId)))
				return { ok: false, reason: "entity_gone" };
			return (await hasActiveEnrollment(activityId, participantId))
				? { ok: false, reason: "state_changed" }
				: { ok: true };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityEnrollmentRemovedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityEnrollmentRemoved(props),
		previewProps: activityEnrollmentRemovedPreviewProps,
		templateVersion: ACTIVITY_ENROLLMENT_REMOVED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_updated: {
		key: "activity_updated",
		audience: "participant",
		category: "optional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Enviado aos inscritos quando data, horário ou local da atividade mudam.",
		entityRefs: [
			"activityId",
			"participantId",
			"changedAt",
			"changeSummary?",
		],
		idempotencyKeyFormat:
			"activity_updated:{activityId}:{changedAt}:{participantId}",
		buildIdempotencyKey: (refs) =>
			`activity_updated:${requiredString(refs, "activityId")}:${requiredString(refs, "changedAt")}:${requiredString(refs, "participantId")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const participantId = requiredString(refs, "participantId");
			const shared = await getSharedActivity(activityId);
			if (!shared) return { ok: false, reason: "entity_gone" };
			if (shared.cancelledAt)
				return { ok: false, reason: "state_changed" };
			return (await hasActiveEnrollment(activityId, participantId))
				? { ok: true }
				: { ok: false, reason: "state_changed" };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityUpdatedSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityUpdated(props),
		previewProps: activityUpdatedPreviewProps,
		templateVersion: ACTIVITY_UPDATED_VERSION,
	} satisfies NotificationTypeDefinition,

	activity_cancelled: {
		key: "activity_cancelled",
		audience: "participant",
		category: "transactional",
		scope: "activity",
		defaultEnabled: true,
		description:
			"Aviso de cancelamento da atividade para todos os inscritos e pessoas na fila de espera.",
		entityRefs: ["activityId", "participantId", "reason?"],
		idempotencyKeyFormat: "activity_cancelled:{activityId}:{participantId}",
		buildIdempotencyKey: (refs) =>
			`activity_cancelled:${requiredString(refs, "activityId")}:${requiredString(refs, "participantId")}`,
		async validate(refs) {
			const activityId = requiredString(refs, "activityId");
			const shared = await getSharedActivity(activityId);
			if (!shared) return { ok: false, reason: "entity_gone" };
			if (!shared.cancelledAt)
				return { ok: false, reason: "state_changed" };
			return { ok: true };
		},
		buildProps: (refs, ctx) => buildActivityProps(refs, ctx),
		subject: (props) =>
			activityCancelledSubject({
				activityName: String(props["activityName"]),
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderActivityCancelled(props),
		previewProps: activityCancelledPreviewProps,
		templateVersion: ACTIVITY_CANCELLED_VERSION,
	} satisfies NotificationTypeDefinition,

	email_quota_warning: {
		key: "email_quota_warning",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Alerta ao organizador quando o uso diário de e-mails atinge 80% do limite (no máximo um por dia).",
		entityRefs: ["projectId", "used", "limit", "day"],
		idempotencyKeyFormat: "email_quota_warning:{YYYY-MM-DD}",
		buildIdempotencyKey: (refs) =>
			`email_quota_warning:${requiredString(refs, "day")}`,
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const rows = await db
				.select({ id: project.id })
				.from(project)
				.where(eq(project.id, projectId));
			return rows.length > 0
				? { ok: true }
				: { ok: false, reason: "entity_gone" };
		},
		async buildProps(refs, ctx) {
			const projectId = requiredString(refs, "projectId");
			const shared = await loadSharedProject(projectId, ctx);
			const ownerRows = await db
				.select({ name: user.name })
				.from(user)
				.where(eq(user.id, shared.ownerId));
			const ownerName = ownerRows[0]?.name?.trim() || "organização";
			return {
				organizerName: ownerName,
				eventName: shared.name,
				used: optionalNumber(refs, "used") ?? 0,
				limit: optionalNumber(refs, "limit") ?? 1,
				day: requiredString(refs, "day"),
				accessUrl: adminEmailsUrl(),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			emailQuotaWarningSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderEmailQuotaWarning(props),
		previewProps: emailQuotaWarningPreviewProps,
		templateVersion: EMAIL_QUOTA_WARNING_VERSION,
	} satisfies NotificationTypeDefinition,

	project_contributor_removed: {
		key: "project_contributor_removed",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso ao usuário quando seu acesso como contribuidor de um projeto é removido.",
		entityRefs: [
			"projectId",
			"contributorUserId",
			"projectName",
			"recipientName",
			"removedByName?",
			"reason?",
		],
		idempotencyKeyFormat:
			"project_contributor_removed:{projectId}:{contributorUserId}",
		buildIdempotencyKey: (refs) =>
			`project_contributor_removed:${requiredString(refs, "projectId")}:${requiredString(refs, "contributorUserId")}`,
		async validate() {
			return { ok: true };
		},
		async buildProps(refs) {
			const projectName = requiredString(refs, "projectName");
			const recipientName = requiredString(refs, "recipientName");
			const removedByName = optionalString(refs, "removedByName");
			const reason = optionalString(refs, "reason");
			return {
				recipientName,
				projectName,
				...(removedByName ? { removedByName } : {}),
				...(reason ? { reason } : {}),
				accessUrl: emailUrl("/account"),
			};
		},
		subject: (props) =>
			projectContributorRemovedSubject({
				projectName: String(props["projectName"]),
			}),
		render: (props) => renderProjectContributorRemoved(props),
		previewProps: projectContributorRemovedPreviewProps,
		templateVersion: PROJECT_CONTRIBUTOR_REMOVED_VERSION,
	} satisfies NotificationTypeDefinition,

	project_contributor_added: {
		key: "project_contributor_added",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso ao usuário quando ele é adicionado como contribuidor de um projeto.",
		entityRefs: ["projectId", "contributorUserId", "addedByUserId?"],
		idempotencyKeyFormat:
			"project_contributor_added:{projectId}:{contributorUserId}",
		buildIdempotencyKey: (refs) =>
			`project_contributor_added:${requiredString(refs, "projectId")}:${requiredString(refs, "contributorUserId")}`,
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const contributorUserId = requiredString(refs, "contributorUserId");
			const projectRows = await db
				.select({ id: project.id })
				.from(project)
				.where(eq(project.id, projectId));
			if (projectRows.length === 0)
				return { ok: false, reason: "entity_gone" };
			const userRows = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.id, contributorUserId));
			return userRows.length > 0
				? { ok: true }
				: { ok: false, reason: "entity_gone" };
		},
		async buildProps(refs, ctx) {
			const projectId = requiredString(refs, "projectId");
			const contributorUserId = requiredString(refs, "contributorUserId");
			const addedByUserId = optionalString(refs, "addedByUserId");

			const shared = await loadSharedProject(projectId, ctx);

			const contributorRows = await db
				.select({ name: user.name })
				.from(user)
				.where(eq(user.id, contributorUserId));
			const contributorName =
				contributorRows[0]?.name?.trim() || "contribuidor";

			let addedByName: string | undefined;
			if (addedByUserId) {
				const addedByRows = await db
					.select({ name: user.name })
					.from(user)
					.where(eq(user.id, addedByUserId));
				addedByName = addedByRows[0]?.name?.trim() || undefined;
			}

			return {
				recipientName: contributorName,
				projectName: shared.name,
				...(addedByName ? { addedByName } : {}),
				accessUrl: emailUrl("/account"),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			projectContributorAddedSubject({
				projectName: String(props["projectName"]),
			}),
		render: (props) => renderProjectContributorAdded(props),
		previewProps: projectContributorAddedPreviewProps,
		templateVersion: PROJECT_CONTRIBUTOR_ADDED_VERSION,
	} satisfies NotificationTypeDefinition,

	project_deleted: {
		key: "project_deleted",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description: "Aviso a contribuidores quando um projeto é excluído.",
		entityRefs: [
			"projectId",
			"contributorUserId",
			"projectName",
			"recipientName",
			"deletedByName?",
			"reason?",
		],
		idempotencyKeyFormat: "project_deleted:{projectId}:{contributorUserId}",
		buildIdempotencyKey: (refs) =>
			`project_deleted:${requiredString(refs, "projectId")}:${requiredString(refs, "contributorUserId")}`,
		async validate() {
			return { ok: true };
		},
		async buildProps(refs) {
			const projectName = requiredString(refs, "projectName");
			const recipientName = requiredString(refs, "recipientName");
			const deletedByName = optionalString(refs, "deletedByName");
			const reason = optionalString(refs, "reason");
			return {
				recipientName,
				projectName,
				...(deletedByName ? { deletedByName } : {}),
				...(reason ? { reason } : {}),
				accessUrl: emailUrl("/account"),
			};
		},
		subject: (props) =>
			projectDeletedSubject({
				projectName: String(props["projectName"]),
			}),
		render: (props) => renderProjectDeleted(props),
		previewProps: projectDeletedPreviewProps,
		templateVersion: PROJECT_DELETED_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_available: {
		key: "certificate_available",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso de que um ou mais certificados foram emitidos, com link para baixar no painel da conta.",
		entityRefs: ["projectId", "userId", "issuanceBatchId", "resendId?"],
		idempotencyKeyFormat:
			"certificate_available:{projectId}:{userId}:{issuanceBatchId}[:{resendId}]",
		buildIdempotencyKey: (refs) => {
			const base = certificateAvailableKeyBase({
				projectId: requiredString(refs, "projectId"),
				userId: requiredString(refs, "userId"),
				issuanceBatchId: requiredString(refs, "issuanceBatchId"),
			});
			// Reenvio manual de quem já foi avisado: só a chave muda, senão o
			// `onConflictDoNothing` engoliria o envio.
			const resendId = optionalString(refs, "resendId");
			return resendId ? `${base}:${resendId}` : base;
		},
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const issuanceBatchId = requiredString(refs, "issuanceBatchId");
			const rows = await db
				.select({ id: eventCertificate.id })
				.from(eventCertificate)
				.where(
					and(
						eq(eventCertificate.projectId, projectId),
						eq(eventCertificate.userId, userId),
						eq(eventCertificate.issuanceBatchId, issuanceBatchId),
						isNull(eventCertificate.revokedAt),
					),
				);
			return rows.length > 0
				? { ok: true }
				: { ok: false, reason: "entity_gone" };
		},
		async buildProps(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const issuanceBatchId = requiredString(refs, "issuanceBatchId");
			const rows = await db.query.eventCertificate.findMany({
				where: and(
					eq(eventCertificate.projectId, projectId),
					eq(eventCertificate.userId, userId),
					eq(eventCertificate.issuanceBatchId, issuanceBatchId),
					isNull(eventCertificate.revokedAt),
				),
				with: {
					project: {
						columns: {
							name: true,
							url: true,
							largeLogoDarkUrl: true,
						},
					},
					activity: { columns: { name: true } },
				},
				orderBy: (row, { asc }) => [asc(row.issuedAt)],
			});
			if (rows.length === 0) {
				throw new Error(
					`[notifications] certificate_available sem certificados para ${userId}.`,
				);
			}
			const recipientRows = await db.query.user.findFirst({
				where: eq(user.id, userId),
				columns: { name: true },
			});
			const eventName = rows[0]!.project.name;
			return {
				participantName: recipientRows?.name ?? "participante",
				eventName,
				accessUrl: emailUrl(
					`/certificados/${encodeURIComponent(rows[0]!.project.url)}`,
				),
				certificates: rows.map((row) => ({
					label:
						row.kind === "participant"
							? "Participação"
							: row.kind === "monitor"
								? "Monitoria"
								: "Palestra",
					workloadText: formatWorkloadMinutes(
						row.snapshot.workloadMinutes,
					),
					code: groupCertificateCode(row.code),
				})),
				...logoRef(rows[0]!.project.largeLogoDarkUrl, projectId),
			};
		},
		subject: (props) =>
			certificateAvailableSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateAvailable(props),
		previewProps: certificateAvailablePreviewProps,
		templateVersion: CERTIFICATE_AVAILABLE_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_ready_to_issue: {
		key: "certificate_ready_to_issue",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Convite para o titular emitir o próprio certificado, com os documentos que ele pode emitir e o link da página de certificados.",
		entityRefs: ["projectId", "userId", "invitationBatchId"],
		idempotencyKeyFormat:
			"certificate_ready_to_issue:{projectId}:{userId}:{invitationBatchId}",
		// Uma rodada é uma chave: convidar de novo depois de corrigir
		// presenças é uma rodada nova e alcança a mesma pessoa. Duas
		// rodadas nunca duplicam uma pessoa.
		buildIdempotencyKey: (refs) =>
			`certificate_ready_to_issue:${requiredString(refs, "projectId")}:${requiredString(refs, "userId")}:${requiredString(refs, "invitationBatchId")}`,
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const [projectRows, userRows] = await Promise.all([
				db
					.select({ id: project.id })
					.from(project)
					.where(eq(project.id, projectId)),
				db
					.select({ id: user.id })
					.from(user)
					.where(eq(user.id, userId)),
			]);
			if (projectRows.length === 0 || userRows.length === 0) {
				return { ok: false, reason: "entity_gone" };
			}
			// O que a pessoa pode emitir muda entre o convite e o envio (ela
			// emitiu, a organização corrigiu uma presença). Sem nada
			// elegível não há convite: a linha fica `skipped`.
			try {
				const offer = await buildHolderCertificateOffer({
					projectId,
					userId,
				});
				if (!offer.enrolled)
					return { ok: false, reason: "entity_gone" };
				if (!offer.options.some((option) => option.eligible)) {
					return { ok: false, reason: "state_changed" };
				}
				return { ok: true };
			} catch {
				return { ok: false, reason: "entity_gone" };
			}
		},
		async buildProps(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const [offer, shared] = await Promise.all([
				buildHolderCertificateOffer({ projectId, userId }),
				loadSharedProject(projectId),
			]);
			const eligible = offer.options.filter((option) => option.eligible);
			if (!offer.enrolled || eligible.length === 0) {
				throw new Error(
					`[notifications] certificate_ready_to_issue sem documentos para ${userId}.`,
				);
			}
			// O mesmo título pode aparecer em dois documentos (participação e
			// monitoria da mesma atividade): no e-mail, uma linha por
			// documento visível basta.
			const seen = new Set<string>();
			const options = eligible.flatMap((option) => {
				if (seen.has(option.label)) return [];
				seen.add(option.label);
				return [
					{
						label: option.label,
						workloadText: formatWorkloadMinutes(
							option.workloadMinutes,
						),
					},
				];
			});
			return {
				participantName: offer.holderName ?? "participante",
				eventName: shared.name,
				accessUrl: emailUrl(
					`/certificados/${encodeURIComponent(shared.url)}`,
				),
				options,
				totalWorkloadText: formatWorkloadMinutes(offer.totalMinutes),
				...logoRef(shared.largeLogoDarkUrl, projectId),
			};
		},
		subject: (props) =>
			certificateReadyToIssueSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateReadyToIssue(props),
		previewProps: certificateReadyToIssuePreviewProps,
		templateVersion: CERTIFICATE_READY_TO_ISSUE_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_request_received: {
		key: "certificate_request_received",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso a quem administra os certificados quando um participante pede revisão da carga horária.",
		// O pedido é da pessoa, o aviso é para a equipe: `userId` é quem
		// recebe. Sem isso, o primeiro organizador a receber deduplicaria o
		// e-mail dos outros.
		entityRefs: ["projectId", "requestId", "userId"],
		idempotencyKeyFormat:
			"certificate_request_received:{projectId}:{requestId}:{userId}",
		buildIdempotencyKey: (refs) =>
			`certificate_request_received:${requiredString(refs, "projectId")}:${requiredString(refs, "requestId")}:${requiredString(refs, "userId")}`,
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const requestId = requiredString(refs, "requestId");
			const userId = requiredString(refs, "userId");
			const rows = await db
				.select({ status: certificateRequest.status })
				.from(certificateRequest)
				.where(
					and(
						eq(certificateRequest.id, requestId),
						eq(certificateRequest.projectId, projectId),
					),
				);
			const row = rows[0];
			if (!row) return { ok: false, reason: "entity_gone" };
			// Pedido já atendido entre a abertura e o envio: o aviso não faz
			// mais sentido.
			if (row.status !== "open")
				return { ok: false, reason: "state_changed" };
			const userRows = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.id, userId));
			if (userRows.length === 0)
				return { ok: false, reason: "entity_gone" };
			return { ok: true };
		},
		async buildProps(refs) {
			const projectId = requiredString(refs, "projectId");
			const requestId = requiredString(refs, "requestId");
			const userId = requiredString(refs, "userId");
			const [row, recipient] = await Promise.all([
				db.query.certificateRequest.findFirst({
					where: and(
						eq(certificateRequest.id, requestId),
						eq(certificateRequest.projectId, projectId),
					),
					columns: { reason: true, message: true },
					with: {
						participant: {
							columns: { displayName: true },
							with: { user: { columns: { name: true } } },
						},
						activity: { columns: { name: true } },
						project: {
							columns: { name: true, largeLogoDarkUrl: true },
						},
					},
				}),
				db.query.user.findFirst({
					where: eq(user.id, userId),
					columns: { name: true },
				}),
			]);
			if (!row) {
				throw new Error(
					`[notifications] certificate_request_received sem pedido ${requestId}.`,
				);
			}
			return {
				recipientName: recipient?.name ?? "organizador",
				eventName: row.project.name,
				participantName: row.participant
					? eventDisplayName(row.participant)
					: "participante",
				reason:
					CERTIFICATE_REQUEST_REASON_LABELS[
						row.reason as CertificateRequestReason
					] ?? "Revisão de carga",
				...(row.activity?.name
					? { activityTitle: row.activity.name }
					: {}),
				...(row.message ? { message: row.message } : {}),
				accessUrl: emailUrl("/dashboard/certificates"),
				...logoRef(row.project.largeLogoDarkUrl, projectId),
			};
		},
		subject: (props) =>
			certificateRequestReceivedSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateRequestReceived(props),
		previewProps: certificateRequestReceivedPreviewProps,
		templateVersion: CERTIFICATE_REQUEST_RECEIVED_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_minimum_not_met: {
		key: "certificate_minimum_not_met",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso neutro para quem não atingiu a carga mínima configurada para o certificado do evento.",
		entityRefs: ["projectId", "userId"],
		idempotencyKeyFormat:
			"certificate_minimum_not_met:{projectId}:{userId}",
		buildIdempotencyKey: (refs) =>
			`certificate_minimum_not_met:${requiredString(refs, "projectId")}:${requiredString(refs, "userId")}`,
		async validate(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const [projectRows, userRows] = await Promise.all([
				db
					.select({ id: project.id })
					.from(project)
					.where(eq(project.id, projectId)),
				db
					.select({ id: user.id })
					.from(user)
					.where(eq(user.id, userId)),
			]);
			return projectRows.length > 0 && userRows.length > 0
				? { ok: true }
				: { ok: false, reason: "entity_gone" };
		},
		async buildProps(refs) {
			const projectId = requiredString(refs, "projectId");
			const userId = requiredString(refs, "userId");
			const shared = await loadSharedProject(projectId);
			const userRow = await db.query.user.findFirst({
				where: eq(user.id, userId),
				columns: { name: true },
			});
			return {
				participantName: userRow?.name ?? "participante",
				eventName: shared.name,
				// A página de certificados do evento, e não o evento: é lá que
				// a pessoa vê a carga apurada e pede revisão da presença.
				accessUrl: emailUrl(
					`/certificados/${encodeURIComponent(shared.url)}`,
				),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			certificateMinimumNotMetSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateMinimumNotMet(props),
		previewProps: certificateMinimumNotMetPreviewProps,
		templateVersion: CERTIFICATE_MINIMUM_NOT_MET_VERSION,
	} satisfies NotificationTypeDefinition,
	certificate_signature_requested: {
		key: "certificate_signature_requested",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Convite para uma pessoa assinar os certificados do evento, com link pessoal e intransferível.",
		// `tokenVersion` entra na chave porque reenviar é um e-mail novo: o
		// token anterior deixa de valer e a mensagem precisa sair de novo.
		entityRefs: ["requestId", "tokenVersion"],
		idempotencyKeyFormat:
			"certificate_signature_requested:{requestId}:{tokenVersion}",
		buildIdempotencyKey: (refs) =>
			`certificate_signature_requested:${requiredString(refs, "requestId")}:${String(refs["tokenVersion"] ?? 0)}`,
		async validate(refs) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) return { ok: false, reason: "entity_gone" };
			if (!isSignatureRequestLive(row.status)) {
				return { ok: false, reason: "state_changed" };
			}
			if (!row.tokenExpiresAt) {
				return { ok: false, reason: "state_changed" };
			}
			return { ok: true };
		},
		async buildProps(refs, ctx) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) {
				throw new Error(
					`[notifications] convite de assinatura ${String(refs["requestId"])} não existe.`,
				);
			}
			const shared = await loadSharedProject(row.projectId, ctx);
			const expiresAt = row.tokenExpiresAt ?? new Date();
			return {
				signerName: row.signerName,
				signerRole: row.signerRole ?? undefined,
				eventName: shared.name,
				expiresAtText: formatDateText(expiresAt, eventTimeZone(shared)),
				accessUrl: signatureRequestUrl(
					buildSignatureToken({
						requestId: row.id,
						version: row.tokenVersion,
					}),
				),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			certificateSignatureRequestedSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateSignatureRequested(props),
		previewProps: certificateSignatureRequestedPreviewProps,
		templateVersion: CERTIFICATE_SIGNATURE_REQUESTED_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_signature_otp: {
		key: "certificate_signature_otp",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Código de confirmação enviado para a caixa do signatário antes de ele assinar.",
		// Payload fornecido: o código é sorteado, guardado só como hash e
		// enviado em claro uma única vez. Não existe `buildProps` porque não há
		// o que reconstruir — que é exatamente a propriedade desejada num
		// segredo de uso único.
		payloadMode: "supplied",
		entityRefs: ["requestId"],
		idempotencyKeyFormat:
			"certificate_signature_otp:{requestId}:{otpExpiresAt}",
		// A expiração entra na chave, mas não nos refs: cada pedido de código é
		// um e-mail novo, e a chave distingue as rodadas.
		buildIdempotencyKey: (refs) =>
			`certificate_signature_otp:${requiredString(refs, "requestId")}:${String(refs["otpExpiresAt"] ?? "")}`,
		async validate(refs) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) return { ok: false, reason: "entity_gone" };
			if (!isSignatureRequestLive(row.status)) {
				return { ok: false, reason: "state_changed" };
			}
			// Sem expiração gravada não há código pendente para entregar.
			if (!row.otpExpiresAt)
				return { ok: false, reason: "state_changed" };
			if (row.otpExpiresAt.getTime() <= Date.now()) {
				return { ok: false, reason: "state_changed" };
			}
			return { ok: true };
		},
		subject: () => certificateSignatureOtpSubject({}),
		render: (props) => renderCertificateSignatureOtp(props),
		previewProps: certificateSignatureOtpPreviewProps,
		templateVersion: CERTIFICATE_SIGNATURE_OTP_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_signature_reminder: {
		key: "certificate_signature_reminder",
		audience: "participant",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Lembrete para quem recebeu o convite de assinatura e ainda não assinou.",
		entityRefs: ["requestId", "tokenVersion"],
		idempotencyKeyFormat:
			"certificate_signature_reminder:{requestId}:{tokenVersion}",
		buildIdempotencyKey: (refs) =>
			`certificate_signature_reminder:${requiredString(refs, "requestId")}:${String(refs["tokenVersion"] ?? 0)}`,
		async validate(refs) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) return { ok: false, reason: "entity_gone" };
			if (!isSignatureRequestLive(row.status)) {
				return { ok: false, reason: "state_changed" };
			}
			if (!row.tokenExpiresAt) {
				return { ok: false, reason: "state_changed" };
			}
			return { ok: true };
		},
		async buildProps(refs, ctx) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) {
				throw new Error(
					`[notifications] convite de assinatura ${String(refs["requestId"])} não existe.`,
				);
			}
			const shared = await loadSharedProject(row.projectId, ctx);
			const expiresAt = row.tokenExpiresAt ?? new Date();
			return {
				signerName: row.signerName,
				eventName: shared.name,
				expiresAtText: formatDateText(expiresAt, eventTimeZone(shared)),
				accessUrl: signatureRequestUrl(
					buildSignatureToken({
						requestId: row.id,
						version: row.tokenVersion,
					}),
				),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			certificateSignatureReminderSubject({
				eventName: String(props["eventName"]),
			}),
		render: (props) => renderCertificateSignatureReminder(props),
		previewProps: certificateSignatureReminderPreviewProps,
		templateVersion: CERTIFICATE_SIGNATURE_REMINDER_VERSION,
	} satisfies NotificationTypeDefinition,

	certificate_signature_completed: {
		key: "certificate_signature_completed",
		audience: "organizer",
		category: "transactional",
		scope: "event",
		defaultEnabled: true,
		description:
			"Aviso à organização de que alguém assinou os certificados do evento.",
		entityRefs: ["requestId"],
		idempotencyKeyFormat: "certificate_signature_completed:{requestId}",
		buildIdempotencyKey: (refs) =>
			`certificate_signature_completed:${requiredString(refs, "requestId")}`,
		async validate(refs) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) return { ok: false, reason: "entity_gone" };
			if (row.status !== "signed") {
				return { ok: false, reason: "state_changed" };
			}
			return { ok: true };
		},
		async buildProps(refs, ctx) {
			const row = await loadSignatureRequestRow(
				requiredString(refs, "requestId"),
			);
			if (!row) {
				throw new Error(
					`[notifications] convite de assinatura ${String(refs["requestId"])} não existe.`,
				);
			}
			const shared = await loadSharedProject(row.projectId, ctx);
			const owner = await db
				.select({ name: user.name })
				.from(user)
				.where(eq(user.id, shared.ownerId));
			const signedAt = row.signedAt ?? new Date();
			return {
				recipientName: owner[0]?.name ?? "organização",
				eventName: shared.name,
				signerName: row.signerName,
				signerTitle: row.signerTitle ?? undefined,
				signedAtText: formatDeadlineText(
					signedAt,
					eventTimeZone(shared),
				),
				authMethodLabel: authMethodLabel(row.authMethod),
				dashboardUrl: signatureRequestsDashboardUrl(),
				...logoRef(shared.largeLogoDarkUrl, shared.id),
			};
		},
		subject: (props) =>
			certificateSignatureCompletedSubject({
				eventName: String(props["eventName"]),
				signerName: String(props["signerName"]),
			}),
		render: (props) => renderCertificateSignatureCompleted(props),
		previewProps: certificateSignatureCompletedPreviewProps,
		templateVersion: CERTIFICATE_SIGNATURE_COMPLETED_VERSION,
	} satisfies NotificationTypeDefinition,
} as const satisfies Record<NotificationType, NotificationTypeDefinition>;

export type RegistryEntry = (typeof notificationRegistry)[NotificationType];

export function getNotificationDefinition(
	type: string,
): NotificationTypeDefinition | null {
	return (
		(notificationRegistry as Record<string, NotificationTypeDefinition>)[
			type
		] ?? null
	);
}

export function isNotificationTypeKey(
	value: string,
): value is NotificationType {
	return value in notificationRegistry;
}

/**
 * Types explicitly deferred. Kept here so the registry documents what is
 * missing and the settings UI never shows them.
 *
 * TODO(activity_reminder): send a reminder before an enrolled activity
 * starts. Now that the scheduler (QStash delayed messages + daily sweep) is
 * available, this can be implemented by adding the type to
 * NOTIFICATION_TYPE_KEYS, an entry here, and a trigger enqueued from a job
 * (e.g. a scheduled sweep that finds activities starting soon). No service
 * changes needed.
 */
export const DEFERRED_NOTIFICATION_TYPES = ["activity_reminder"] as const;
