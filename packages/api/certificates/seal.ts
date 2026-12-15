import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import type { CertificateSettings } from "@verific/drizzle/certificate-settings";
import { and, count, eq, isNull } from "@verific/drizzle/orm";
import { eventCertificate, project } from "@verific/drizzle/schema";

import { recordEvent } from "../lib/event-log";

import type { Tx } from "../seats";

/**
 * Selo de certificação.
 *
 * Depois que o evento tem qualquer certificado, as regras que definem *o que*
 * um certificado certifica ficam congeladas (`projects.certification_sealed_at`).
 * O motivo é prático: mudar a carga da recepção, a carga mínima ou a política
 * de sobreposição depois da emissão permite que a mesma pessoa acumule
 * documentos que somam as mesmas horas. Quem recebe um PDF não consulta a
 * verificação pública para conferir se ele ainda é o documento vigente — então
 * o sistema não pode dar a oportunidade.
 *
 * O selo é um instante guardado, não uma derivação de `event_certificates`:
 * revogar um certificado não pode reabrir as regras. Se reabrisse, o caminho do
 * duplo certificado seria revogar o geral (que já foi baixado), emitir os por
 * atividade para a mesma pessoa e somar os dois PDFs. Só
 * `reopenCertificationSeal` volta o instante para nulo, e ela revoga os
 * certificados ativos na mesma transação.
 *
 * O que **não** é selado continua editável porque o snapshot já congela o valor
 * por certificado (`issuer`, `roleMap`) ou porque só afeta a renderização da
 * verificação pública (`publicPage`) e a operação de e-mail (`notifications`).
 */

export const SEALED_SETTING_KEYS = [
	"issuance",
	"signaturePolicy",
	"reception",
	"minimumWorkload",
	"overlapPolicy",
	"speakerMode",
	"monitorMode",
	"perActivityParticipantAll",
	"perActivityParticipantActivityIds",
] as const;

export type SealedSettingKey = (typeof SEALED_SETTING_KEYS)[number];

export const SEALED_SETTING_LABELS: Record<SealedSettingKey, string> = {
	issuance: "modo de emissão",
	signaturePolicy: "assinaturas exigidas para emitir",
	reception: "crédito de participação no evento",
	minimumWorkload: "carga mínima",
	overlapPolicy: "sobreposição de certificados",
	speakerMode: "certificados de palestrante",
	monitorMode: "certificados de monitor",
	perActivityParticipantAll:
		"quais atividades emitem certificado por atividade",
	perActivityParticipantActivityIds:
		"atividades com certificado por atividade",
};

export interface CertificateSeal {
	sealed: boolean;
	certificateCount: number;
	/** ISO do primeiro selo; `null` quando a emissão está aberta. */
	sealedAt: string | null;
}

export const OPEN_CERTIFICATE_SEAL: CertificateSeal = {
	sealed: false,
	certificateCount: 0,
	sealedAt: null,
};

/**
 * Representação estável de um valor JSON: ordem de chaves irrelevante e
 * `undefined` tratado como ausente, para comparar settings recém-parseadas com
 * as que vieram do banco sem falso positivo.
 */
function canonical(value: unknown): string {
	if (value === undefined || value === null) return "null";
	if (typeof value === "object") {
		if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, item]) => item !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`);
		return `{${entries.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}

/** Chaves seladas que mudaram entre duas versões das configurações. */
export function changedSealedSettings(
	before: CertificateSettings,
	after: CertificateSettings,
): SealedSettingKey[] {
	return SEALED_SETTING_KEYS.filter(
		(key) => canonical(before[key]) !== canonical(after[key]),
	);
}

export function assertSealedSettingsUnchanged(input: {
	before: CertificateSettings;
	after: CertificateSettings;
	seal: CertificateSeal;
}): void {
	if (!input.seal.sealed) return;
	const changed = changedSealedSettings(input.before, input.after);
	if (changed.length === 0) return;

	const labels = changed.map((key) => SEALED_SETTING_LABELS[key]).join(", ");
	throw new TRPCError({
		code: "PRECONDITION_FAILED",
		message: `Este evento já tem ${input.seal.certificateCount} certificado(s) emitido(s): ${labels} não pode(m) mudar depois da emissão. Reabra a emissão para alterar as regras — isso revoga os certificados ativos.`,
		cause: { changedKeys: changed },
	});
}

export async function getCertificateSeal(
	projectId: string,
): Promise<CertificateSeal> {
	const [row, counted] = await Promise.all([
		db.query.project.findFirst({
			where: eq(project.id, projectId),
			columns: { certificationSealedAt: true },
		}),
		db
			.select({ amount: count() })
			.from(eventCertificate)
			.where(eq(eventCertificate.projectId, projectId)),
	]);

	const sealedAt = row?.certificationSealedAt ?? null;
	return {
		sealed: sealedAt !== null,
		certificateCount: Number(counted[0]?.amount ?? 0),
		sealedAt: sealedAt ? sealedAt.toISOString() : null,
	};
}

/**
 * Sela a emissão do evento no instante da primeira emissão. Idempotente: um
 * segundo lote não move o instante do selo.
 */
export async function sealCertification(tx: Tx, projectId: string) {
	await tx
		.update(project)
		.set({ certificationSealedAt: new Date() })
		.where(
			and(
				eq(project.id, projectId),
				isNull(project.certificationSealedAt),
			),
		);
}

/**
 * Reabre as regras de emissão. Revoga todos os certificados ativos e registra
 * o motivo: os PDFs já baixados não voltam, então o único efeito possível é
 * parar de emitir sob as regras antigas e deixar a verificação pública
 * apontando o motivo da revogação.
 */
export async function reopenCertificationSeal(input: {
	projectId: string;
	actorUserId: string;
	reason: string;
}): Promise<{ revoked: number }> {
	return db.transaction(async (tx) => {
		const revoked = await tx
			.update(eventCertificate)
			.set({ revokedAt: new Date(), revokedReason: input.reason })
			.where(
				and(
					eq(eventCertificate.projectId, input.projectId),
					isNull(eventCertificate.revokedAt),
				),
			)
			.returning({ id: eventCertificate.id });

		await tx
			.update(project)
			.set({ certificationSealedAt: null })
			.where(eq(project.id, input.projectId));

		await recordEvent(tx, {
			projectId: input.projectId,
			actorUserId: input.actorUserId,
			type: "certificate.seal_reopened",
			metadata: { reason: input.reason, revoked: revoked.length },
		});

		return { revoked: revoked.length };
	});
}
