import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { CERTIFICATE_RECEPTION_TITLE } from "@verific/drizzle/certificate-template";

import {
	buildCertificateCandidates,
	loadCertificateCandidateContext,
	type CertificateCandidate,
	type CertificateCandidateContext,
	type CertificateKind,
	type CertificateScope,
} from "./candidates";

/**
 * O que um titular pode emitir em um evento.
 *
 * Monta o "cardápio" do fluxo sob demanda: uma entrada por documento possível
 * (evento, recepção, cada atividade, monitoria, palestra), com carga,
 * elegibilidade e o motivo quando não dá para emitir. A página usa isso para
 * explicar a carga e desabilitar o que já foi emitido.
 *
 * Carrega os dados do evento **uma vez** (filtrados pelo titular) e avalia os
 * escopos em memória: o custo não cresce com o tamanho do evento nem com o
 * número de escopos.
 */

const KIND_LABELS: Record<CertificateKind, string> = {
	participant: "Participação",
	monitor: "Monitoria",
	speaker: "Palestra",
};

export interface HolderCertificateOption {
	kind: CertificateKind;
	scope: CertificateScope;
	activityId: string | null;
	activityTitle: string | null;
	label: string;
	workloadMinutes: number;
	eligible: boolean;
	/** Por que não dá para emitir (já emitido, piso de recepção, mínimo...). */
	reason: string | null;
}

export interface HolderCertificateOffer {
	/** `false` quando o titular não está inscrito no evento. */
	enrolled: boolean;
	holderName: string | null;
	event: {
		id: string;
		name: string;
		isArchived: boolean;
		issuanceMode: "organizer" | "on_demand";
	};
	options: HolderCertificateOption[];
	/** Carga oficial (escopo evento), já com a recepção creditada. */
	totalMinutes: number;
	receptionMinutes: number;
	receptionNeedsActivity: boolean;
	minimumWorkload: {
		enabled: boolean;
		minutes: number;
		/** `null` quando a carga mínima está desligada ou foi atingida. */
		missingMinutes: number | null;
	};
	notCountedActivities: Array<{
		activityId: string;
		title: string;
		workloadMinutes: number;
	}>;
}

function optionLabel(candidate: CertificateCandidate): {
	label: string;
	activityTitle: string | null;
} {
	if (candidate.scope === "reception") {
		return { label: CERTIFICATE_RECEPTION_TITLE, activityTitle: null };
	}
	if (candidate.scope === "activity") {
		const title = candidate.activityTitle ?? "Atividade";
		return { label: title, activityTitle: title };
	}
	return { label: KIND_LABELS[candidate.kind], activityTitle: null };
}

function toOption(candidate: CertificateCandidate): HolderCertificateOption {
	const { label, activityTitle } = optionLabel(candidate);
	return {
		kind: candidate.kind,
		scope: candidate.scope,
		activityId: candidate.activityId,
		activityTitle,
		label,
		workloadMinutes: candidate.workloadMinutes,
		eligible: candidate.eligible,
		reason: candidate.reason,
	};
}

export async function buildHolderCertificateOffer(
	input: { projectId: string; userId: string },
	/** Injetável para testes; sem ele, carrega do banco filtrando o titular. */
	preloaded?: CertificateCandidateContext,
): Promise<HolderCertificateOffer> {
	const context =
		preloaded ??
		(await loadCertificateCandidateContext({
			eventId: input.projectId,
			userId: input.userId,
		}));
	const settings = parseCertificateSettings(
		context.project.certificateSettings,
	);
	const event = {
		id: context.project.id,
		name: context.project.name,
		isArchived: Boolean(context.project.isArchived),
		issuanceMode: settings.issuance.mode,
	};

	const participant = context.participants[0] ?? null;
	if (!participant) {
		return {
			enrolled: false,
			holderName: null,
			event,
			options: [],
			totalMinutes: 0,
			receptionMinutes: 0,
			receptionNeedsActivity: false,
			minimumWorkload: {
				enabled: settings.minimumWorkload.enabled,
				minutes: settings.minimumWorkload.minutes,
				missingMinutes: null,
			},
			notCountedActivities: [],
		};
	}

	// Sem I/O: o contexto já está carregado.
	const take = async (
		kind: CertificateKind,
		scope: CertificateScope,
		activityId: string | null = null,
	) => {
		const result = await buildCertificateCandidates(
			{
				eventId: input.projectId,
				kind,
				scope,
				activityId,
				userId: input.userId,
			},
			context,
		);
		return result.candidates[0] ?? null;
	};

	const eventCandidate = await take("participant", "event");
	const receptionCandidate = await take("participant", "reception");
	const monitorCandidate = await take("monitor", "event");
	const speakerCandidate = await take("speaker", "event");

	const options: HolderCertificateOption[] = [];
	const push = (candidate: CertificateCandidate | null) => {
		if (candidate) options.push(toOption(candidate));
	};

	push(eventCandidate);
	push(receptionCandidate);
	push(monitorCandidate);
	push(speakerCandidate);

	// Participante por atividade: só as atividades liberadas pelo evento
	// (`perActivityParticipantActivityIds`); o cálculo devolve nada quando a
	// pessoa não assistiu.
	for (const activityId of settings.perActivityParticipantActivityIds) {
		push(await take("participant", "activity", activityId));
	}

	// Monitoria/palestra por atividade: as atividades saem do agregado, que já
	// lista os vínculos da pessoa.
	if (settings.monitorMode === "per_activity" && monitorCandidate) {
		for (const activity of monitorCandidate.activities) {
			push(await take("monitor", "activity", activity.id));
		}
	}
	if (settings.speakerMode === "per_activity" && speakerCandidate) {
		for (const activity of speakerCandidate.activities) {
			push(await take("speaker", "activity", activity.id));
		}
	}

	const totalMinutes = eventCandidate?.workloadMinutes ?? 0;
	const minimum = settings.minimumWorkload;
	const missingMinutes =
		minimum.enabled && totalMinutes < minimum.minutes
			? minimum.minutes - totalMinutes
			: null;

	return {
		enrolled: true,
		holderName: eventCandidate?.holderName ?? null,
		event,
		options,
		totalMinutes,
		receptionMinutes: receptionCandidate?.workloadMinutes ?? 0,
		receptionNeedsActivity: eventCandidate?.receptionNeedsActivity ?? false,
		minimumWorkload: {
			enabled: minimum.enabled,
			minutes: minimum.minutes,
			missingMinutes,
		},
		notCountedActivities: eventCandidate?.notCountedActivities ?? [],
	};
}
