import { describe, expect, it } from "vitest";

import {
	attendedActivityIds,
	excludeMonitorAttendance,
	hasAttendedActivity,
} from "./attendance";

const records = [
	{ activityId: "a1" },
	{ activityId: "a1" },
	{ activityId: "a2" },
];

describe("attendance", () => {
	it("deduplica atividades com presença", () => {
		expect([...attendedActivityIds(records)]).toEqual(["a1", "a2"]);
	});

	it("reconhece presença em uma atividade", () => {
		expect(hasAttendedActivity(records, "a1")).toBe(true);
		expect(hasAttendedActivity(records, "missing")).toBe(false);
	});

	it("sem registros não há presença", () => {
		expect(hasAttendedActivity([], "a1")).toBe(false);
	});
});

const participant = "p1";
const other = "p2";
const ideathon = "a1";
const maratona = "a2";

function attendance(participantId: string, activityId: string) {
	return { participantId, activityId, sessionId: `${activityId}:s` };
}

describe("excludeMonitorAttendance", () => {
	it("descarta presença na atividade onde a pessoa é monitor", () => {
		const rows = [
			attendance(participant, ideathon),
			attendance(participant, maratona),
		];
		const kept = excludeMonitorAttendance(rows, [
			{
				participantId: participant,
				activityId: ideathon,
				role: "monitor",
			},
		]);
		expect(kept).toEqual([attendance(participant, maratona)]);
	});

	it("mantém presença de quem continua inscrito como participante", () => {
		const rows = [attendance(participant, ideathon)];
		const kept = excludeMonitorAttendance(rows, [
			{
				participantId: participant,
				activityId: ideathon,
				role: "participant",
			},
		]);
		expect(kept).toEqual(rows);
	});

	it("não confunde pessoas diferentes na mesma atividade", () => {
		const rows = [
			attendance(participant, ideathon),
			attendance(other, ideathon),
		];
		const kept = excludeMonitorAttendance(rows, [
			{ participantId: other, activityId: ideathon, role: "monitor" },
		]);
		expect(kept).toEqual([attendance(participant, ideathon)]);
	});

	it("mantém presença sem vínculo (linha legada)", () => {
		const rows = [attendance(participant, ideathon)];
		expect(excludeMonitorAttendance(rows, [])).toEqual(rows);
	});

	it("não altera o array recebido", () => {
		const rows = [attendance(participant, ideathon)];
		const kept = excludeMonitorAttendance(rows, [
			{
				participantId: participant,
				activityId: ideathon,
				role: "monitor",
			},
		]);
		expect(rows).toHaveLength(1);
		expect(kept).toHaveLength(0);
	});
});
