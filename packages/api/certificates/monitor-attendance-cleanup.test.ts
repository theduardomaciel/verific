import { describe, expect, it } from "vitest";

import { planMonitorAttendanceCleanup } from "./monitor-attendance-cleanup";

const event = { eventId: "e1", eventName: "SECOMP" };
const ideathon = {
	activityId: "a1",
	activityName: "Ideathon",
	...event,
};
const maratona = {
	activityId: "a2",
	activityName: "Maratona",
	...event,
};

const issuedAt = new Date("2026-10-28T14:22:48.953Z");

function row(participantId: string, activity: typeof ideathon) {
	return {
		participantId,
		participantName: `nome-${participantId}`,
		...activity,
	};
}

const activityNames = new Map([
	[ideathon.activityId, "Ideathon"],
	[maratona.activityId, "Maratona"],
]);

describe("planMonitorAttendanceCleanup", () => {
	it("agrupa as presenças por pessoa e atividade", () => {
		const plan = planMonitorAttendanceCleanup({
			rows: [
				row("p1", ideathon),
				row("p1", ideathon),
				row("p2", ideathon),
				row("p1", maratona),
			],
			monitorLinks: [],
			activityNames,
			certificates: [],
		});

		expect(plan.attendanceRows).toBe(4);
		expect(plan.people).toBe(2);
		expect(plan.pairs).toHaveLength(3);
		expect(plan.pairs.map((pair) => pair.participantId)).toEqual([
			"p1",
			"p2",
			"p1",
		]);
	});

	it("resume por atividade, da maior para a menor", () => {
		const plan = planMonitorAttendanceCleanup({
			rows: [
				row("p1", ideathon),
				row("p2", ideathon),
				row("p1", maratona),
			],
			monitorLinks: [],
			activityNames,
			certificates: [],
		});
		expect(plan.activities).toEqual([
			{
				eventName: "SECOMP",
				activityName: "Ideathon",
				people: 2,
				attendanceRows: 2,
			},
			{
				eventName: "SECOMP",
				activityName: "Maratona",
				people: 1,
				attendanceRows: 1,
			},
		]);
	});

	it("aponta certificados que congelaram horas de monitoria", () => {
		const plan = planMonitorAttendanceCleanup({
			rows: [row("p1", ideathon)],
			monitorLinks: [{ participantId: "p1", activityId: "a1" }],
			activityNames,
			certificates: [
				{
					id: "cert-1",
					participantId: "p1",
					holderName: "Erasmo",
					eventName: "SECOMP",
					issuedAt,
					workloadMinutes: 1290,
					activityIds: ["a1", "a2"],
				},
			],
		});
		expect(plan.affectedCertificates).toHaveLength(1);
		expect(plan.affectedCertificates[0]).toMatchObject({
			id: "cert-1",
			workloadMinutes: 1290,
			monitorActivityTitles: ["Ideathon"],
		});
	});

	it("ignora certificados sem atividade em monitoria", () => {
		const plan = planMonitorAttendanceCleanup({
			rows: [row("p1", ideathon)],
			monitorLinks: [
				{ participantId: "p1", activityId: "a1" },
				{ participantId: "p2", activityId: "a2" },
			],
			activityNames,
			certificates: [
				{
					id: "cert-2",
					participantId: "p2",
					holderName: "Outra pessoa",
					eventName: "SECOMP",
					issuedAt,
					workloadMinutes: 300,
					activityIds: ["a1"],
				},
			],
		});
		expect(plan.affectedCertificates).toEqual([]);
	});

	it("sem presenças sobrando não há plano", () => {
		const plan = planMonitorAttendanceCleanup({
			rows: [],
			monitorLinks: [],
			activityNames,
			certificates: [],
		});
		expect(plan.pairs).toEqual([]);
		expect(plan.attendanceRows).toBe(0);
		expect(plan.people).toBe(0);
	});
});
