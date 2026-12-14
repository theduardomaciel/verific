import type { CertificateSnapshot } from "@verific/drizzle/certificate-template";

/**
 * Resumo da carga horária de uma pessoa em um evento, por tipo de
 * certificado (participante, monitor, palestrante).
 *
 * Regra: o certificado de escopo "evento" é o total oficial. Certificados
 * por atividade são partes desse total e nunca são somados a ele. Sem
 * certificado de evento, a soma das atividades (disjuntas) é o total.
 *
 * Módulo puro e client-safe: não importa banco.
 */

export interface CertificateSummaryRow {
	id: string;
	code: string;
	kind: string;
	scope: string;
	activityId: string | null;
	snapshot: Pick<CertificateSnapshot, "workloadMinutes" | "activities">;
}

export type CertificateRelationship =
	| "official"
	| "part"
	| "additional"
	| "standalone";

export interface CertificateWorkloadInfo {
	certificateId: string;
	relationship: CertificateRelationship;
	officialMinutes: number;
	officialCertificateId: string | null;
	officialCertificateCode: string | null;
}

export interface WorkloadSummaryGroup {
	kind: string;
	officialMinutes: number;
	eventCertificateId: string | null;
	eventCertificateCode: string | null;
	activityCertificateCount: number;
}

export interface WorkloadSummary {
	groups: WorkloadSummaryGroup[];
	byCertificateId: Record<string, CertificateWorkloadInfo>;
}

const KIND_ORDER: Record<string, number> = {
	participant: 0,
	monitor: 1,
	speaker: 2,
};

function groupByKind(rows: readonly CertificateSummaryRow[]) {
	const groups = new Map<string, CertificateSummaryRow[]>();
	for (const row of rows) {
		const list = groups.get(row.kind);
		if (list) list.push(row);
		else groups.set(row.kind, [row]);
	}
	return [...groups.entries()].sort(
		([a], [b]) => (KIND_ORDER[a] ?? 99) - (KIND_ORDER[b] ?? 99),
	);
}

export function buildWorkloadSummary(
	rows: readonly CertificateSummaryRow[],
): WorkloadSummary {
	const groups: WorkloadSummaryGroup[] = [];
	const byCertificateId: Record<string, CertificateWorkloadInfo> = {};

	for (const [kind, kindRows] of groupByKind(rows)) {
		const eventCertificate =
			kindRows.find((row) => row.scope === "event") ?? null;
		// Partes: certificados por atividade e o de recepção. Nenhum deles é
		// somado ao total oficial quando ele existe.
		const partCertificates = kindRows.filter(
			(row) => row.scope !== "event",
		);
		const activityCertificates = kindRows.filter(
			(row) => row.scope === "activity",
		);
		const eventActivityIds = new Set(
			eventCertificate?.snapshot.activities.map(
				(activity) => activity.id,
			) ?? [],
		);
		const officialMinutes = eventCertificate
			? eventCertificate.snapshot.workloadMinutes
			: partCertificates.reduce(
					(total, row) => total + row.snapshot.workloadMinutes,
					0,
				);

		groups.push({
			kind,
			officialMinutes,
			eventCertificateId: eventCertificate?.id ?? null,
			eventCertificateCode: eventCertificate?.code ?? null,
			activityCertificateCount: activityCertificates.length,
		});

		for (const row of kindRows) {
			let relationship: CertificateRelationship;
			if (row.scope === "event") {
				relationship = "official";
			} else if (!eventCertificate) {
				relationship = "standalone";
			} else if (row.scope === "reception") {
				// As horas de recepção do certificado do evento são as mesmas
				// que este documento cobre: é uma parte. O selo garante que a
				// configuração de recepção não muda depois da emissão, então o
				// snapshot do evento sempre tem o mesmo crédito.
				relationship = "part";
			} else if (row.activityId && eventActivityIds.has(row.activityId)) {
				relationship = "part";
			} else {
				// Atividade certificada fora do snapshot do certificado geral.
				// Não é somada ao total oficial; a verificação avisa.
				relationship = "additional";
			}

			byCertificateId[row.id] = {
				certificateId: row.id,
				relationship,
				officialMinutes,
				officialCertificateId: eventCertificate?.id ?? null,
				officialCertificateCode: eventCertificate?.code ?? null,
			};
		}
	}

	return { groups, byCertificateId };
}
