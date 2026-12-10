import { describe, expect, it } from "vitest";

import {
	planCertificateReceptionBackfill,
	type CertificateReceptionBackfillRow,
} from "./certificate-reception-backfill";

function certificate(input: {
	id: string;
	userId?: string;
	workloadMinutes: number;
	activityMinutes: number[];
	reception?: ReadonlyArray<unknown>;
	overrides?: { workloadMinutes?: number };
}): CertificateReceptionBackfillRow {
	return {
		certificateId: input.id,
		userId: input.userId ?? "user-1",
		snapshot: {
			workloadMinutes: input.workloadMinutes,
			activities: input.activityMinutes.map((minutes, index) => ({
				durationMinutes: minutes,
				id: `a${index}`,
			})),
			reception: input.reception ?? [],
			overrides: input.overrides ?? {},
		},
	};
}

const RECEPTION = [
	{
		day: "2026-10-26",
		minutes: 60,
		reason: "attendance" as const,
		periodLabel: null,
	},
];

function candidates(receptionMinutes: number = 60) {
	return new Map([
		[
			"user-1",
			{
				userId: "user-1",
				reception: [
					{
						day: "2026-10-26",
						minutes: receptionMinutes,
						reason: "attendance" as const,
						periodLabel: null,
					},
				],
			},
		],
	]);
}

describe("planCertificateReceptionBackfill", () => {
	it("preenche a recepção quando ela explica o total emitido", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 180,
					activityMinutes: [120],
				}),
			],
			candidatesByUser: candidates(),
		});

		expect(plan.updates).toEqual([
			{
				certificateId: "cert-1",
				userId: "user-1",
				reception: RECEPTION,
			},
		]);
		expect(plan.skipped).toEqual([]);
	});

	it("não sobrescreve recepção já gravada", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 180,
					activityMinutes: [120],
					reception: RECEPTION,
				}),
			],
			candidatesByUser: candidates(),
		});

		expect(plan.updates).toEqual([]);
		expect(plan.skipped[0]?.reason).toBe("already-filled");
	});

	it("ignora certificados com total ajustado manualmente", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 180,
					activityMinutes: [120],
					overrides: { workloadMinutes: 180 },
				}),
			],
			candidatesByUser: candidates(),
		});

		expect(plan.updates).toEqual([]);
		expect(plan.skipped[0]?.reason).toBe("manual-override");
	});

	it("ignora quando a pessoa não é mais candidata", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 180,
					activityMinutes: [120],
				}),
			],
			candidatesByUser: new Map(),
		});

		expect(plan.updates).toEqual([]);
		expect(plan.skipped[0]?.reason).toBe("no-candidate");
	});

	it("ignora quando não há créditos de recepção", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 120,
					activityMinutes: [120],
				}),
			],
			candidatesByUser: new Map([
				["user-1", { userId: "user-1", reception: [] }],
			]),
		});

		expect(plan.updates).toEqual([]);
		expect(plan.skipped[0]?.reason).toBe("no-reception");
	});

	it("não inventa recepção quando os números não fecham", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "cert-1",
					workloadMinutes: 200,
					activityMinutes: [120],
				}),
			],
			candidatesByUser: candidates(),
		});

		expect(plan.updates).toEqual([]);
		expect(plan.skipped[0]).toMatchObject({
			reason: "inconsistent",
			detail: "atividades 120min + recepção 60min = 180min, total emitido 200min",
		});
	});

	it("processa vários certificados de forma independente", () => {
		const plan = planCertificateReceptionBackfill({
			certificates: [
				certificate({
					id: "ok",
					workloadMinutes: 180,
					activityMinutes: [120],
				}),
				certificate({
					id: "sem-recepcao",
					workloadMinutes: 120,
					activityMinutes: [120],
				}),
			],
			candidatesByUser: candidates(),
		});

		expect(plan.updates.map((row) => row.certificateId)).toEqual(["ok"]);
		expect(plan.skipped.map((row) => row.certificateId)).toEqual([
			"sem-recepcao",
		]);
	});
});
