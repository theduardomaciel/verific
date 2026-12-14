import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { and, eq, isNull } from "@verific/drizzle/orm";
import { eventCertificate, project } from "@verific/drizzle/schema";

import { assertCertificateArchiveGate } from "./archive";
import {
	buildCertificateCandidates,
	type CertificateKind,
	type CertificateScope,
} from "./candidates";
import { activityKeyFor, issueCertificates } from "./issue";
import { assertCertificateSignatureGate } from "./signature-gate";

/**
 * Emissão pelo próprio titular (modo `on_demand`).
 *
 * A ordem das checagens é a que o titular entende: primeiro "este evento deixa
 * eu emitir?", depois "o que eu posso emitir?", depois "já emiti isso?". Só
 * então o documento é criado.
 *
 * O snapshot continua sendo calculado no servidor: nada de carga, nome ou
 * papel vem do cliente. A emissão em si reaproveita `issueCertificates`, com o
 * cálculo restrito a este titular e `origin: "self"`.
 */

export interface IssueMyCertificateInput {
	projectId: string;
	userId: string;
	kind: CertificateKind;
	scope: CertificateScope;
	activityId?: string | null;
}

export interface IssueMyCertificateResult {
	certificateId: string;
	code: string;
	/** `true` quando já existia um certificado ativo igual (duplo clique). */
	alreadyIssued: boolean;
}

export async function issueMyCertificate(
	input: IssueMyCertificateInput,
): Promise<IssueMyCertificateResult> {
	const projectRow = await db.query.project.findFirst({
		where: eq(project.id, input.projectId),
		columns: {
			id: true,
			isArchived: true,
			certificateSettings: true,
		},
	});
	if (!projectRow) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Evento não encontrado.",
		});
	}

	const settings = parseCertificateSettings(projectRow.certificateSettings);
	if (settings.issuance.mode !== "on_demand") {
		throw new TRPCError({
			code: "FORBIDDEN",
			message:
				"Este evento não permite que o participante emita o próprio certificado.",
		});
	}
	if (!settings.holderScopes[input.scope]) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message:
				"Este evento não deixa o participante emitir este documento.",
		});
	}
	assertCertificateArchiveGate(projectRow);

	const preview = await buildCertificateCandidates({
		eventId: input.projectId,
		kind: input.kind,
		scope: input.scope,
		activityId: input.activityId,
		userId: input.userId,
	});
	await assertCertificateSignatureGate({
		projectId: input.projectId,
		settings,
		audience: "holder",
	});
	const candidate = preview.candidates[0];
	if (!candidate) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Inscrição não encontrada neste evento.",
		});
	}

	// Duplo clique (ou recarregar e emitir de novo) devolve o mesmo documento:
	// o índice único impede a segunda linha, e o titular merece o código.
	const activityKey = activityKeyFor(candidate);
	const existing = await db.query.eventCertificate.findFirst({
		where: and(
			eq(eventCertificate.projectId, input.projectId),
			eq(eventCertificate.userId, input.userId),
			eq(eventCertificate.kind, input.kind),
			eq(eventCertificate.scope, input.scope),
			eq(eventCertificate.activityKey, activityKey),
			isNull(eventCertificate.revokedAt),
		),
		columns: { id: true, code: true },
	});
	if (existing) {
		return {
			certificateId: existing.id,
			code: existing.code,
			alreadyIssued: true,
		};
	}

	if (!candidate.eligible) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				candidate.reason ??
				"Você não está elegível a este certificado.",
		});
	}

	const result = await issueCertificates({
		projectId: input.projectId,
		// Sem organização envolvida: quem dispara é o próprio titular.
		actorUserId: input.userId,
		kind: input.kind,
		scope: input.scope,
		activityId: input.activityId,
		rows: [{ userId: input.userId }],
		userId: input.userId,
		origin: "self",
	});

	const [issued] = await db
		.select({ id: eventCertificate.id, code: eventCertificate.code })
		.from(eventCertificate)
		.where(
			and(
				eq(eventCertificate.issuanceBatchId, result.batchId),
				eq(eventCertificate.userId, input.userId),
				isNull(eventCertificate.revokedAt),
			),
		);
	if (!issued) {
		throw new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			message: "Não foi possível emitir o certificado.",
		});
	}

	return {
		certificateId: issued.id,
		code: issued.code,
		alreadyIssued: false,
	};
}
