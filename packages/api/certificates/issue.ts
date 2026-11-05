import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";

import { db } from "@verific/drizzle";
import type { CertificateSnapshot } from "@verific/drizzle/certificate-template";
import { and, eq, isNull } from "@verific/drizzle/orm";
import {
	documentTemplate,
	eventCertificate,
	eventLog,
} from "@verific/drizzle/schema";

import { assertCertificateArchiveGate } from "./archive";
import { buildCertificateCandidates } from "./candidates";
import { generateCertificateCode } from "./codes";
import { loadSnapshotFormFields } from "./form-values";
import { ensureCertificateTemplate } from "./template";

import type { CertificateKind, CertificateScope } from "./candidates";

export interface IssueCertificateRow {
	userId: string;
	holderName?: string;
	workloadMinutes?: number;
	roleLabel?: string;
	activityTitle?: string;
}

export interface IssueCertificatesInput {
	projectId: string;
	actorUserId: string;
	kind: CertificateKind;
	scope: CertificateScope;
	activityId?: string | null;
	rows: IssueCertificateRow[];
}

function snapshotFor(input: {
	candidate: Awaited<
		ReturnType<typeof buildCertificateCandidates>
	>["candidates"][number];
	project: Awaited<ReturnType<typeof buildCertificateCandidates>>["project"];
	settings: Awaited<
		ReturnType<typeof buildCertificateCandidates>
	>["settings"];
	override: IssueCertificateRow;
	formFields: CertificateSnapshot["formFields"];
}): CertificateSnapshot {
	const overrides: CertificateSnapshot["overrides"] = {};
	if (input.override.holderName)
		overrides.holderName = input.override.holderName;
	if (input.override.workloadMinutes !== undefined)
		overrides.workloadMinutes = input.override.workloadMinutes;
	if (input.override.roleLabel)
		overrides.rolePhrase = input.override.roleLabel;
	if (input.override.activityTitle)
		overrides.activityTitle = input.override.activityTitle;

	const activities = input.candidate.activities.map((activity) =>
		input.override.activityTitle &&
		input.candidate.activityId === activity.id
			? { ...activity, title: input.override.activityTitle }
			: activity,
	);

	return {
		holderName: input.override.holderName ?? input.candidate.holderName,
		workloadMinutes:
			input.override.workloadMinutes ?? input.candidate.workloadMinutes,
		roleLabel: input.override.roleLabel ?? input.candidate.roleLabel,
		formFields: input.formFields,
		activities,
		event: {
			name: input.project.name,
			startDate: input.project.startDate.toISOString(),
			endDate: input.project.endDate.toISOString(),
			institution: input.settings.issuer.institution,
			edition: input.settings.issuer.edition,
			acronym: input.settings.issuer.acronym,
			modality: input.settings.issuer.modality,
		},
		overrides,
	};
}

export async function issueCertificates(input: IssueCertificatesInput) {
	const preview = await buildCertificateCandidates({
		eventId: input.projectId,
		kind: input.kind,
		scope: input.scope,
		activityId: input.activityId,
	});
	assertCertificateArchiveGate(preview.project);
	const byUser = new Map(
		preview.candidates.map((candidate) => [candidate.userId, candidate]),
	);
	const batchId = randomUUID();
	const selected = input.rows
		.map((row) => ({ row, candidate: byUser.get(row.userId) }))
		.filter(
			(
				item,
			): item is {
				row: IssueCertificateRow;
				candidate: NonNullable<typeof item.candidate>;
			} => Boolean(item.candidate?.eligible),
		);
	const minimumNotMetUserIds = input.rows.flatMap((row) => {
		const candidate = byUser.get(row.userId);
		return candidate &&
			!candidate.eligible &&
			candidate.reason === "Carga horária mínima não atingida."
			? [row.userId]
			: [];
	});

	if (selected.length === 0) {
		return {
			batchId,
			issued: 0,
			skipped: input.rows.length,
			issuedUserIds: [] as string[],
			minimumNotMetUserIds,
		};
	}

	const result = await db.transaction(async (tx) => {
		const template = await ensureCertificateTemplate(tx, {
			projectId: input.projectId,
			kind: input.kind,
			scope: input.scope,
			settings: preview.settings,
			eventName: preview.project.name,
			createdByUserId: input.actorUserId,
		});
		if (!template.ready) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"Modelo ainda é rascunho: adicione o bloco de verificação antes de emitir.",
			});
		}

		const formFieldsByParticipant = await loadSnapshotFormFields(
			selected.map((item) => item.candidate.participantId),
		);

		let issued = 0;
		const issuedUserIds: string[] = [];
		for (const { row, candidate } of selected) {
			const snapshot = snapshotFor({
				candidate,
				project: preview.project,
				settings: preview.settings,
				override: row,
				formFields:
					formFieldsByParticipant.get(candidate.participantId) ?? {},
			});
			const inserted = await tx
				.insert(eventCertificate)
				.values({
					projectId: input.projectId,
					userId: candidate.userId,
					participantId: candidate.participantId,
					kind: input.kind,
					scope: input.scope,
					activityId: candidate.activityId,
					activityKey: candidate.activityId ?? "",
					templateId: template.id,
					templateVersion: template.version,
					snapshot,
					code: generateCertificateCode(),
					issuedByUserId: input.actorUserId,
					issuanceBatchId: batchId,
				})
				.onConflictDoNothing()
				.returning({ id: eventCertificate.id });
			if (inserted.length > 0) issued++;
			if (inserted.length > 0) issuedUserIds.push(candidate.userId);
		}

		await tx.insert(eventLog).values({
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.issued",
			metadata: {
				batchId,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId ?? null,
				issued,
				skipped: input.rows.length - issued,
			},
		});

		return {
			batchId,
			issued,
			skipped: input.rows.length - issued,
			issuedUserIds,
			minimumNotMetUserIds,
		};
	});

	return result;
}

export async function reissueCertificate(input: {
	projectId: string;
	certificateId: string;
	actorUserId: string;
	overrides?: Omit<IssueCertificateRow, "userId">;
}) {
	const old = await db.query.eventCertificate.findFirst({
		where: and(
			eq(eventCertificate.id, input.certificateId),
			eq(eventCertificate.projectId, input.projectId),
		),
	});
	if (!old) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Certificado não encontrado.",
		});
	}
	if (old.revokedAt) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Este certificado já foi revogado.",
		});
	}

	const kind = old.kind as CertificateKind;
	const scope = old.scope as CertificateScope;
	const preview = await buildCertificateCandidates({
		eventId: input.projectId,
		kind,
		scope,
		activityId: old.activityId,
	});
	assertCertificateArchiveGate(preview.project);
	const candidate = preview.candidates.find(
		(row) => row.userId === old.userId && row.activityId === old.activityId,
	);
	if (!candidate) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Pessoa não encontrada para reemissão.",
		});
	}

	const batchId = randomUUID();
	const formFieldsByParticipant = await loadSnapshotFormFields([
		candidate.participantId,
	]);
	const result = await db.transaction(async (tx) => {
		const template = await ensureCertificateTemplate(tx, {
			projectId: input.projectId,
			kind,
			scope,
			settings: preview.settings,
			eventName: preview.project.name,
			createdByUserId: input.actorUserId,
		});
		if (!template.ready) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message:
					"Modelo ainda é rascunho: adicione o bloco de verificação antes de emitir.",
			});
		}
		const revoked = await tx
			.update(eventCertificate)
			.set({
				revokedAt: new Date(),
				revokedReason: "re-issued",
			})
			.where(
				and(
					eq(eventCertificate.id, old.id),
					isNull(eventCertificate.revokedAt),
				),
			)
			.returning({ id: eventCertificate.id });
		if (revoked.length === 0) {
			throw new TRPCError({
				code: "CONFLICT",
				message: "O certificado mudou; recarregue e tente novamente.",
			});
		}

		const [created] = await tx
			.insert(eventCertificate)
			.values({
				projectId: input.projectId,
				userId: candidate.userId,
				participantId: candidate.participantId,
				kind,
				scope,
				activityId: candidate.activityId,
				activityKey: candidate.activityId ?? "",
				templateId: template.id,
				templateVersion: template.version,
				snapshot: snapshotFor({
					candidate,
					project: preview.project,
					settings: preview.settings,
					override: {
						userId: candidate.userId,
						...input.overrides,
					},
					formFields:
						formFieldsByParticipant.get(candidate.participantId) ??
						old.snapshot.formFields ??
						{},
				}),
				code: generateCertificateCode(),
				issuedByUserId: input.actorUserId,
				issuanceBatchId: batchId,
			})
			.returning({
				id: eventCertificate.id,
				code: eventCertificate.code,
			});
		if (!created) {
			throw new TRPCError({
				code: "INTERNAL_SERVER_ERROR",
				message: "Não foi possível reemitir o certificado.",
			});
		}

		await tx
			.update(eventCertificate)
			.set({ supersededByCertificateId: created.id })
			.where(eq(eventCertificate.id, old.id));

		await tx.insert(eventLog).values({
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.reissued",
			metadata: {
				oldCertificateId: old.id,
				newCertificateId: created.id,
				batchId,
				overrides: input.overrides ?? {},
			},
		});

		return { certificateId: created.id, code: created.code, batchId };
	});

	return result;
}

export async function revokeCertificate(input: {
	projectId: string;
	certificateId: string;
	actorUserId: string;
	reason: string;
}) {
	const updated = await db
		.update(eventCertificate)
		.set({
			revokedAt: new Date(),
			revokedReason: input.reason,
		})
		.where(
			and(
				eq(eventCertificate.id, input.certificateId),
				eq(eventCertificate.projectId, input.projectId),
				isNull(eventCertificate.revokedAt),
			),
		)
		.returning({ id: eventCertificate.id });

	if (updated.length === 0) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Certificado ativo não encontrado.",
		});
	}

	await db.insert(eventLog).values({
		projectId: input.projectId,
		actorUserId: input.actorUserId,
		type: "certificate.revoked",
		metadata: {
			certificateId: input.certificateId,
			reason: input.reason,
		},
	});

	return { revoked: true };
}

export async function getActiveTemplateVersion(input: {
	projectId: string;
	kind: CertificateKind;
	scope: CertificateScope;
}) {
	return db.query.documentTemplate.findFirst({
		where: and(
			eq(documentTemplate.projectId, input.projectId),
			eq(documentTemplate.kind, `certificate_${input.kind}`),
			eq(documentTemplate.scope, input.scope),
		),
	});
}
