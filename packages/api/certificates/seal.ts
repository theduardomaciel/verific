import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import type { CertificateSettings } from "@verific/drizzle/certificate-settings";
import { count, eq } from "@verific/drizzle/orm";
import { eventCertificate } from "@verific/drizzle/schema";

/**
 * Selo de certificação.
 *
 * Depois que o evento tem qualquer certificado, as regras que definem *o que*
 * um certificado certifica ficam congeladas. O motivo é prático: mudar a carga
 * da recepção, a carga mínima ou a política de sobreposição depois da emissão
 * permite que a mesma pessoa acumule documentos que somam as mesmas horas. Quem
 * recebe um PDF não consulta a verificação pública para conferir se ele ainda
 * é o documento vigente — então o sistema não pode dar a oportunidade.
 *
 * Conta qualquer linha de `event_certificates`, inclusive revogada e
 * substituída. Se a revogação liberasse o selo, o caminho do duplo certificado
 * seria: revogar o geral (que já foi baixado), emitir os por atividade para a
 * mesma pessoa e somar os dois PDFs.
 *
 * O que **não** é selado continua editável porque o snapshot já congela o valor
 * por certificado (`issuer`, `roleMap`) ou porque só afeta a renderização da
 * verificação pública (`publicPage`) e a operação de e-mail (`notifications`).
 */

export const SEALED_SETTING_KEYS = [
	"issuance",
	"reception",
	"minimumWorkload",
	"overlapPolicy",
	"speakerMode",
	"monitorMode",
	"perActivityParticipantActivityIds",
] as const;

export type SealedSettingKey = (typeof SEALED_SETTING_KEYS)[number];

export const SEALED_SETTING_LABELS: Record<SealedSettingKey, string> = {
	issuance: "modo de emissão",
	reception: "crédito de recepção",
	minimumWorkload: "carga mínima",
	overlapPolicy: "sobreposição de certificados",
	speakerMode: "certificados de palestrante",
	monitorMode: "certificados de monitor",
	perActivityParticipantActivityIds:
		"atividades com certificado por atividade",
};

export interface CertificateSeal {
	sealed: boolean;
	certificateCount: number;
}

export const OPEN_CERTIFICATE_SEAL: CertificateSeal = {
	sealed: false,
	certificateCount: 0,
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
	const [row] = await db
		.select({ amount: count() })
		.from(eventCertificate)
		.where(eq(eventCertificate.projectId, projectId));
	const certificateCount = Number(row?.amount ?? 0);
	return { sealed: certificateCount > 0, certificateCount };
}
