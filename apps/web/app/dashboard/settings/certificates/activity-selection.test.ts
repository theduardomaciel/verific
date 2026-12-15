import { describe, expect, it } from "vitest";

import {
	toggleActivity,
	toggleListedActivities,
	visibleSelectionState,
} from "./activity-selection";

const A = "3f1c6f0e-1f4e-4c34-9d2b-1b1e0b0a9c11";
const B = "5a8f2d61-6c2b-4f7e-8a1d-2c9f4b3e7d05";
const C = "0d7b4c92-8e15-4a63-9f8d-6b2c1e5a7f38";

const ALL = [A, B, C];

/** Todas emitem: o padrão do evento. */
const everyActivity = {
	perActivityParticipantAll: true,
	perActivityParticipantActivityIds: [],
};

function explicit(ids: string[]) {
	return {
		perActivityParticipantAll: false,
		perActivityParticipantActivityIds: ids,
	};
}

describe("visibleSelectionState", () => {
	it("marca quando todas as listadas emitem", () => {
		expect(visibleSelectionState(everyActivity, ALL)).toBe(true);
	});

	it("fica indeterminada quando só algumas emitem", () => {
		expect(visibleSelectionState(explicit([A]), ALL)).toBe("indeterminate");
	});

	it("não marca quando nenhuma emite", () => {
		expect(visibleSelectionState(explicit([]), ALL)).toBe(false);
	});

	/** Lista sem atividade emissível não tem o que marcar. */
	it("não marca uma lista vazia", () => {
		expect(visibleSelectionState(everyActivity, [])).toBe(false);
	});
});

describe("toggleListedActivities", () => {
	it("desmarcar todas deixa o evento sem documento por atividade", () => {
		const selection = toggleListedActivities({
			selection: everyActivity,
			issuableIds: ALL,
			visibleIssuableIds: ALL,
			checked: false,
		});

		expect(selection.perActivityParticipantAll).toBe(false);
		expect(selection.perActivityParticipantActivityIds).toEqual([]);
	});

	it("marcar todas volta ao padrão, que inclui as atividades criadas depois", () => {
		const selection = toggleListedActivities({
			selection: explicit([]),
			issuableIds: ALL,
			visibleIssuableIds: ALL,
			checked: true,
		});

		expect(selection).toEqual({
			perActivityParticipantAll: true,
			perActivityParticipantActivityIds: [],
		});
	});

	it("com filtro, desmarcar só tira o que a lista mostra", () => {
		const selection = toggleListedActivities({
			selection: everyActivity,
			issuableIds: ALL,
			visibleIssuableIds: [A, B],
			checked: false,
		});

		expect(selection.perActivityParticipantAll).toBe(false);
		expect(selection.perActivityParticipantActivityIds).toEqual([C]);
	});

	it("com filtro, marcar só entra o que a lista mostra", () => {
		const selection = toggleListedActivities({
			selection: explicit([C]),
			issuableIds: ALL,
			visibleIssuableIds: [A, B],
			checked: true,
		});

		expect(selection.perActivityParticipantActivityIds).toEqual([C, A, B]);
	});
});

describe("toggleActivity", () => {
	it("desmarcar a primeira materializa a lista inteira menos ela", () => {
		const selection = toggleActivity({
			selection: everyActivity,
			issuableIds: ALL,
			activityId: B,
			checked: false,
		});

		expect(selection.perActivityParticipantAll).toBe(false);
		expect(selection.perActivityParticipantActivityIds).toEqual([A, C]);
	});

	it("marcar depois de desmarcar todas volta com uma só", () => {
		const selection = toggleActivity({
			selection: explicit([]),
			issuableIds: ALL,
			activityId: C,
			checked: true,
		});

		expect(selection.perActivityParticipantActivityIds).toEqual([C]);
	});
});
