import { allActivitiesEmit } from "@verific/drizzle/certificate-settings";
import type { CertificateSettings } from "@verific/drizzle/certificate-settings";

import type { CertificateKind, CertificateScope } from "./candidates";

/**
 * Um documento que o evento sabe emitir. Existe para que o cartão do titular e
 * o convite em lote percorram exatamente o mesmo conjunto: se um escopo novo
 * entrar aqui, os dois passam a vê-lo.
 */
export interface CertificateOptionSpec {
	kind: CertificateKind;
	scope: CertificateScope;
	activityId: string | null;
}

/** Documento oficial do evento (o total apurado). */
export const EVENT_OPTION = {
	kind: "participant",
	scope: "event",
	activityId: null,
} as const satisfies CertificateOptionSpec;

/** Só as horas de recepção, como parte do evento. */
export const RECEPTION_OPTION = {
	kind: "participant",
	scope: "reception",
	activityId: null,
} as const satisfies CertificateOptionSpec;

export const MONITOR_OPTION = {
	kind: "monitor",
	scope: "event",
	activityId: null,
} as const satisfies CertificateOptionSpec;

export const SPEAKER_OPTION = {
	kind: "speaker",
	scope: "event",
	activityId: null,
} as const satisfies CertificateOptionSpec;

/**
 * Os documentos por atividade. Quais atividades entram depende do vínculo da
 * pessoa (monitoria e palestra), por isso os ids chegam de fora — vêm dos
 * candidatos agregados, que já sabem onde cada um está inscrito.
 *
 * Na participação vale a mesma regra da emissão: quando todas as atividades
 * emitem, os ids vêm de fora também.
 */
export function partOptionSpecs(
	settings: CertificateSettings,
	activities: {
		participantActivityIds?: readonly string[];
		monitorActivityIds?: readonly string[];
		speakerActivityIds?: readonly string[];
	} = {},
): CertificateOptionSpec[] {
	const specs: CertificateOptionSpec[] = [];
	const participantIds = allActivitiesEmit(settings)
		? (activities.participantActivityIds ?? [])
		: settings.perActivityParticipantActivityIds;
	for (const activityId of participantIds) {
		specs.push({ kind: "participant", scope: "activity", activityId });
	}
	if (settings.monitorMode === "per_activity") {
		for (const activityId of activities.monitorActivityIds ?? []) {
			specs.push({ kind: "monitor", scope: "activity", activityId });
		}
	}
	if (settings.speakerMode === "per_activity") {
		for (const activityId of activities.speakerActivityIds ?? []) {
			specs.push({ kind: "speaker", scope: "activity", activityId });
		}
	}
	return specs;
}
