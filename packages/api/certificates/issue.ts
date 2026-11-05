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
		formFields: {},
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

	if (selected.length === 0) {
		return { batchId, issued: 0, skipped: input.rows.length };
	}

	const result = await db.transaction(async (tx) => {
		const template = await ensureCertificateTemplate(tx, {
			projectId: input.projectId,
			kind: input.kind,
			scope: input.scope,
			settings: preview.settings,
			createdByUserId: input.actorUserId,
		});

		let issued = 0;
		for (const { row, candidate } of selected) {
			const snapshot = snapshotFor({
				candidate,
				project: preview.project,
				settings: preview.settings,
				override: row,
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

		return { batchId, issued, skipped: input.rows.length - issued };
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
