import { describe, expect, it } from "vitest";

import { buildWorkloadBreakdown } from "./breakdown";

function activity(
	id: string,
	title: string,
	dateStart: string,
	minutes: number,
) {
	return {
		id,
		title,
		type: "other",
		dateStart,
		dateEnd: dateStart,
		durationMinutes: minutes,
	};
}

describe("buildWorkloadBreakdown", () => {
	it("lista atividades e recepção", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity(
					"a1",
					"Minicurso de Rust",
					"2026-10-26T12:00:00.000Z",
					480,
				),
				activity("a2", "Mesa Redonda", "2026-10-28T12:00:00.000Z", 120),
			],
			reception: [
				{
					day: "2026-10-26",
					minutes: 60,
					reason: "checkin",
					periodLabel: null,
				},
				{
					day: "2026-10-27",
					minutes: 60,
					reason: "attendance",
					periodLabel: null,
				},
			],
			workloadMinutes: 720,
			overrides: {},
		});

		expect(lines.map((line) => line.label)).toEqual([
			"Minicurso de Rust",
			"Mesa Redonda",
			"Recepção",
		]);
		expect(lines[0]).toMatchObject({ minutes: 480, meta: "26/10" });
		expect(lines[2]).toMatchObject({ minutes: 120, meta: "2 dias" });
	});

	it("agrupa créditos por período", () => {
		const lines = buildWorkloadBreakdown({
			activities: [],
			reception: [
				{
					day: "2026-10-26",
					minutes: 30,
					reason: "period",
					periodLabel: "Manhã",
				},
				{
					day: "2026-10-27",
					minutes: 30,
					reason: "period",
					periodLabel: "Manhã",
				},
				{
					day: "2026-10-27",
					minutes: 30,
					reason: "period",
					periodLabel: "Tarde",
				},
			],
			workloadMinutes: 90,
			overrides: {},
		});

		expect(lines).toHaveLength(2);
		expect(lines[0]).toMatchObject({
			label: "Recepção — Manhã",
			minutes: 60,
			meta: "2 dias",
		});
		expect(lines[1]).toMatchObject({
			label: "Recepção — Tarde",
			minutes: 30,
			meta: "27/10",
		});
	});

	it("mostra outros créditos em snapshots antigos sem recepção", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity("a1", "Palestra", "2026-10-26T12:00:00.000Z", 60),
			],
			reception: [],
			workloadMinutes: 120,
			overrides: {},
		});

		expect(lines.at(-1)).toMatchObject({
			group: "other",
			label: "Recepção e outros créditos",
			minutes: 60,
		});
	});

	it("não inventa créditos quando o total foi ajustado manualmente", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity("a1", "Palestra", "2026-10-26T12:00:00.000Z", 60),
			],
			reception: [],
			workloadMinutes: 120,
			overrides: { workloadMinutes: 120 },
		});

		expect(lines).toHaveLength(1);
	});

	it("ordena as atividades por data", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity("a2", "Depois", "2026-10-28T12:00:00.000Z", 60),
				activity("a1", "Antes", "2026-10-26T12:00:00.000Z", 60),
			],
			reception: [],
			workloadMinutes: 120,
			overrides: {},
		});

		expect(lines.map((line) => line.label)).toEqual(["Antes", "Depois"]);
	});
});
