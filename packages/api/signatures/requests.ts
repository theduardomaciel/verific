import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { and, eq, inArray, lt } from "@verific/drizzle/orm";
import {
	eventSignature,
	project,
	signatureRequest,
	user,
	type SignatureRequestStatus,
} from "@verific/drizzle/schema";
import { env } from "@verific/env";

import { recordEvent } from "../lib/event-log";
import { appendEvidence } from "./evidence";
import { normalizeCpf, normalizeEmail } from "./tokens";

/**
 * Lado do organizador: criar, reenviar, revogar e listar convites de
 * assinatura. O lado público (o signatário) fica em `signing.ts`.
 */

export function signatureRequestTtlMs(): number {
	const days = env.SIGNATURE_REQUEST_TTL_DAYS ?? 7;
	return days * 24 * 60 * 60 * 1000;
}

/** Estados em que o link ainda vale. Espelha o índice único parcial. */
export const LIVE_REQUEST_STATUSES: SignatureRequestStatus[] = [
	"pending",
	"sent",
	"viewed",
	"authenticated",
];

export function isLiveStatus(status: string): boolean {
	return (LIVE_REQUEST_STATUSES as string[]).includes(status);
}

export interface CreateSignatureRequestInput {
	projectId: string;
	signerName: string;
	signerTitle?: string | null;
	signerEmail: string;
	signerCpf?: string | null;
	signerRole?: string | null;
	/** Quem está convidando. */
	actorUserId: string;
}

export interface CreatedSignatureRequest {
	id: string;
	signerName: string;
	signerEmail: string;
	expiresAt: Date;
}

/**
 * Cria o convite.
 *
 * Nasce já como `sent`: o e-mail é disparado depois do commit e uma linha
 * `pending` só existiria se o envio fosse parte da transação, o que ele não é
 * (falha de e-mail nunca desfaz a criação do convite — o organizador reenvia).
 */
export async function createSignatureRequest(
	input: CreateSignatureRequestInput,
): Promise<CreatedSignatureRequest> {
	const email = normalizeEmail(input.signerEmail);
	const cpf = normalizeCpf(input.signerCpf);
	const expiresAt = new Date(Date.now() + signatureRequestTtlMs());

	try {
		return await db.transaction(async (tx) => {
			const [created] = await tx
				.insert(signatureRequest)
				.values({
					projectId: input.projectId,
					signerName: input.signerName.trim(),
					signerTitle: input.signerTitle?.trim() || null,
					signerEmail: email,
					signerCpf: cpf,
					signerRole: input.signerRole?.trim() || null,
					status: "sent",
					tokenExpiresAt: expiresAt,
					sentAt: new Date(),
					createdByUserId: input.actorUserId,
				})
				.returning();

			if (!created) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "Não foi possível criar o convite de assinatura.",
				});
			}

			await appendEvidence(tx, {
				requestId: created.id,
				type: "link_issued",
				payload: {
					expiresAt: expiresAt.toISOString(),
					tokenVersion: created.tokenVersion,
					hasCpf: cpf !== null,
				},
			});

			await recordEvent(tx, {
				projectId: input.projectId,
				actorUserId: input.actorUserId,
				type: "certificate.signature_requested",
				metadata: {
					signatureRequestId: created.id,
					signerName: created.signerName,
				},
			});

			return {
				id: created.id,
				signerName: created.signerName,
				signerEmail: created.signerEmail,
				expiresAt,
			};
		});
	} catch (error) {
		// Violação do índice único parcial: já existe convite vivo para esta
		// pessoa neste evento.
		if (isUniqueViolation(error)) {
			throw new TRPCError({
				code: "CONFLICT",
				message:
					"Já existe um convite de assinatura em aberto para este e-mail. Reenvie o existente ou revogue-o antes de criar outro.",
			});
		}
		throw error;
	}
}

/**
 * Reenvia: incrementa `token_version`, o que invalida o link anterior, e
 * reinicia o prazo. O token novo é reconstruído por quem for montar o e-mail.
 */
export async function resendSignatureRequest(input: {
	requestId: string;
	projectId: string;
	actorUserId: string;
}): Promise<{ expiresAt: Date }> {
	const expiresAt = new Date(Date.now() + signatureRequestTtlMs());
	await db.transaction(async (tx) => {
		const existing = await loadRequest(
			tx,
			input.requestId,
			input.projectId,
		);
		if (!isLiveStatus(existing.status)) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"Este convite não está mais em aberto. Crie um novo convite para reenviar.",
			});
		}
		await tx
			.update(signatureRequest)
			.set({
				tokenVersion: existing.tokenVersion + 1,
				status: "sent",
				tokenExpiresAt: expiresAt,
				sentAt: new Date(),
				// O código anterior não vale mais para a nova rodada.
				otpCodeHash: null,
				otpExpiresAt: null,
				otpAttempts: 0,
				authenticatedAt: null,
				boundFingerprint: null,
			})
			.where(eq(signatureRequest.id, input.requestId));

		await appendEvidence(tx, {
			requestId: input.requestId,
			type: "link_resent",
			payload: {
				tokenVersion: existing.tokenVersion + 1,
				expiresAt: expiresAt.toISOString(),
			},
		});

		await recordEvent(tx, {
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.signature_requested",
			metadata: {
				signatureRequestId: input.requestId,
				resend: true,
			},
		});
	});
	return { expiresAt };
}

/** Revoga: o link morre na hora, sem apagar o rastro do que aconteceu. */
export async function revokeSignatureRequest(input: {
	requestId: string;
	projectId: string;
	actorUserId: string;
}): Promise<void> {
	await db.transaction(async (tx) => {
		const existing = await loadRequest(
			tx,
			input.requestId,
			input.projectId,
		);
		if (existing.status === "revoked") return;
		await tx
			.update(signatureRequest)
			.set({
				status: "revoked",
				otpCodeHash: null,
				otpExpiresAt: null,
				authenticatedAt: null,
			})
			.where(eq(signatureRequest.id, input.requestId));

		await appendEvidence(tx, {
			requestId: input.requestId,
			type: "link_revoked",
			payload: { previousStatus: existing.status },
		});

		await recordEvent(tx, {
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.signature_revoked",
			metadata: {
				signatureRequestId: input.requestId,
				previousStatus: existing.status,
			},
		});
	});
}

/**
 * Expira os convites vencidos. Idempotente e sem transação longa: uma linha por
 * vez, para a trilha de cada pedido ganhar a sua evidência.
 */
export async function expireSignatureRequests(
	now: Date = new Date(),
): Promise<{ expired: number }> {
	const due = await db
		.select({
			id: signatureRequest.id,
			projectId: signatureRequest.projectId,
		})
		.from(signatureRequest)
		.where(
			and(
				inArray(signatureRequest.status, LIVE_REQUEST_STATUSES),
				lt(signatureRequest.tokenExpiresAt, now),
			),
		)
		.limit(200);

	let expired = 0;
	for (const row of due) {
		await db.transaction(async (tx) => {
			const [updated] = await tx
				.update(signatureRequest)
				.set({
					status: "expired",
					otpCodeHash: null,
					otpExpiresAt: null,
					authenticatedAt: null,
				})
				// Guarda contra corrida com uma assinatura que chegou no meio.
				.where(
					and(
						eq(signatureRequest.id, row.id),
						inArray(signatureRequest.status, LIVE_REQUEST_STATUSES),
						lt(signatureRequest.tokenExpiresAt, now),
					),
				)
				.returning({ id: signatureRequest.id });
			if (!updated) return;
			await appendEvidence(tx, {
				requestId: row.id,
				type: "expired",
				payload: { at: now.toISOString() },
			});
			expired += 1;
		});
	}
	return { expired };
}

export interface SignatureRequestListRow {
	id: string;
	signerName: string;
	signerTitle: string | null;
	signerEmail: string;
	signerRole: string | null;
	status: SignatureRequestStatus;
	tokenVersion: number;
	tokenExpiresAt: Date | null;
	sentAt: Date | null;
	firstViewedAt: Date | null;
	signedAt: Date | null;
	declinedAt: Date | null;
	declineReason: string | null;
	authMethod: string | null;
	signatureId: string | null;
	hasLiveLink: boolean;
}

/** Lista para o painel. Não devolve nome/CPF completos além do necessário. */
export async function listSignatureRequests(
	projectId: string,
): Promise<SignatureRequestListRow[]> {
	const rows = await db
		.select()
		.from(signatureRequest)
		.where(eq(signatureRequest.projectId, projectId))
		.orderBy(signatureRequest.createdAt);

	return rows.map((row) => ({
		id: row.id,
		signerName: row.signerName,
		signerTitle: row.signerTitle,
		signerEmail: row.signerEmail,
		signerRole: row.signerRole,
		status: row.status,
		tokenVersion: row.tokenVersion,
		tokenExpiresAt: row.tokenExpiresAt,
		sentAt: row.sentAt,
		firstViewedAt: row.firstViewedAt,
		signedAt: row.signedAt,
		declinedAt: row.declinedAt,
		declineReason: row.declineReason,
		authMethod: row.authMethod,
		signatureId: row.signatureId,
		hasLiveLink: isLiveStatus(row.status) && !!row.tokenExpiresAt,
	}));
}

/**
 * Quantos convites vivos ainda faltam assinar. É o que o portão de emissão
 * (`signaturePolicy: "required"`) consulta. `signed` não é estado vivo, então
 * a lista de estados vivos já é exatamente "ainda falta assinar".
 */
export async function countOutstandingSignatureRequests(
	projectId: string,
): Promise<number> {
	const rows = await db
		.select({ id: signatureRequest.id })
		.from(signatureRequest)
		.where(
			and(
				eq(signatureRequest.projectId, projectId),
				inArray(signatureRequest.status, LIVE_REQUEST_STATUSES),
			),
		);
	return rows.length;
}

/** Linha carregada e conferida contra o evento do chamador. */
async function loadRequest(
	tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
	requestId: string,
	projectId: string,
) {
	const row = await tx.query.signatureRequest.findFirst({
		where: and(
			eq(signatureRequest.id, requestId),
			eq(signatureRequest.projectId, projectId),
		),
	});
	if (!row) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Convite de assinatura não encontrado.",
		});
	}
	return row;
}

/**
 * Dados do signatário para o bloco impresso no certificado, resolvidos pela
 * linha de `event_signatures` que o modelo referencia.
 */
export async function loadSignatureProvenance(signatureIds: string[]): Promise<
	Map<
		string,
		{
			origin: "organizer" | "remote";
			authMethod: string | null;
			signedAt: Date | null;
			requestId: string | null;
		}
	>
> {
	const out = new Map<
		string,
		{
			origin: "organizer" | "remote";
			authMethod: string | null;
			signedAt: Date | null;
			requestId: string | null;
		}
	>();
	if (signatureIds.length === 0) return out;

	const rows = await db
		.select({
			signatureId: signatureRequest.signatureId,
			authMethod: signatureRequest.authMethod,
			signedAt: signatureRequest.signedAt,
			requestId: signatureRequest.id,
		})
		.from(signatureRequest)
		.where(inArray(signatureRequest.signatureId, signatureIds));
	for (const row of rows) {
		if (!row.signatureId) continue;
		out.set(row.signatureId, {
			origin: "remote",
			authMethod: row.authMethod,
			signedAt: row.signedAt,
			requestId: row.requestId,
		});
	}

	const remaining = signatureIds.filter((id) => !out.has(id));
	if (remaining.length > 0) {
		const signatures = await db
			.select({ id: eventSignature.id, origin: eventSignature.origin })
			.from(eventSignature)
			.where(inArray(eventSignature.id, remaining));
		for (const signature of signatures) {
			out.set(signature.id, {
				origin: signature.origin === "remote" ? "remote" : "organizer",
				authMethod: null,
				signedAt: null,
				requestId: null,
			});
		}
	}
	return out;
}

function isUniqueViolation(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		(error as { code?: unknown }).code === "23505"
	);
}

/**
 * E-mail de quem organiza o evento, para o aviso de "assinatura concluída".
 *
 * Vive aqui, e não no router, porque dois caminhos precisam dele: a mutation
 * pública (depois do commit) e o job de varredura.
 */
export async function loadProjectOwnerEmail(
	projectId: string,
): Promise<string | null> {
	const rows = await db
		.select({ email: user.email })
		.from(project)
		.innerJoin(user, eq(user.id, project.ownerId))
		.where(eq(project.id, projectId));
	return rows[0]?.email ?? null;
}
