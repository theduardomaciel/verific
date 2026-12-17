/**
 * Situação de um candidato na prévia de emissão.
 *
 * A tabela mostra o motivo em texto ("Sem carga horária registrada."); a
 * organização filtra por um punhado de estados estáveis. Cada candidato
 * carrega os dois, resolvidos juntos para não discordarem.
 */
export const certificateCandidateEligibilityOptions = [
	"eligible",
	"no_workload",
	"below_minimum",
	"already_issued",
	"overlap_blocked",
] as const;

export type CertificateCandidateEligibility =
	(typeof certificateCandidateEligibilityOptions)[number];

/** Os mesmos estados, mais o recorte "sem filtro" que a prévia aceita. */
export const certificateCandidateEligibilityFilterOptions = [
	"all",
	...certificateCandidateEligibilityOptions,
] as const;

export type CertificateCandidateEligibilityFilter =
	(typeof certificateCandidateEligibilityFilterOptions)[number];

export const CERTIFICATE_ALREADY_ISSUED_REASON = "Já possui este certificado.";

/** Bloqueio por sobreposição: quem já tem as partes não emite o total. */
export const CERTIFICATE_OVERLAP_EVENT_BLOCKED_REASON =
	"Já possui outro documento deste evento.";

/** Bloqueio por sobreposição: quem já emitiu o total não emite as partes. */
export const CERTIFICATE_OVERLAP_PART_BLOCKED_REASON =
	"Já possui o total do evento.";

export const CERTIFICATE_BELOW_MINIMUM_REASON =
	"Carga horária mínima não atingida.";

export interface CertificateEligibilityState {
	eligibility: CertificateCandidateEligibility;
	eligible: boolean;
	reason: string | null;
}

/**
 * Resolve situação, elegibilidade e motivo de uma vez.
 *
 * A precedência é a que a coluna "Situação" sempre mostrou: já emitido antes
 * de tudo, depois o bloqueio por sobreposição, a falta de carga e o piso do
 * evento. Derivar `eligible` daqui é o que impede o filtro e a coluna de
 * discordarem quando alguém mexer num dos motivos.
 */
export function resolveCertificateEligibility(input: {
	alreadyIssued: boolean;
	/** Motivo do bloqueio por sobreposição; `null` quando não há. */
	blocked: string | null;
	/** Texto de "sem carga" quando o candidato não tem carga nenhuma. */
	missingWorkload?: string | null;
	belowMinimum?: boolean;
}): CertificateEligibilityState {
	if (input.alreadyIssued) {
		return {
			eligibility: "already_issued",
			eligible: false,
			reason: CERTIFICATE_ALREADY_ISSUED_REASON,
		};
	}
	if (input.blocked) {
		return {
			eligibility: "overlap_blocked",
			eligible: false,
			reason: input.blocked,
		};
	}
	if (input.missingWorkload) {
		return {
			eligibility: "no_workload",
			eligible: false,
			reason: input.missingWorkload,
		};
	}
	if (input.belowMinimum) {
		return {
			eligibility: "below_minimum",
			eligible: false,
			reason: CERTIFICATE_BELOW_MINIMUM_REASON,
		};
	}
	return { eligibility: "eligible", eligible: true, reason: null };
}
