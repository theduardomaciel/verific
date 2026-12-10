import { describe, expect, it } from "vitest";

import { zonedInstant, type DayKey } from "@verific/drizzle/time";

import {
	computeWorkloadFromRecords,
	type AttendanceSessionRecord,
	type CheckinRecord,
	type ReceptionConfig,
} from "./workload";

const TZ = "America/Sao_Paulo";
const EVENT = {
	startDate: zonedInstant("2026-10-26", "00:00", TZ),
	endDate: zonedInstant("2026-10-28", "23:59", TZ),
	timeZone: TZ,
};

function session(
	day: DayKey,
	activityId: string,
	start: string,
	end: string,
	declaredWorkloadHours: number | null = 1,
): AttendanceSessionRecord {
	return {
		activityId,
		activityName: `Atividade ${activityId}`,
		category: "lecture",
		declaredWorkloadHours,
		sessionId: `${activityId}-${day}-${start}`,
		startsAt: zonedInstant(day, start, TZ),
		endsAt: zonedInstant(day, end, TZ),
	};
}

function checkin(day: DayKey, time: string): CheckinRecord {
	return {
		day,
		checkedInAt: zonedInstant(day, time, TZ),
	};
}

function run(input: {
	attendance?: AttendanceSessionRecord[];
	checkins?: CheckinRecord[];
	reception: ReceptionConfig;
	receptionRequiresActivity?: boolean;
}) {
	return computeWorkloadFromRecords({
		event: EVENT,
		attendance: input.attendance ?? [],
		sessionsByActivity: new Map(),
		checkins: input.checkins ?? [],
		reception: input.reception,
		receptionRequiresActivity: input.receptionRequiresActivity,
	});
}

describe("computeWorkloadFromRecords", () => {
	it("credita o dia quando a pessoa assistiu atividade sem check-in na recepção", () => {
		const result = run({
			attendance: [session("2026-10-26", "a1", "10:00", "11:00")],
			reception: { mode: "fixed", fixedMinutesPerDay: 30 },
		});

		expect(result.activities).toHaveLength(1);
		expect(result.activities[0]?.minutes).toBe(60);
		expect(result.reception).toEqual([
			{ day: "2026-10-26", minutes: 30, reason: "attendance" },
		]);
		expect(result.totalMinutes).toBe(90);
	});

	it("credita o dia com check-in quando o piso de recepção está desligado", () => {
		const result = run({
			checkins: [checkin("2026-10-26", "09:00")],
			reception: { mode: "fixed", fixedMinutesPerDay: 30 },
			receptionRequiresActivity: false,
		});

		expect(result.reception).toEqual([
			{ day: "2026-10-26", minutes: 30, reason: "checkin" },
		]);
		expect(result.totalMinutes).toBe(30);
		expect(result.receptionNeedsActivity).toBe(false);
	});

	it("descarta a recepção sem atividade quando o piso está ligado (padrão)", () => {
		const result = run({
			checkins: [checkin("2026-10-26", "09:00")],
			reception: { mode: "fixed", fixedMinutesPerDay: 30 },
		});

		expect(result.activities).toEqual([]);
		expect(result.reception).toEqual([]);
		expect(result.totalMinutes).toBe(0);
		// A prévia usa isto para explicar o descarte em vez de mostrar zero.
		expect(result.receptionNeedsActivity).toBe(true);
	});

	it("mantém a recepção dos dias com check-in quando há alguma atividade no evento", () => {
		const result = run({
			attendance: [session("2026-10-26", "a1", "10:00", "11:00")],
			checkins: [checkin("2026-10-27", "09:00")],
			reception: { mode: "fixed", fixedMinutesPerDay: 30 },
		});

		// O piso é por pessoa, não por dia: quem assistiu algo no evento
		// mantém o crédito dos outros dias.
		expect(result.reception.map((item) => item.day)).toEqual([
			"2026-10-26",
			"2026-10-27",
		]);
		expect(result.receptionNeedsActivity).toBe(false);
		expect(result.totalMinutes).toBe(120);
	});

	it("não credita dia sem presença nem check-in", () => {
		const result = run({
			reception: { mode: "fixed", fixedMinutesPerDay: 30 },
		});

		expect(result.reception).toEqual([]);
		expect(result.totalMinutes).toBe(0);
	});

	it("credita cada dia do evento separadamente", () => {
		const result = run({
			attendance: [
				session("2026-10-26", "a1", "10:00", "11:00"),
				session("2026-10-28", "a2", "14:00", "15:00"),
			],
			checkins: [checkin("2026-10-27", "09:00")],
			reception: { mode: "fixed", fixedMinutesPerDay: 20 },
		});

		expect(result.reception.map((item) => item.day)).toEqual([
			"2026-10-26",
			"2026-10-27",
			"2026-10-28",
		]);
		expect(result.totalMinutes).toBe(120 + 60);
	});

	it("faz fallback para a duração das sessões quando a carga é nula", () => {
		const result = run({
			attendance: [session("2026-10-26", "a1", "10:00", "11:30", null)],
			reception: { mode: "fixed", fixedMinutesPerDay: 0 },
		});

		expect(result.activities[0]?.minutes).toBe(90);
	});

	it("conta a atividade uma vez mesmo com várias sessões", () => {
		const result = run({
			attendance: [
				session("2026-10-26", "a1", "10:00", "11:00"),
				session("2026-10-27", "a1", "10:00", "11:00"),
			],
			reception: { mode: "fixed", fixedMinutesPerDay: 0 },
		});

		expect(result.activities).toHaveLength(1);
		expect(result.activities[0]?.minutes).toBe(60);
	});

	it("soma períodos por check-in ou atividade", () => {
		const reception: ReceptionConfig = {
			mode: "periods",
			periods: [
				{
					id: "morning",
					label: "Manhã",
					start: "08:00",
					end: "12:00",
					minutes: 30,
				},
				{
					id: "afternoon",
					label: "Tarde",
					start: "14:00",
					end: "18:00",
					minutes: 30,
				},
				{
					id: "night",
					label: "Noite",
					start: "19:00",
					end: "22:00",
					minutes: 30,
				},
			],
		};
		const result = run({
			attendance: [session("2026-10-26", "a1", "09:00", "10:00")],
			checkins: [checkin("2026-10-26", "15:00")],
			reception,
		});

		expect(result.reception).toEqual([
			{
				day: "2026-10-26",
				minutes: 30,
				reason: "period",
				periodId: "morning",
			},
			{
				day: "2026-10-26",
				minutes: 30,
				reason: "period",
				periodId: "afternoon",
			},
		]);
		expect(result.totalMinutes).toBe(120);
	});

	it("não credita período sem sobreposição", () => {
		const result = run({
			attendance: [session("2026-10-26", "a1", "12:30", "13:30")],
			reception: {
				mode: "periods",
				periods: [
					{
						id: "morning",
						label: "Manhã",
						start: "08:00",
						end: "12:00",
						minutes: 30,
					},
					{
						id: "afternoon",
						label: "Tarde",
						start: "14:00",
						end: "18:00",
						minutes: 30,
					},
				],
			},
		});

		expect(result.reception).toEqual([]);
	});
});
