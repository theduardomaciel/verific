import { describe, expect, it } from "vitest";

import {
	planReceptionBackfill,
	receptionBackfillKey,
} from "./reception-backfill";

const day1 = "2026-10-26";
const day2 = "2026-10-27";

describe("planReceptionBackfill", () => {
	it("cria um registro por participante/dia com a primeira atividade", () => {
		const rows = planReceptionBackfill({
			eventDays: [day1, day2],
			existing: new Set(),
			attendance: [
				{
					participantId: "p1",
					participantName: "Ana",
					day: day1,
					startsAt: new Date("2026-10-26T14:00:00Z"),
					activityName: "Palestra B",
				},
				{
					participantId: "p1",
					participantName: "Ana",
					day: day1,
					startsAt: new Date("2026-10-26T12:00:00Z"),
					activityName: "Palestra A",
				},
			],
		});

		expect(rows).toHaveLength(1);
		expect(rows[0]?.checkedInAt).toEqual(new Date("2026-10-26T12:00:00Z"));
		expect(rows[0]?.activities).toEqual(["Palestra A", "Palestra B"]);
	});

	it("ignora dias já existentes", () => {
		const rows = planReceptionBackfill({
			eventDays: [day1],
			existing: new Set([receptionBackfillKey("p1", day1)]),
			attendance: [
				{
					participantId: "p1",
					participantName: "Ana",
					day: day1,
					startsAt: new Date(),
					activityName: "Palestra",
				},
			],
		});

		expect(rows).toEqual([]);
	});

	it("ignora dias fora do evento", () => {
		const rows = planReceptionBackfill({
			eventDays: [day1],
			existing: new Set(),
			attendance: [
				{
					participantId: "p1",
					participantName: "Ana",
					day: "2026-10-30",
					startsAt: new Date(),
					activityName: "Palestra",
				},
			],
		});

		expect(rows).toEqual([]);
	});

	it("ordena por dia e nome", () => {
		const rows = planReceptionBackfill({
			eventDays: [day1, day2],
			existing: new Set(),
			attendance: [
				{
					participantId: "p2",
					participantName: "Zeca",
					day: day2,
					startsAt: new Date(),
					activityName: "A",
				},
				{
					participantId: "p1",
					participantName: "Ana",
					day: day1,
					startsAt: new Date(),
					activityName: "A",
				},
			],
		});

		expect(rows.map((row) => row.participantName)).toEqual(["Ana", "Zeca"]);
	});
});
