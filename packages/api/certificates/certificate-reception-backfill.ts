import type { CertificateReceptionCredit } from "@verific/drizzle/certificate-template";

/**
 * Planejamento do backfill de `snapshot.reception` em certificados já
 * emitidos antes do detalhamento da carga.
 *
 * O total e as atividades do snapshot são imutáveis. Só gravamos a
 * recepção quando os créditos atuais explicam exatamente a diferença
 * entre o total emitido e a soma das atividades. Caso contrário, o
 * certificado é apenas reportado — o fallback "Recepção e outros
 * créditos" da interface continua funcionando.
 *
 * Módulo puro: o script faz as consultas e aplica o plano.
 */

export interface CertificateReceptionBackfillSnapshot {
	workloadMinutes: number;
	activities: ReadonlyArray<{ durationMinutes: number }>;
	reception?: ReadonlyArray<unknown> | null;
	overrides?: { workloadMinutes?: number } | null;
}

export interface CertificateReceptionBackfillRow {
	certificateId: string;
	userId: string;
	snapshot: CertificateReceptionBackfillSnapshot;
}

export interface CertificateReceptionBackfillCandidate {
	userId: string;
	reception: ReadonlyArray<CertificateReceptionCredit>;
}

export type CertificateReceptionBackfillSkipReason =
	| "already-filled"
	| "manual-override"
	| "no-candidate"
	| "no-reception"
	| "inconsistent";

export interface CertificateReceptionBackfillSkip {
	certificateId: string;
	userId: string;
	reason: CertificateReceptionBackfillSkipReason;
	detail?: string;
}

export interface CertificateReceptionBackfillUpdate {
	certificateId: string;
	userId: string;
	reception: CertificateReceptionCredit[];
}

export interface CertificateReceptionBackfillPlan {
	updates: CertificateReceptionBackfillUpdate[];
	skipped: CertificateReceptionBackfillSkip[];
}

function sumMinutes(items: ReadonlyArray<{ minutes: number }>): number {
	return items.reduce((total, item) => total + item.minutes, 0);
}

export function planCertificateReceptionBackfill(input: {
	certificates: readonly CertificateReceptionBackfillRow[];
	candidatesByUser: ReadonlyMap<
		string,
		CertificateReceptionBackfillCandidate
	>;
}): CertificateReceptionBackfillPlan {
	const updates: CertificateReceptionBackfillUpdate[] = [];
	const skipped: CertificateReceptionBackfillSkip[] = [];

	for (const certificate of input.certificates) {
		const { snapshot } = certificate;
		if (snapshot.reception && snapshot.reception.length > 0) {
			skipped.push({
				certificateId: certificate.certificateId,
				userId: certificate.userId,
				reason: "already-filled",
			});
			continue;
		}
		if (snapshot.overrides?.workloadMinutes !== undefined) {
			skipped.push({
				certificateId: certificate.certificateId,
				userId: certificate.userId,
				reason: "manual-override",
			});
			continue;
		}

		const candidate = input.candidatesByUser.get(certificate.userId);
		if (!candidate) {
			skipped.push({
				certificateId: certificate.certificateId,
				userId: certificate.userId,
				reason: "no-candidate",
			});
			continue;
		}
		if (candidate.reception.length === 0) {
			skipped.push({
				certificateId: certificate.certificateId,
				userId: certificate.userId,
				reason: "no-reception",
			});
			continue;
		}

		const activitiesMinutes = snapshot.activities.reduce(
			(total, activity) => total + activity.durationMinutes,
			0,
		);
		const receptionMinutes = sumMinutes(candidate.reception);
		const expectedTotal = activitiesMinutes + receptionMinutes;
		if (expectedTotal !== snapshot.workloadMinutes) {
			skipped.push({
				certificateId: certificate.certificateId,
				userId: certificate.userId,
				reason: "inconsistent",
				detail: `atividades ${activitiesMinutes}min + recepção ${receptionMinutes}min = ${expectedTotal}min, total emitido ${snapshot.workloadMinutes}min`,
			});
			continue;
		}

		updates.push({
			certificateId: certificate.certificateId,
			userId: certificate.userId,
			reception: [...candidate.reception],
		});
	}

	return { updates, skipped };
}
