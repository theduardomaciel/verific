import type { CertificateCandidateEligibility } from "@verific/api/certificates/eligibility";

/** Uma entrada do "cardápio" de emissão: o que a pessoa pode emitir. */
export type Option = {
	kind: "participant" | "monitor" | "speaker";
	scope: "event" | "activity" | "reception";
	activityId: string | null;
	label: string;
	workloadMinutes: number;
	eligible: boolean;
	/** Estado estável de `eligible`/`reason` (vem da API; opcional nos mocks). */
	eligibility?: CertificateCandidateEligibility;
	reason: string | null;
	/** Emitir esta opção fecha as outras do mesmo tipo (total do evento). */
	closesOtherOptions: boolean;
};

/** O que identifica uma opção na lista de certificados já emitidos. */
export type CertificateOptionRef = Pick<
	Option,
	"kind" | "scope" | "activityId"
>;

/** Documentos por atividade, agrupados pelo tipo de vínculo. */
export interface ActivityGroup {
	title: string;
	options: Option[];
}

/** Título da seção que agrupa os documentos por atividade. */
const ACTIVITY_SECTION_TITLES: Record<Option["kind"], string> = {
	participant: "Por atividade",
	monitor: "Monitoria por atividade",
	speaker: "Palestra por atividade",
};

export function optionKey(option: Option) {
	return `${option.kind}:${option.scope}:${option.activityId ?? ""}`;
}

/**
 * Separa o que a pessoa pode emitir em três blocos: o documento oficial
 * (escopo do evento), as partes sem atividade (participação) e as atividades,
 * agrupadas pelo tipo de vínculo — assim o nome da atividade é o único rótulo
 * da linha.
 */
export function groupCertificateOptions(options: Option[]): {
	official: Option[];
	parts: Option[];
	activityGroups: ActivityGroup[];
} {
	const byKind = new Map<Option["kind"], Option[]>();
	for (const option of options) {
		if (option.scope !== "activity") continue;
		const list = byKind.get(option.kind) ?? [];
		list.push(option);
		byKind.set(option.kind, list);
	}
	return {
		official: options.filter((option) => option.scope === "event"),
		parts: options.filter((option) => option.scope === "reception"),
		activityGroups: [...byKind.entries()].map(([kind, list]) => ({
			title: ACTIVITY_SECTION_TITLES[kind],
			options: list,
		})),
	};
}
