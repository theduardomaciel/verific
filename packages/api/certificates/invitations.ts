import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";

import {
	buildCertificateCandidates,
	eventDisplayName,
	loadCertificateCandidateContext,
	type CertificateCandidate,
	type CertificateCandidateContext,
} from "./candidates";
import {
	EVENT_OPTION,
	MONITOR_OPTION,
	partOptionSpecs,
	RECEPTION_OPTION,
	SPEAKER_OPTION,
	type CertificateOptionSpec,
} from "./option-space";

/**
 * Quem convidar para emitir o próprio certificado (modo `on_demand`).
 *
 * O convite é sobre o que a pessoa **pode** emitir, não sobre o que a
 * organização escolheu: entra quem tem ao menos um documento elegível — o
 * geral, a recepção, uma atividade liberada, monitoria ou palestra. Quem já
 * tem tudo emitido fica fora, e quem não tem carga elegível também (é o caso
 * de quem só passou no credenciamento, que o piso da recepção descarta).
 *
 * Custo: uma leitura do evento e uma passada em memória por escopo, igual à
 * prévia de emissão. Não há uma consulta por pessoa.
 */

export interface CertificateInvitationRecipient {
	userId: string;
	participantId: string;
	holderName: string;
	/** Quantos documentos a pessoa pode emitir agora. */
	optionCount: number;
}

export interface CertificateInvitationPlan {
	event: {
		id: string;
		name: string;
		isArchived: boolean;
		issuanceMode: "organizer" | "on_demand";
	};
	counts: {
		/** Recebem o convite. */
		eligible: number;
		/** Já têm documento emitido e nada mais a emitir. */
		alreadyIssued: number;
		/** Sem carga que gere documento (ou bloqueados pela política). */
		ineligible: number;
	};
	recipients: CertificateInvitationRecipient[];
}

export async function buildCertificateInvitationPlan(
	input: { eventId: string },
	/** Injetável para testes; sem ele, carrega o evento inteiro. */
	preloaded?: CertificateCandidateContext,
): Promise<CertificateInvitationPlan> {
	const context =
		preloaded ??
		(await loadCertificateCandidateContext({ eventId: input.eventId }));
	const settings = parseCertificateSettings(
		context.project.certificateSettings,
	);

	// Quantos documentos elegíveis cada pessoa tem. Só os elegíveis entram:
	// inelegível por já ter emitido ou por falta de carga é o mesmo zero aqui,
	// e a diferença aparece na classificação abaixo.
	const eligibleCounts = new Map<string, number>();
	const collect = async (spec: CertificateOptionSpec) => {
		const { candidates } = await buildCertificateCandidates(
			{
				eventId: input.eventId,
				kind: spec.kind,
				scope: spec.scope,
				activityId: spec.activityId,
			},
			context,
		);
		for (const candidate of candidates) {
			if (!candidate.eligible) continue;
			eligibleCounts.set(
				candidate.userId,
				(eligibleCounts.get(candidate.userId) ?? 0) + 1,
			);
		}
		return candidates;
	};

	// Só entra na conta o que o titular pode emitir: convidar para um conjunto
	// de documentos que o evento escondeu geraria convite sem saída.
	const monitorCandidates = settings.holderScopes.event
		? await collect(MONITOR_OPTION)
		: [];
	const speakerCandidates = settings.holderScopes.event
		? await collect(SPEAKER_OPTION)
		: [];
	const eventCandidates = settings.holderScopes.event
		? await collect(EVENT_OPTION)
		: [];
	if (settings.holderScopes.reception) await collect(RECEPTION_OPTION);

	// Os vínculos de monitoria/palestra moram no participante, não na
	// configuração: as atividades por documento saem dos agregados.
	const activityIdsOf = (candidates: CertificateCandidate[]) => [
		...new Set(
			candidates.flatMap((candidate) =>
				candidate.activities.map((activity) => activity.id),
			),
		),
	];
	const parts = settings.holderScopes.activity
		? partOptionSpecs(settings, {
				participantActivityIds: activityIdsOf(eventCandidates),
				monitorActivityIds: activityIdsOf(monitorCandidates),
				speakerActivityIds: activityIdsOf(speakerCandidates),
			})
		: [];
	for (const spec of parts) {
		await collect(spec);
	}

	const issuedUserIds = new Set(
		context.activeCertificates.map((row) => row.userId),
	);
	const recipients: CertificateInvitationRecipient[] = [];
	let alreadyIssued = 0;
	let ineligible = 0;
	for (const participant of context.participants) {
		const optionCount = eligibleCounts.get(participant.userId) ?? 0;
		if (optionCount > 0) {
			recipients.push({
				userId: participant.userId,
				participantId: participant.id,
				holderName: eventDisplayName(participant),
				optionCount,
			});
			continue;
		}
		if (issuedUserIds.has(participant.userId)) alreadyIssued += 1;
		else ineligible += 1;
	}

	return {
		event: {
			id: context.project.id,
			name: context.project.name,
			isArchived: Boolean(context.project.isArchived),
			issuanceMode: settings.issuance.mode,
		},
		counts: {
			eligible: recipients.length,
			alreadyIssued,
			ineligible,
		},
		recipients,
	};
}
