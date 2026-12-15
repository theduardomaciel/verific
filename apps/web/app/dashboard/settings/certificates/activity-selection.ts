/**
 * Quais atividades emitem o documento por atividade do participante.
 *
 * A seleção é `perActivityParticipantAll` + a lista explícita: com a marca
 * ligada, todas emitem (inclusive as criadas depois) e a lista fica vazia;
 * desligada, a lista decide — e vazia significa nenhuma.
 */
import {
	allActivitiesEmit,
	allowsPerActivityParticipant,
	type PerActivityParticipantSelection,
} from "@verific/drizzle/certificate-settings";

/** As emissíveis marcadas hoje, com "todas" materializado na lista. */
function selectedIds(
	selection: PerActivityParticipantSelection,
	issuableIds: readonly string[],
): string[] {
	return allActivitiesEmit(selection)
		? [...issuableIds]
		: [...selection.perActivityParticipantActivityIds];
}

/**
 * Estado da caixa do cabeçalho da lista: todas as listadas, algumas ou
 * nenhuma. Lista sem nenhuma atividade emissível não marca nada.
 */
export function visibleSelectionState(
	selection: PerActivityParticipantSelection,
	visibleIssuableIds: readonly string[],
): boolean | "indeterminate" {
	const selected = visibleIssuableIds.filter((activityId) =>
		allowsPerActivityParticipant(selection, activityId),
	);
	if (selected.length === 0) return false;
	return selected.length === visibleIssuableIds.length
		? true
		: "indeterminate";
}

/**
 * Marca ou desmarca todas as atividades que a lista mostra — ou seja, as que
 * passaram pelo filtro. As demais continuam como estavam.
 */
export function toggleListedActivities(input: {
	selection: PerActivityParticipantSelection;
	/** Todas as atividades emissíveis do evento. */
	issuableIds: readonly string[];
	/** As emissíveis que a lista está mostrando. */
	visibleIssuableIds: readonly string[];
	checked: boolean;
}): PerActivityParticipantSelection {
	const visible = new Set(input.visibleIssuableIds);
	const current = selectedIds(input.selection, input.issuableIds);
	const untouched = current.filter((activityId) => !visible.has(activityId));

	// Marcar o evento inteiro volta ao padrão "todas", que inclui as atividades
	// criadas depois. Com filtro a lista fica explícita, mesmo que cubra tudo.
	if (
		input.checked &&
		untouched.length === 0 &&
		visible.size === input.issuableIds.length
	) {
		return {
			perActivityParticipantAll: true,
			perActivityParticipantActivityIds: [],
		};
	}

	return {
		perActivityParticipantAll: false,
		perActivityParticipantActivityIds: input.checked
			? [...new Set([...current, ...input.visibleIssuableIds])]
			: untouched,
	};
}

/**
 * Marca ou desmarca uma atividade. Desmarcar a primeira materializa a lista
 * inteira: a partir daí o evento tem uma seleção explícita e atividades
 * criadas depois não entram sozinhas.
 */
export function toggleActivity(input: {
	selection: PerActivityParticipantSelection;
	issuableIds: readonly string[];
	activityId: string;
	checked: boolean;
}): PerActivityParticipantSelection {
	const current = selectedIds(input.selection, input.issuableIds);
	return {
		perActivityParticipantAll: false,
		perActivityParticipantActivityIds: input.checked
			? [...new Set([...current, input.activityId])]
			: current.filter((activityId) => activityId !== input.activityId),
	};
}
