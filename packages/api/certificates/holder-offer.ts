import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { CERTIFICATE_RECEPTION_TITLE } from "@verific/drizzle/certificate-template";
import { parseEventTheme } from "@verific/drizzle/theme";

import {
	buildCertificateCandidates,
	loadCertificateCandidateContext,
	type CertificateCandidate,
	type CertificateCandidateContext,
	type CertificateKind,
	type CertificateScope,
} from "./candidates";
import {
	EVENT_OPTION,
	MONITOR_OPTION,
	partOptionSpecs,
	RECEPTION_OPTION,
	SPEAKER_OPTION,
} from "./option-space";

import type { CertificateCandidateEligibility } from "./eligibility";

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
	participant: "Total do evento",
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
	/** Estado estável de `eligible`/`reason`: permite filtrar sem casar texto. */
	eligibility: CertificateCandidateEligibility;
	/** Por que não dá para emitir (já emitido, piso de participação, mínimo...). */
	reason: string | null;
	/**
	 * `true` quando emitir esta opção fecha as outras do mesmo tipo (o total do
	 * evento, com a sobreposição restrita): depois dele, os certificados por
	 * atividade e o de participação no evento não podem mais ser emitidos.
	 */
	closesOtherOptions: boolean;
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
		/**
		 * Marca para a prévia do documento: o logo que vale num fundo claro e
		 * o par de cores já resolvido do evento.
		 */
		branding: {
			logoUrl: string | null;
			primaryColor: string;
			secondaryColor: string;
		};
	};
	options: HolderCertificateOption[];
	/**
	 * Política de sobreposição do evento. Com `block`, emitir o total fecha as
	 * partes do mesmo tipo — a página avisa antes.
	 */
	overlapPolicy: "allow" | "block";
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
		eligibility: candidate.eligibility,
		reason: candidate.reason,
		// Preenchido depois de montar a lista: depende das outras opções.
		closesOtherOptions: false,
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
	// Cores já resolvidas (tema + colunas legadas): a prévia do documento usa
	// exatamente o par que o cabeçalho do evento usa, sem reimplementar a
	// mesclagem no cliente.
	const theme = parseEventTheme({
		theme: context.project.theme,
		primaryColor: context.project.primaryColor,
		secondaryColor: context.project.secondaryColor,
	});
	const event = {
		id: context.project.id,
		name: context.project.name,
		isArchived: Boolean(context.project.isArchived),
		issuanceMode: settings.issuance.mode,
		branding: {
			// O documento é branco nos dois modos de cor, então vale o logo de
			// fundo claro — a mesma escolha do cabeçalho do evento.
			logoUrl:
				context.project.largeLogoUrl || context.project.logoUrl || null,
			primaryColor: theme.primary,
			secondaryColor: theme.secondary,
		},
	};

	const participant = context.participants[0] ?? null;
	if (!participant) {
		return {
			enrolled: false,
			holderName: null,
			event,
			options: [],
			overlapPolicy: settings.overlapPolicy,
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

	const options: HolderCertificateOption[] = [];
	const push = (candidate: CertificateCandidate | null) => {
		if (candidate) options.push(toOption(candidate));
	};

	// Os agregados vêm primeiro porque é deles que saem as atividades de
	// monitoria/palestra em que a pessoa tem vínculo.
	const eventCandidate = await take(
		EVENT_OPTION.kind,
		EVENT_OPTION.scope,
		EVENT_OPTION.activityId,
	);
	const receptionCandidate = await take(
		RECEPTION_OPTION.kind,
		RECEPTION_OPTION.scope,
		RECEPTION_OPTION.activityId,
	);
	const monitorCandidate = await take(
		MONITOR_OPTION.kind,
		MONITOR_OPTION.scope,
		MONITOR_OPTION.activityId,
	);
	const speakerCandidate = await take(
		SPEAKER_OPTION.kind,
		SPEAKER_OPTION.scope,
		SPEAKER_OPTION.activityId,
	);

	push(eventCandidate);
	push(receptionCandidate);
	push(monitorCandidate);
	push(speakerCandidate);

	// As partes por atividade: participação só nas atividades liberadas pelo
	// evento, monitoria/palestra nas que a pessoa tem vínculo.
	for (const spec of partOptionSpecs(settings, {
		participantActivityIds: eventCandidate?.activities.map(
			(activity) => activity.id,
		),
		monitorActivityIds: monitorCandidate?.activities.map(
			(activity) => activity.id,
		),
		speakerActivityIds: speakerCandidate?.activities.map(
			(activity) => activity.id,
		),
	})) {
		push(await take(spec.kind, spec.scope, spec.activityId));
	}

	// O evento decide o que o titular enxerga aqui: esconder um escopo não
	// muda o que já foi emitido, só o que ainda pode sair por esta página.
	const visible = options.filter(
		(option) => settings.holderScopes[option.scope],
	);

	// Com a sobreposição restrita, emitir o total fecha as partes do mesmo
	// tipo: a pessoa deixa de poder emitir o por atividade e o de participação.
	// A conta usa só o que está visível — fechar um documento que a pessoa não
	// vê não é uma consequência que ela precise confirmar.
	if (settings.overlapPolicy === "block") {
		for (const option of visible) {
			if (option.scope !== "event") continue;
			option.closesOtherOptions = visible.some(
				(other) =>
					other.kind === option.kind && other.scope !== "event",
			);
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
		options: visible,
		overlapPolicy: settings.overlapPolicy,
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
