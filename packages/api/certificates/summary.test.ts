import { describe, expect, it } from "vitest";

import { buildWorkloadSummary, type CertificateSummaryRow } from "./summary";

function certificate(input: {
	id: string;
	code?: string;
	kind?: string;
	scope: "event" | "activity" | "reception";
	activityId?: string | null;
	workloadMinutes: number;
	activityIds?: string[];
}): CertificateSummaryRow {
	return {
		id: input.id,
		code: input.code ?? input.id.toUpperCase(),
		kind: input.kind ?? "participant",
		scope: input.scope,
		activityId: input.activityId ?? null,
		snapshot: {
			workloadMinutes: input.workloadMinutes,
			activities: (input.activityIds ?? []).map((id) => ({
				id,
				title: `Atividade ${id}`,
				type: "other",
				dateStart: "2026-10-26T12:00:00.000Z",
				dateEnd: "2026-10-26T13:00:00.000Z",
				durationMinutes: input.workloadMinutes,
			})),
		},
	};
}

describe("buildWorkloadSummary", () => {
	it("usa o total do certificado geral como carga oficial", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "event",
				scope: "event",
				workloadMinutes: 2400,
				activityIds: ["a1", "a2"],
			}),
		]);

		expect(summary.groups).toEqual([
			{
				kind: "participant",
				officialMinutes: 2400,
				eventCertificateId: "event",
				eventCertificateCode: "EVENT",
				activityCertificateCount: 0,
			},
		]);
		expect(summary.byCertificateId.event?.relationship).toBe("official");
	});

	it("marca como parte uma atividade já incluída no certificado geral", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "event",
				scope: "event",
				workloadMinutes: 2400,
				activityIds: ["a1"],
			}),
			certificate({
				id: "activity",
				code: "ACTIVITY",
				scope: "activity",
				activityId: "a1",
				workloadMinutes: 480,
				activityIds: ["a1"],
			}),
		]);

		expect(summary.groups[0]?.officialMinutes).toBe(2400);
		expect(summary.byCertificateId.activity).toMatchObject({
			relationship: "part",
			officialMinutes: 2400,
			officialCertificateCode: "EVENT",
		});
	});

	it("não soma ao total oficial uma atividade fora do snapshot geral", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "event",
				scope: "event",
				workloadMinutes: 2400,
				activityIds: ["a1"],
			}),
			certificate({
				id: "activity",
				scope: "activity",
				activityId: "a2",
				workloadMinutes: 480,
				activityIds: ["a2"],
			}),
		]);

		expect(summary.groups[0]?.officialMinutes).toBe(2400);
		expect(summary.byCertificateId.activity?.relationship).toBe(
			"additional",
		);
	});

	it("soma as atividades quando não existe certificado geral", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "a1-cert",
				scope: "activity",
				activityId: "a1",
				workloadMinutes: 480,
				activityIds: ["a1"],
			}),
			certificate({
				id: "a2-cert",
				scope: "activity",
				activityId: "a2",
				workloadMinutes: 120,
				activityIds: ["a2"],
			}),
		]);

		expect(summary.groups[0]?.officialMinutes).toBe(600);
		expect(summary.groups[0]?.eventCertificateId).toBeNull();
		expect(summary.byCertificateId["a1-cert"]?.relationship).toBe(
			"standalone",
		);
		expect(summary.byCertificateId["a2-cert"]?.relationship).toBe(
			"standalone",
		);
	});

	it("separa os totais por tipo de certificado", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "participant-event",
				kind: "participant",
				scope: "event",
				workloadMinutes: 2400,
				activityIds: ["a1"],
			}),
			certificate({
				id: "monitor-activity",
				kind: "monitor",
				scope: "activity",
				activityId: "a2",
				workloadMinutes: 120,
				activityIds: ["a2"],
			}),
		]);

		expect(summary.groups).toHaveLength(2);
		expect(
			summary.groups.find((group) => group.kind === "participant")
				?.officialMinutes,
		).toBe(2400);
		expect(
			summary.groups.find((group) => group.kind === "monitor")
				?.officialMinutes,
		).toBe(120);
	});

	it("trata o certificado de recepção como parte do total oficial", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "event",
				scope: "event",
				workloadMinutes: 2400,
				activityIds: ["a1"],
			}),
			certificate({
				id: "activity",
				scope: "activity",
				activityId: "a1",
				activityIds: ["a1"],
				workloadMinutes: 480,
			}),
			certificate({
				id: "reception",
				scope: "reception",
				workloadMinutes: 120,
			}),
		]);

		// A recepção não é somada ao total oficial, mas é uma parte dele.
		expect(summary.groups[0]?.officialMinutes).toBe(2400);
		expect(summary.byCertificateId["reception"]?.relationship).toBe("part");
		expect(summary.byCertificateId["reception"]?.officialMinutes).toBe(
			2400,
		);
		expect(summary.byCertificateId["activity"]?.relationship).toBe("part");
		expect(summary.groups[0]?.activityCertificateCount).toBe(1);
	});

	it("soma recepção e atividades quando não existe certificado do evento", () => {
		const summary = buildWorkloadSummary([
			certificate({
				id: "activity",
				scope: "activity",
				activityId: "a1",
				activityIds: ["a1"],
				workloadMinutes: 480,
			}),
			certificate({
				id: "reception",
				scope: "reception",
				workloadMinutes: 120,
			}),
		]);

		expect(summary.groups[0]?.officialMinutes).toBe(600);
		expect(summary.byCertificateId["reception"]?.relationship).toBe(
			"standalone",
		);
	});
});
