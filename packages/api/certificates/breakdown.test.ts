import { describe, expect, it } from "vitest";

import {
	CERTIFICATE_RECEPTION_ACTIVITY_ID,
	CERTIFICATE_RECEPTION_TITLE,
} from "@verific/drizzle/certificate-template";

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
		});

		expect(lines.map((line) => line.label)).toEqual([
			"Minicurso de Rust",
			"Mesa Redonda",
			CERTIFICATE_RECEPTION_TITLE,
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
		});

		expect(lines).toHaveLength(2);
		expect(lines[0]).toMatchObject({
			label: `${CERTIFICATE_RECEPTION_TITLE} — Manhã`,
			minutes: 60,
			meta: "2 dias",
		});
		expect(lines[1]).toMatchObject({
			label: `${CERTIFICATE_RECEPTION_TITLE} — Tarde`,
			minutes: 30,
			meta: "27/10",
		});
	});

	it("não duplica a linha da recepção quando o snapshot traz a atividade sintética", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity("a1", "Palestra", "2026-10-26T12:00:00.000Z", 60),
				{
					id: CERTIFICATE_RECEPTION_ACTIVITY_ID,
					title: CERTIFICATE_RECEPTION_TITLE,
					type: CERTIFICATE_RECEPTION_ACTIVITY_ID,
					dateStart: "2026-10-26T12:00:00.000Z",
					dateEnd: "2026-10-27T12:00:00.000Z",
					durationMinutes: 120,
				},
			],
			reception: [
				{
					day: "2026-10-26",
					minutes: 60,
					reason: "attendance",
					periodLabel: null,
				},
				{
					day: "2026-10-27",
					minutes: 60,
					reason: "attendance",
					periodLabel: null,
				},
			],
			workloadMinutes: 180,
		});

		// Uma linha de recepção (agrupada), não duas: a sintética é descartada.
		expect(lines.map((line) => line.label)).toEqual([
			"Palestra",
			CERTIFICATE_RECEPTION_TITLE,
		]);
		expect(lines.reduce((total, line) => total + line.minutes, 0)).toBe(
			180,
		);
	});

	it("ordena as atividades por data", () => {
		const lines = buildWorkloadBreakdown({
			activities: [
				activity("a2", "Depois", "2026-10-28T12:00:00.000Z", 60),
				activity("a1", "Antes", "2026-10-26T12:00:00.000Z", 60),
			],
			reception: [],
			workloadMinutes: 120,
		});

		expect(lines.map((line) => line.label)).toEqual(["Antes", "Depois"]);
	});
});
