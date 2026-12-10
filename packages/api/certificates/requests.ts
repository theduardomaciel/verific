import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import {
	CERTIFICATE_REQUEST_MESSAGE_MAX,
	requestMessageRequired,
	type CertificateRequestReason,
	type CertificateRequestStatus,
} from "@verific/drizzle/certificate-requests";
import { and, count, desc, eq } from "@verific/drizzle/orm";
import {
	activity,
	certificateRequest,
	participant,
} from "@verific/drizzle/schema";

/**
 * Fila de revisão da carga horária.
 *
 * A carga vem da presença registrada; quem acha que ficou algo de fora abre um
 * pedido e a organização olha. O pedido nunca mexe na carga por conta própria —
 * quem muda a carga é a presença, corrigida no lugar certo.
 */

export interface CreateReviewRequestInput {
	projectId: string;
	userId: string;
	reason: CertificateRequestReason;
	activityId?: string | null;
	message?: string | null;
}

export interface CreateReviewRequestResult {
	requestId: string;
	/** `false` quando já havia um pedido aberto igual (duplo clique). */
	created: boolean;
}

export async function createCertificateReviewRequest(
	input: CreateReviewRequestInput,
): Promise<CreateReviewRequestResult> {
	const participantRow = await db.query.participant.findFirst({
		where: and(
			eq(participant.projectId, input.projectId),
			eq(participant.userId, input.userId),
		),
		columns: { id: true },
	});
	if (!participantRow) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Inscrição não encontrada neste evento.",
		});
	}

	if (input.activityId) {
		const activityRow = await db.query.activity.findFirst({
			where: and(
				eq(activity.id, input.activityId),
				eq(activity.projectId, input.projectId),
			),
			columns: { id: true },
		});
		if (!activityRow) {
			throw new TRPCError({
				code: "NOT_FOUND",
				message: "Atividade não encontrada neste evento.",
			});
		}
	}

	const message = input.message?.trim() || null;
	if (requestMessageRequired(input.reason) && !message) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Descreva o que precisa ser revisto.",
		});
	}

	const [inserted] = await db
		.insert(certificateRequest)
		.values({
			projectId: input.projectId,
			participantId: participantRow.id,
			userId: input.userId,
			activityId: input.activityId ?? null,
			reason: input.reason,
			message: message
				? message.slice(0, CERTIFICATE_REQUEST_MESSAGE_MAX)
				: null,
		})
		// Um pedido aberto por (participante, atividade): pedir duas vezes é
		// o mesmo pedido, e o índice parcial é quem garante isso na corrida.
		.onConflictDoNothing()
		.returning({ id: certificateRequest.id });
	if (inserted) return { requestId: inserted.id, created: true };

	const existing = await db.query.certificateRequest.findFirst({
		where: and(
			eq(certificateRequest.projectId, input.projectId),
			eq(certificateRequest.participantId, participantRow.id),
			eq(certificateRequest.status, "open"),
			input.activityId
				? eq(certificateRequest.activityId, input.activityId)
				: undefined,
		),
		columns: { id: true },
	});
	if (!existing) {
		// Conflito sem pedido aberto correspondente: o índice mudou entre a
		// escrita e a leitura (alguém resolveu). Vale pedir de novo.
		throw new TRPCError({
			code: "CONFLICT",
			message: "Não foi possível registrar o pedido. Tente novamente.",
		});
	}
	return { requestId: existing.id, created: false };
}

export interface ListReviewRequestsInput {
	projectId: string;
	status: CertificateRequestStatus;
	page: number;
	pageSize: number;
}

export async function listCertificateReviewRequests(
	input: ListReviewRequestsInput,
) {
	const where = and(
		eq(certificateRequest.projectId, input.projectId),
		eq(certificateRequest.status, input.status),
	);
	const [totalRows, rows] = await Promise.all([
		db.select({ value: count() }).from(certificateRequest).where(where),
		db.query.certificateRequest.findMany({
			where,
			columns: {
				id: true,
				reason: true,
				message: true,
				status: true,
				createdAt: true,
				resolvedAt: true,
			},
			with: {
				participant: {
					columns: { id: true, displayName: true },
					with: { user: { columns: { name: true } } },
				},
				activity: { columns: { id: true, name: true } },
				resolvedBy: { columns: { name: true } },
			},
			orderBy: [desc(certificateRequest.createdAt)],
			limit: input.pageSize,
			offset: (input.page - 1) * input.pageSize,
		}),
	]);

	return {
		requests: rows.map((row) => ({
			id: row.id,
			reason: row.reason as CertificateRequestReason,
			message: row.message,
			status: row.status as CertificateRequestStatus,
			createdAt: row.createdAt,
			resolvedAt: row.resolvedAt,
			resolvedByName: row.resolvedBy?.name ?? null,
			participantId: row.participant?.id ?? null,
			participantName:
				row.participant?.displayName?.trim() ||
				row.participant?.user.name ||
				"Participante",
			activityId: row.activity?.id ?? null,
			activityName: row.activity?.name ?? null,
		})),
		total: totalRows[0]?.value ?? 0,
		page: input.page,
		pageSize: input.pageSize,
	};
}

export interface ResolveReviewRequestInput {
	projectId: string;
	requestId: string;
	actorUserId: string;
	status: Extract<CertificateRequestStatus, "resolved" | "dismissed">;
}

export async function resolveCertificateReviewRequest(
	input: ResolveReviewRequestInput,
) {
	const [updated] = await db
		.update(certificateRequest)
		.set({
			status: input.status,
			resolvedAt: new Date(),
			resolvedByUserId: input.actorUserId,
		})
		.where(
			and(
				eq(certificateRequest.id, input.requestId),
				eq(certificateRequest.projectId, input.projectId),
				eq(certificateRequest.status, "open"),
			),
		)
		.returning({ id: certificateRequest.id });
	if (!updated) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Pedido não encontrado ou já finalizado.",
		});
	}
	return { resolved: true as const };
}
