import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";

import { db } from "@verific/drizzle";
import {
	CERTIFICATE_RECEPTION_ACTIVITY_ID,
	templateScopeForIssueScope,
	type CertificateSnapshot,
} from "@verific/drizzle/certificate-template";
import { and, eq, inArray, isNull, sql } from "@verific/drizzle/orm";
import {
	documentTemplate,
	eventCertificate,
	eventLog,
} from "@verific/drizzle/schema";

import { assertCertificateArchiveGate } from "./archive";
import { buildCertificateCandidates } from "./candidates";
import { generateCertificateCode } from "./codes";
import { loadSnapshotFormFields } from "./form-values";
import { sealCertification } from "./seal";
import { ensureCertificateTemplate } from "./template";

import type { Tx } from "../seats";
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
	/**
	 * Restringe o cálculo a um titular. A emissão sob demanda passa isto para
	 * não varrer o evento inteiro por causa de uma pessoa.
	 */
	userId?: string;
	/** `self` quando o próprio titular emite. */
	origin?: "organizer" | "self";
}

/**
 * Valor de `event_certificates.activity_key`: o id da atividade, `"reception"`
 * para o documento de recepção (que não tem atividade) e `""` no escopo
 * evento. O índice único usa a coluna junto com o escopo, então os três nunca
 * colidem.
 */
export function activityKeyFor(candidate: {
	scope: CertificateScope;
	activityId: string | null;
}) {
	if (candidate.activityId) return candidate.activityId;
	return candidate.scope === "reception"
		? CERTIFICATE_RECEPTION_ACTIVITY_ID
		: "";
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
		reception: input.candidate.reception,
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

/**
 * Modo restrito: ao emitir o certificado geral, os certificados por
 * atividade ativos da mesma pessoa/tipo passam a apontar para ele e são
 * revogados. A página de verificação mostra "substituído" com o link.
 */
async function supersedeActivityCertificates(
	tx: Tx,
	input: {
		projectId: string;
		kind: string;
		userIds: readonly string[];
		eventCertificateIdByUser: ReadonlyMap<string, string>;
	},
): Promise<string[]> {
	const userIds = [...new Set(input.userIds)].filter(Boolean);
	if (userIds.length === 0) return [];

	const activeActivityCertificates = await tx
		.select({
			id: eventCertificate.id,
			userId: eventCertificate.userId,
		})
		.from(eventCertificate)
		.where(
			and(
				eq(eventCertificate.projectId, input.projectId),
				eq(eventCertificate.kind, input.kind),
				inArray(eventCertificate.scope, ["activity", "reception"]),
				isNull(eventCertificate.revokedAt),
				inArray(eventCertificate.userId, userIds),
			),
		);

	const supersededIds: string[] = [];
	for (const activityCertificate of activeActivityCertificates) {
		const supersededBy = input.eventCertificateIdByUser.get(
			activityCertificate.userId,
		);
		if (!supersededBy) continue;
		const revoked = await tx
			.update(eventCertificate)
			.set({
				revokedAt: new Date(),
				revokedReason: "substituido-pelo-certificado-geral",
				supersededByCertificateId: supersededBy,
			})
			.where(
				and(
					eq(eventCertificate.id, activityCertificate.id),
					isNull(eventCertificate.revokedAt),
				),
			)
			.returning({ id: eventCertificate.id });
		if (revoked.length > 0) supersededIds.push(activityCertificate.id);
	}
	return supersededIds;
}

export async function issueCertificates(input: IssueCertificatesInput) {
	const preview = await buildCertificateCandidates({
		eventId: input.projectId,
		kind: input.kind,
		scope: input.scope,
		activityId: input.activityId,
		userId: input.userId,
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
			supersededActivityCertificates: 0,
		};
	}

	const formFieldsByParticipant = await loadSnapshotFormFields(
		selected.map((item) => item.candidate.participantId),
	);

	const result = await db.transaction(async (tx) => {
		// Serializa emissões do mesmo evento. Sem isso, duas pessoas da
		// organização poderiam emitir escopos diferentes ao mesmo tempo e
		// furar a regra de exclusividade.
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`certificate-issue:${input.projectId}`}::text))`,
		);

		// Primeira emissão do evento: sela as regras que definem o que os
		// certificados certificam (ver `seal.ts`).
		await sealCertification(tx, input.projectId);

		// Revalida a exclusividade com a trava adquirida: outra pessoa da
		// organização pode ter emitido o certificado geral entre a prévia e
		// esta transação.
		const blockedUserIds = new Set<string>();
		if (
			input.scope !== "event" &&
			preview.settings.overlapPolicy === "block" &&
			selected.length > 0
		) {
			const activeEventCertificates = await tx
				.select({ userId: eventCertificate.userId })
				.from(eventCertificate)
				.where(
					and(
						eq(eventCertificate.projectId, input.projectId),
						eq(eventCertificate.kind, input.kind),
						eq(eventCertificate.scope, "event"),
						isNull(eventCertificate.revokedAt),
						inArray(
							eventCertificate.userId,
							selected.map((item) => item.candidate.userId),
						),
					),
				);
			for (const row of activeEventCertificates) {
				blockedUserIds.add(row.userId);
			}
		}
		const effectiveSelected = selected.filter(
			(item) => !blockedUserIds.has(item.candidate.userId),
		);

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

		let issued = 0;
		const issuedUserIds: string[] = [];
		const insertedCertificates: Array<{ id: string; userId: string }> = [];
		for (const { row, candidate } of effectiveSelected) {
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
					activityKey: activityKeyFor(candidate),
					templateId: template.id,
					templateVersion: template.version,
					snapshot,
					code: generateCertificateCode(),
					issuedByUserId: input.actorUserId,
					issuanceBatchId: batchId,
					origin: input.origin ?? "organizer",
				})
				.onConflictDoNothing()
				.returning({ id: eventCertificate.id });
			if (inserted.length > 0) {
				issued++;
				issuedUserIds.push(candidate.userId);
				insertedCertificates.push({
					id: inserted[0]!.id,
					userId: candidate.userId,
				});
			}
		}

		const supersededActivityCertificateIds =
			input.scope === "event" &&
			preview.settings.overlapPolicy === "block"
				? await supersedeActivityCertificates(tx, {
						projectId: input.projectId,
						kind: input.kind,
						userIds: insertedCertificates.map((row) => row.userId),
						eventCertificateIdByUser: new Map(
							insertedCertificates.map((row) => [
								row.userId,
								row.id,
							]),
						),
					})
				: [];
		const supersededActivityCertificates =
			supersededActivityCertificateIds.length;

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
				supersededActivityCertificateIds,
			},
		});

		return {
			batchId,
			issued,
			skipped: input.rows.length - issued,
			issuedUserIds,
			minimumNotMetUserIds,
			supersededActivityCertificates,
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
	// `activityTitle` só existe no escopo por atividade. No escopo evento o
	// snapshot guarda todas as atividades, então não há um título único a
	// sobrescrever — ignoramos o campo para não gravar um override inútil.
	const overrides =
		scope === "activity"
			? input.overrides
			: input.overrides
				? {
						holderName: input.overrides.holderName,
						workloadMinutes: input.overrides.workloadMinutes,
						roleLabel: input.overrides.roleLabel,
					}
				: undefined;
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
	if (candidate.reason === "Já possui o certificado geral do evento.") {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: candidate.reason,
		});
	}

	const batchId = randomUUID();
	const formFieldsByParticipant = await loadSnapshotFormFields([
		candidate.participantId,
	]);
	const result = await db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`certificate-issue:${input.projectId}`}::text))`,
		);
		// Reemissão também cria certificado: o selo vale aqui igual.
		await sealCertification(tx, input.projectId);
		if (scope !== "event" && preview.settings.overlapPolicy === "block") {
			const activeEventCertificate = await tx
				.select({ id: eventCertificate.id })
				.from(eventCertificate)
				.where(
					and(
						eq(eventCertificate.projectId, input.projectId),
						eq(eventCertificate.userId, candidate.userId),
						eq(eventCertificate.kind, kind),
						eq(eventCertificate.scope, "event"),
						isNull(eventCertificate.revokedAt),
					),
				)
				.limit(1);
			if (activeEventCertificate.length > 0) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "Já possui o certificado geral do evento.",
				});
			}
		}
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
				activityKey: activityKeyFor(candidate),
				templateId: template.id,
				templateVersion: template.version,
				snapshot: snapshotFor({
					candidate,
					project: preview.project,
					settings: preview.settings,
					override: {
						userId: candidate.userId,
						...overrides,
					},
					formFields:
						formFieldsByParticipant.get(candidate.participantId) ??
						old.snapshot.formFields ??
						{},
				}),
				code: generateCertificateCode(),
				issuedByUserId: input.actorUserId,
				issuanceBatchId: batchId,
				// Reemissão é sempre ato da organização, mesmo que o
				// documento original tenha sido emitido pelo titular.
				origin: "organizer",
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

		const supersededActivityCertificateIds =
			scope === "event" && preview.settings.overlapPolicy === "block"
				? await supersedeActivityCertificates(tx, {
						projectId: input.projectId,
						kind,
						userIds: [candidate.userId],
						eventCertificateIdByUser: new Map([
							[candidate.userId, created.id],
						]),
					})
				: [];
		const supersededActivityCertificates =
			supersededActivityCertificateIds.length;

		await tx.insert(eventLog).values({
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.reissued",
			metadata: {
				oldCertificateId: old.id,
				newCertificateId: created.id,
				batchId,
				overrides: overrides ?? {},
				supersededActivityCertificateIds,
			},
		});

		return {
			certificateId: created.id,
			code: created.code,
			batchId,
			supersededActivityCertificates,
		};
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
			eq(documentTemplate.scope, templateScopeForIssueScope(input.scope)),
		),
	});
}
