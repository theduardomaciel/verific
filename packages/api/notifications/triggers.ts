import "server-only";
import { db } from "@verific/drizzle";
import { and, eq, inArray } from "@verific/drizzle/orm";
import { resolveProjectPermissions } from "@verific/drizzle/permissions";
import {
	activityWaitlist,
	participant,
	participantOnActivity,
	project,
	projectModerator,
	signatureRequest,
	user,
} from "@verific/drizzle/schema";

import { scheduleAfterResponse } from "../lib/after-response";
import {
	createBuildContext,
	getNotificationDefinition,
	InvalidEntityRefsError,
} from "./registry";
import {
	enqueueNotifications,
	processQueuedNotifications,
	sendNotification,
	sendNotificationNow,
} from "./service";

import type { EntityRefs, SendNotificationInput } from "./types";

/**
 * Trigger layer for the notification types that are reactions to state
 * changes. Every function here is called AFTER the transaction that changed
 * the state committed (routers call them fire-and-forget): a rolled-back
 * mutation never produces an e-mail. The functions never throw — failures
 * are recorded on the notification row (single send) or logged (bulk).
 */

/** Lower runs first inside one batch. */
const TYPE_PRIORITY: Record<string, number> = {
	activity_waitlist_promoted: 0,
	activity_enrollment_removed: 0,
	activity_enrollment_cancelled: 0,
	activity_cancelled: 0,
	event_registration_removed: 0,
	activity_enrollment_confirmed: 1,
	activity_waitlisted: 1,
	activity_waitlist_offered: 1,
	activity_waitlist_offer_revoked: 1,
	activity_updated: 2,
};

function priorityOf(type: string): number {
	return TYPE_PRIORITY[type] ?? 3;
}

/**
 * Sends a trigger batch: a single e-mail goes straight through
 * `sendNotification` (existing quota semantics); a batch is enqueued in one
 * round trip and sent by the bounded loop, in priority order, leaving
 * leftovers `pending` for reprocessing when the daily cap is reached.
 */
export async function dispatchNotifications(
	inputs: SendNotificationInput[],
): Promise<void> {
	if (inputs.length === 0) return;
	const ordered = [...inputs].sort(
		(a, b) => priorityOf(a.type) - priorityOf(b.type),
	);
	// One cache per batch: activity/event rows are loaded once for every
	// e-mail of the same activity.
	const shared = createBuildContext();
	if (ordered.length === 1) {
		try {
			await sendNotification(ordered[0]!, { shared });
		} catch (err) {
			// InvalidEntityRefsError (refs malformados) ou falha de insert:
			// loga com contexto — nunca deixa a falha chegar ao usuário.
			if (err instanceof InvalidEntityRefsError) {
				console.error(
					`[notifications] dispatch de ${err.notificationType} descartado: ${err.message}`,
				);
			} else {
				console.error(
					`[notifications] dispatch failed (type=${ordered[0]!.type}, to=${ordered[0]!.to}):`,
					err,
				);
			}
		}
		return;
	}
	const enqueued = await enqueueNotifications(ordered);
	const ids = enqueued
		.map((result) => result.notification?.id)
		.filter((id): id is string => Boolean(id));
	await processQueuedNotifications(ids, { shared });
}

function dispatchAfterResponse(inputs: SendNotificationInput[]): Promise<void> {
	if (inputs.length === 0) return Promise.resolve();
	return scheduleAfterResponse(() => dispatchNotifications(inputs));
}

/**
 * Builds one input from refs. Returns null (and logs) when a required ref is
 * missing — a malformed trigger must never take down the mutation.
 */
function makeInput(args: {
	type: SendNotificationInput["type"];
	eventId: string | null;
	to: string;
	entityRefs: EntityRefs;
}): SendNotificationInput | null {
	const definition = getNotificationDefinition(args.type);
	if (!definition) return null;
	try {
		return {
			type: args.type,
			idempotencyKey: definition.buildIdempotencyKey(args.entityRefs),
			to: args.to,
			eventId: args.eventId,
			entityRefs: args.entityRefs,
		};
	} catch (err) {
		console.error(
			`[notifications] ${args.type} trigger skipped:`,
			err instanceof Error ? err.message : String(err),
		);
		return null;
	}
}

/* ------------------------------------------------------------------ */
/* Audience loading (one query per concern)                            */
/* ------------------------------------------------------------------ */

/** participantId → email, for the ids that have a usable address. */
export async function loadNotificationRecipients(
	participantIds: string[],
): Promise<Map<string, string>> {
	const ids = [...new Set(participantIds)];
	if (ids.length === 0) return new Map();
	const rows = await db
		.select({ id: participant.id, email: user.email })
		.from(participant)
		.innerJoin(user, eq(user.id, participant.userId))
		.where(inArray(participant.id, ids));
	const contacts = new Map<string, string>();
	for (const row of rows) {
		const email = row.email?.trim();
		if (email) contacts.set(row.id, email);
	}
	return contacts;
}

/**
 * Donos e membros da equipe que podem agir sobre certificados, com e-mail.
 *
 * O pedido de revisão não tem um destinatário único: quem cuida dos
 * certificados é quem precisa saber. `certificates.manage` é o mesmo critério
 * usado para abrir a tela, então quem vê a fila é quem é avisado.
 */
export async function loadCertificateManagers(
	projectId: string,
): Promise<Array<{ userId: string; email: string }>> {
	const [ownerRow, members] = await Promise.all([
		db.query.project.findFirst({
			where: eq(project.id, projectId),
			columns: { ownerId: true },
			with: { owner: { columns: { id: true, email: true } } },
		}),
		db
			.select({
				userId: projectModerator.userId,
				role: projectModerator.role,
				permissions: projectModerator.permissions,
				email: user.email,
			})
			.from(projectModerator)
			.innerJoin(user, eq(user.id, projectModerator.userId))
			.where(eq(projectModerator.projectId, projectId)),
	]);
	const recipients = new Map<string, string>();
	const owner = ownerRow?.owner;
	const ownerEmail = owner?.email?.trim();
	if (owner && ownerEmail) recipients.set(owner.id, ownerEmail);
	for (const member of members) {
		const isOwner = member.userId === ownerRow?.ownerId;
		const permissions = resolveProjectPermissions(
			member.role,
			member.permissions,
		);
		if (!isOwner && !permissions.includes("certificates.manage")) continue;
		const email = member.email?.trim();
		if (email) recipients.set(member.userId, email);
	}
	return [...recipients.entries()].map(([userId, email]) => ({
		userId,
		email,
	}));
}

/** Inscritos (role `participant`) + fila ativa, sem repetição. */
export async function loadActivityAudience(
	activityId: string,
): Promise<string[]> {
	const [enrolled, queued] = await Promise.all([
		db
			.selectDistinct({
				participantId: participantOnActivity.participantId,
			})
			.from(participantOnActivity)
			.where(
				and(
					eq(participantOnActivity.activityId, activityId),
					eq(participantOnActivity.role, "participant"),
				),
			),
		db
			.selectDistinct({ participantId: activityWaitlist.participantId })
			.from(activityWaitlist)
			.where(
				and(
					eq(activityWaitlist.activityId, activityId),
					inArray(activityWaitlist.status, ["waiting", "offered"]),
				),
			),
	]);
	return [
		...new Set([
			...enrolled.map((row) => row.participantId),
			...queued.map((row) => row.participantId),
		]),
	];
}

/** Só inscritos (role `participant`). */
export async function loadEnrolledAudience(
	activityId: string,
): Promise<string[]> {
	const rows = await db
		.selectDistinct({ participantId: participantOnActivity.participantId })
		.from(participantOnActivity)
		.where(
			and(
				eq(participantOnActivity.activityId, activityId),
				eq(participantOnActivity.role, "participant"),
			),
		);
	return rows.map((row) => row.participantId);
}

/* ------------------------------------------------------------------ */
/* Event-level triggers                                                */
/* ------------------------------------------------------------------ */

/** Organizer removed a registration (recipient captured before the delete). */
export function notifyEventRegistrationRemoved(args: {
	eventId: string;
	registrationId: string;
	participantName: string;
	to: string;
	reason?: string;
}): Promise<void> {
	const input = makeInput({
		type: "event_registration_removed",
		eventId: args.eventId,
		to: args.to,
		entityRefs: {
			registrationId: args.registrationId,
			projectId: args.eventId,
			participantName: args.participantName,
			...(args.reason ? { reason: args.reason } : {}),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/* ------------------------------------------------------------------ */
/* Activity triggers                                                   */
/* ------------------------------------------------------------------ */

/** Newly enrolled participants (never who was already enrolled). */
export function notifyActivityEnrollmentConfirmed(args: {
	eventId: string;
	activityId: string;
	contacts: Map<string, string>;
	enrolled: Array<{ participantId: string; subscribedAt: Date }>;
}): Promise<void> {
	const inputs = args.enrolled.flatMap((entry) => {
		const to = args.contacts.get(entry.participantId);
		if (!to) return [];
		const input = makeInput({
			type: "activity_enrollment_confirmed",
			eventId: args.eventId,
			to,
			entityRefs: {
				activityId: args.activityId,
				participantId: entry.participantId,
				subscribedAt: entry.subscribedAt.toISOString(),
			},
		});
		return input ? [input] : [];
	});
	return dispatchAfterResponse(inputs);
}

/** A confirmable waitlist entry was created for one participant. */
export function notifyActivityWaitlisted(args: {
	eventId: string;
	activityId: string;
	participantId: string;
	to: string;
	enrollmentId: string;
	position?: number;
}): Promise<void> {
	const input = makeInput({
		type: "activity_waitlisted",
		eventId: args.eventId,
		to: args.to,
		entityRefs: {
			activityId: args.activityId,
			participantId: args.participantId,
			enrollmentId: args.enrollmentId,
			...(args.position ? { position: args.position } : {}),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/**
 * Waitlist entries that were just offered a spot. Recipients are loaded inside
 * the deferred work (after the response), so no query runs in the caller's
 * transaction; a rolled-back settlement is later skipped by `validate`.
 */
export function notifyActivityWaitlistOffered(args: {
	eventId: string;
	activityId: string;
	offers: Array<{
		participantId: string;
		enrollmentId: string;
		offeredAt: Date;
		expiresAt: Date;
	}>;
}): Promise<void> {
	if (args.offers.length === 0) return Promise.resolve();
	return scheduleAfterResponse(async () => {
		// Schedule expiry timers for each offer (best-effort; failure doesn't break offer creation)
		for (const offer of args.offers) {
			try {
				const scheduler = await (
					await import("@verific/api/scheduler")
				).getOfferExpiryScheduler();
				await scheduler.schedule({
					enrollmentId: offer.enrollmentId,
					activityId: args.activityId,
					offeredAt: offer.offeredAt.toISOString(),
					expiresAt: offer.expiresAt.toISOString(),
				});
			} catch (err) {
				console.error(
					`[scheduler] Failed to schedule expiry for enrollment ${offer.enrollmentId}:`,
					err instanceof Error ? err.message : String(err),
				);
				// Continue: daily sweep will recover
			}
		}

		const contacts = await loadNotificationRecipients(
			args.offers.map((offer) => offer.participantId),
		);
		const inputs = args.offers.flatMap((offer) => {
			const to = contacts.get(offer.participantId);
			if (!to) return [];
			const input = makeInput({
				type: "activity_waitlist_offered",
				eventId: args.eventId,
				to,
				entityRefs: {
					activityId: args.activityId,
					participantId: offer.participantId,
					enrollmentId: offer.enrollmentId,
					offeredAt: offer.offeredAt.toISOString(),
					offerExpiresAt: offer.expiresAt.toISOString(),
				},
			});
			return input ? [input] : [];
		});
		await dispatchNotifications(inputs);
	});
}

/** Ofertas desfeitas porque o limite baixou: a pessoa volta a esperar. */
export function notifyActivityWaitlistOfferRevoked(args: {
	eventId: string;
	activityId: string;
	revoked: Array<{ participantId: string; enrollmentId: string }>;
	revokedAt: Date;
}): Promise<void> {
	if (args.revoked.length === 0) return Promise.resolve();
	return scheduleAfterResponse(async () => {
		const contacts = await loadNotificationRecipients(
			args.revoked.map((entry) => entry.participantId),
		);
		const inputs = args.revoked.flatMap((entry) => {
			const to = contacts.get(entry.participantId);
			if (!to) return [];
			const input = makeInput({
				type: "activity_waitlist_offer_revoked",
				eventId: args.eventId,
				to,
				entityRefs: {
					activityId: args.activityId,
					participantId: entry.participantId,
					enrollmentId: entry.enrollmentId,
					revokedAt: args.revokedAt.toISOString(),
				},
			});
			return input ? [input] : [];
		});
		await dispatchNotifications(inputs);
	});
}

/** Only the entries actually flipped to `enrolled` by the transaction. */
export function notifyActivityWaitlistPromoted(args: {
	eventId: string;
	activityId: string;
	contacts: Map<string, string>;
	resolved: Array<{
		id: string;
		participantId: string;
		resolvedAt: Date;
	}>;
}): Promise<void> {
	const inputs = args.resolved.flatMap((entry) => {
		const to = args.contacts.get(entry.participantId);
		if (!to) return [];
		const input = makeInput({
			type: "activity_waitlist_promoted",
			eventId: args.eventId,
			to,
			entityRefs: {
				activityId: args.activityId,
				participantId: entry.participantId,
				enrollmentId: entry.id,
				promotedAt: entry.resolvedAt.toISOString(),
			},
		});
		return input ? [input] : [];
	});
	return dispatchAfterResponse(inputs);
}

/** The participant cancelled their own enrollment. */
export function notifyActivityEnrollmentCancelled(args: {
	eventId: string;
	activityId: string;
	participantId: string;
	to: string;
	cancelledAt: Date;
}): Promise<void> {
	const input = makeInput({
		type: "activity_enrollment_cancelled",
		eventId: args.eventId,
		to: args.to,
		entityRefs: {
			activityId: args.activityId,
			participantId: args.participantId,
			cancelledAt: args.cancelledAt.toISOString(),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/** An organizer removed the participant from the waitlist. */
export function notifyActivityWaitlistRemoved(args: {
	eventId: string;
	activityId: string;
	participantId: string;
	to: string;
	removedAt: Date;
}): Promise<void> {
	const input = makeInput({
		type: "activity_waitlist_removed",
		eventId: args.eventId,
		to: args.to,
		entityRefs: {
			activityId: args.activityId,
			participantId: args.participantId,
			removedAt: args.removedAt.toISOString(),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/** An organizer removed the participant from the activity. */
export function notifyActivityEnrollmentRemoved(args: {
	eventId: string;
	activityId: string;
	participantId: string;
	to: string;
	removedAt: Date;
	reason?: string;
}): Promise<void> {
	const input = makeInput({
		type: "activity_enrollment_removed",
		eventId: args.eventId,
		to: args.to,
		entityRefs: {
			activityId: args.activityId,
			participantId: args.participantId,
			removedAt: args.removedAt.toISOString(),
			...(args.reason ? { reason: args.reason } : {}),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/** A user was added as a contributor (moderator) of a project. */
export function notifyProjectContributorAdded(args: {
	projectId: string;
	contributorUserId: string;
	to: string;
	addedByUserId?: string;
}): Promise<void> {
	const input = makeInput({
		type: "project_contributor_added",
		eventId: args.projectId,
		to: args.to,
		entityRefs: {
			projectId: args.projectId,
			contributorUserId: args.contributorUserId,
			...(args.addedByUserId
				? { addedByUserId: args.addedByUserId }
				: {}),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/** A contributor's access to a project was removed. */
export function notifyProjectContributorRemoved(args: {
	projectId: string;
	projectName: string;
	contributorUserId: string;
	contributorName?: string | null;
	to: string;
	removedByName?: string;
	reason?: string;
}): Promise<void> {
	const input = makeInput({
		type: "project_contributor_removed",
		eventId: args.projectId,
		to: args.to,
		entityRefs: {
			projectId: args.projectId,
			contributorUserId: args.contributorUserId,
			projectName: args.projectName,
			recipientName: args.contributorName?.trim() || "contribuidor",
			...(args.removedByName
				? { removedByName: args.removedByName }
				: {}),
			...(args.reason ? { reason: args.reason } : {}),
		},
	});
	return dispatchAfterResponse(input ? [input] : []);
}

/** A project was deleted: notify its former contributors. */
export function notifyProjectDeleted(args: {
	projectId: string;
	projectName: string;
	contributors: Array<{
		userId: string;
		name?: string | null;
		email: string;
	}>;
	deletedByName?: string;
	reason?: string;
}): Promise<void> {
	const inputs = args.contributors.flatMap((contributor) => {
		const to = contributor.email?.trim();
		if (!to) return [];
		const input = makeInput({
			type: "project_deleted",
			// O evento já foi apagado: a linha não pode referenciá-lo
			eventId: null,
			to,
			entityRefs: {
				projectId: args.projectId,
				contributorUserId: contributor.userId,
				projectName: args.projectName,
				recipientName: contributor.name?.trim() || "contribuidor",
				...(args.deletedByName
					? { deletedByName: args.deletedByName }
					: {}),
				...(args.reason ? { reason: args.reason } : {}),
			},
		});
		return input ? [input] : [];
	});
	return dispatchAfterResponse(inputs);
}

/** Date/time/location change, sent to everyone currently enrolled. */
export async function notifyActivityUpdated(args: {
	eventId: string;
	activityId: string;
	changedAt: Date;
	changeSummary?: string;
}): Promise<void> {
	const ids = await loadEnrolledAudience(args.activityId);
	const contacts = await loadNotificationRecipients(ids);
	const inputs = [...contacts.entries()].flatMap(([participantId, to]) => {
		const input = makeInput({
			type: "activity_updated",
			eventId: args.eventId,
			to,
			entityRefs: {
				activityId: args.activityId,
				participantId,
				changedAt: args.changedAt.toISOString(),
				...(args.changeSummary
					? { changeSummary: args.changeSummary }
					: {}),
			},
		});
		return input ? [input] : [];
	});
	return dispatchAfterResponse(inputs);
}

/**
 * Soft cancellation. The audience must be captured BEFORE the transaction
 * closes the active waitlist entries (waitlisted people also get the e-mail).
 */
export async function notifyActivityCancelled(args: {
	eventId: string;
	activityId: string;
	participantIds: string[];
	reason?: string;
}): Promise<void> {
	const contacts = await loadNotificationRecipients(args.participantIds);
	const inputs = [...contacts.entries()].flatMap(([participantId, to]) => {
		const input = makeInput({
			type: "activity_cancelled",
			eventId: args.eventId,
			to,
			entityRefs: {
				activityId: args.activityId,
				participantId,
				...(args.reason ? { reason: args.reason } : {}),
			},
		});
		return input ? [input] : [];
	});
	return dispatchAfterResponse(inputs);
}

/**
 * Um e-mail por pessoa por lote de emissão, listando todos os certificados.
 *
 * `resendId` entra na chave de idempotência: sem ele, avisar de novo quem já
 * recebeu seria descartado pelo `onConflictDoNothing`. O conteúdo continua
 * sendo reconstruído dos certificados, então um reenvio nunca sai com dado
 * velho.
 */
export async function notifyCertificatesAvailable(args: {
	eventId: string;
	userId: string;
	issuanceBatchId: string;
	to: string;
	/** Só em reenvio manual: identifica a rodada de aviso. */
	resendId?: string;
}): Promise<void> {
	const definition = getNotificationDefinition("certificate_available");
	if (!definition) return;
	const entityRefs = {
		projectId: args.eventId,
		userId: args.userId,
		issuanceBatchId: args.issuanceBatchId,
		...(args.resendId ? { resendId: args.resendId } : {}),
	};
	await dispatchNotifications([
		{
			type: "certificate_available",
			idempotencyKey: definition.buildIdempotencyKey(entityRefs),
			to: args.to,
			eventId: args.eventId,
			entityRefs,
		},
	]);
}

/**
 * Convite em lote para o titular emitir o próprio certificado.
 *
 * Uma rodada por chamada: o `invitationBatchId` entra na chave de
 * idempotência, então convidar de novo depois de corrigir presenças alcança a
 * mesma pessoa, e a mesma rodada nunca gera duas cópias. O lote vai pelo
 * caminho de enfileiramento (uma escrita, envio limitado pela cota), não por
 * um envio por pessoa dentro da requisição.
 */
export async function notifyCertificatesReadyToIssue(args: {
	eventId: string;
	invitationBatchId: string;
	recipients: Array<{ userId: string; to: string }>;
}): Promise<void> {
	const definition = getNotificationDefinition("certificate_ready_to_issue");
	if (!definition) return;
	const inputs = args.recipients.flatMap(({ userId, to }) => {
		const input = makeInput({
			type: "certificate_ready_to_issue",
			eventId: args.eventId,
			to,
			entityRefs: {
				projectId: args.eventId,
				userId,
				invitationBatchId: args.invitationBatchId,
			},
		});
		return input ? [input] : [];
	});
	await dispatchAfterResponse(inputs);
}

/** Aviso interno: alguém pediu revisão da própria carga horária. */
export async function notifyCertificateRequestReceived(args: {
	eventId: string;
	requestId: string;
}): Promise<void> {
	const definition = getNotificationDefinition(
		"certificate_request_received",
	);
	if (!definition) return;
	const managers = await loadCertificateManagers(args.eventId);
	const inputs = managers.flatMap((manager) => {
		const input = makeInput({
			type: "certificate_request_received",
			eventId: args.eventId,
			to: manager.email,
			entityRefs: {
				projectId: args.eventId,
				requestId: args.requestId,
				userId: manager.userId,
			},
		});
		return input ? [input] : [];
	});
	await dispatchAfterResponse(inputs);
}

export async function notifyMinimumWorkloadNotMet(args: {
	eventId: string;
	userId: string;
	to: string;
}): Promise<void> {
	const definition = getNotificationDefinition("certificate_minimum_not_met");
	if (!definition) return;
	const entityRefs = {
		projectId: args.eventId,
		userId: args.userId,
	};
	await dispatchNotifications([
		{
			type: "certificate_minimum_not_met",
			idempotencyKey: definition.buildIdempotencyKey(entityRefs),
			to: args.to,
			eventId: args.eventId,
			entityRefs,
		},
	]);
}

/* ------------------------------------------------------------------ */
/* Assinatura remota                                                   */
/* ------------------------------------------------------------------ */

/**
 * Convite para assinar.
 *
 * O destinatário normalmente não tem conta: `to` é o e-mail que o organizador
 * digitou, e o link é derivado do id do pedido — nada é criado para que a
 * pessoa possa assinar.
 */
export async function notifySignatureRequested(args: {
	eventId: string;
	requestId: string;
	to: string;
	tokenVersion: number;
}): Promise<void> {
	const definition = getNotificationDefinition(
		"certificate_signature_requested",
	);
	if (!definition) return;
	const entityRefs: EntityRefs = {
		requestId: args.requestId,
		tokenVersion: args.tokenVersion,
	};
	const input = makeInput({
		type: "certificate_signature_requested",
		eventId: args.eventId,
		to: args.to,
		entityRefs,
	});
	if (!input) return;
	await dispatchAfterResponse([input]);
}

/**
 * Código de verificação.
 *
 * Único tipo daqui que **não** passa pelo `dispatchAfterResponse`: ele carrega
 * um segredo, e a caixa de saída reconstrói as props a partir dos refs. Um
 * código que pudesse ser reconstruído no retry não seria de uso único, então o
 * envio é direto (`sendNotificationNow`), com as props montadas agora e o
 * código em claro só em memória.
 *
 * O que se perde é o reenvio posterior — de propósito. A recuperação é pedir
 * outro código, que é o botão que já existe na página de assinatura.
 */
export async function notifySignatureOtp(args: {
	eventId: string;
	requestId: string;
	to: string;
	code: string;
	expiresAt: Date;
}): Promise<void> {
	const definition = getNotificationDefinition("certificate_signature_otp");
	if (!definition) return;
	const row = await db.query.signatureRequest.findFirst({
		where: eq(signatureRequest.id, args.requestId),
		columns: { signerName: true, projectId: true },
		with: { project: { columns: { name: true } } },
	});
	if (!row) return;
	await sendNotificationNow({
		type: "certificate_signature_otp",
		idempotencyKey: definition.buildIdempotencyKey({
			requestId: args.requestId,
			otpExpiresAt: args.expiresAt.toISOString(),
		}),
		to: args.to,
		eventId: args.eventId,
		entityRefs: { requestId: args.requestId },
		props: {
			signerName: row.signerName,
			eventName: row.project?.name ?? "",
			code: args.code,
			expiresInMinutes: Math.max(
				1,
				Math.round((args.expiresAt.getTime() - Date.now()) / 60000),
			),
		},
	}).catch((err) => {
		// E-mail nunca derruba a mutation: a pessoa pode pedir outro código.
		console.error("[notifications] falha ao enviar o código:", err);
	});
}

/** Lembrete para quem ainda não assinou. */
export async function notifySignatureReminder(args: {
	eventId: string;
	requestId: string;
	to: string;
	tokenVersion: number;
}): Promise<void> {
	const definition = getNotificationDefinition(
		"certificate_signature_reminder",
	);
	if (!definition) return;
	const entityRefs: EntityRefs = {
		requestId: args.requestId,
		tokenVersion: args.tokenVersion,
	};
	const input = makeInput({
		type: "certificate_signature_reminder",
		eventId: args.eventId,
		to: args.to,
		entityRefs,
	});
	if (!input) return;
	await dispatchAfterResponse([input]);
}

/** Aviso à organização de que alguém assinou. */
export async function notifySignatureCompleted(args: {
	eventId: string;
	requestId: string;
	to: string;
}): Promise<void> {
	const definition = getNotificationDefinition(
		"certificate_signature_completed",
	);
	if (!definition) return;
	const entityRefs: EntityRefs = { requestId: args.requestId };
	const input = makeInput({
		type: "certificate_signature_completed",
		eventId: args.eventId,
		to: args.to,
		entityRefs,
	});
	if (!input) return;
	await dispatchAfterResponse([input]);
}
