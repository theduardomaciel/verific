import type { DayKey } from "@verific/drizzle/time";

export interface ReceptionAttendanceDay {
	participantId: string;
	participantName: string;
	day: DayKey;
	/** Primeiro check-in em atividade naquele dia. */
	startsAt: Date;
	activityName: string;
}

export interface ReceptionBackfillRow {
	participantId: string;
	participantName: string;
	day: DayKey;
	checkedInAt: Date;
	activities: string[];
}

function key(participantId: string, day: DayKey): string {
	return `${participantId}:${day}`;
}

/**
 * Planeja os check-ins de recepção derivados de presença em atividades.
 * Puro e idempotente: dias já existentes em `existing` são ignorados.
 */
export function planReceptionBackfill(input: {
	eventDays: readonly DayKey[];
	attendance: readonly ReceptionAttendanceDay[];
	existing: ReadonlySet<string>;
}): ReceptionBackfillRow[] {
	const eventDays = new Set(input.eventDays);
	const grouped = new Map<
		string,
		{
			participantId: string;
			participantName: string;
			day: DayKey;
			checkedInAt: Date;
			activities: Set<string>;
		}
	>();

	for (const record of input.attendance) {
		if (!eventDays.has(record.day)) continue;
		const id = key(record.participantId, record.day);
		if (input.existing.has(id)) continue;

		const current = grouped.get(id);
		if (!current) {
			grouped.set(id, {
				participantId: record.participantId,
				participantName: record.participantName,
				day: record.day,
				checkedInAt: record.startsAt,
				activities: new Set([record.activityName]),
			});
			continue;
		}
		if (record.startsAt < current.checkedInAt) {
			current.checkedInAt = record.startsAt;
		}
		current.activities.add(record.activityName);
	}

	return [...grouped.values()]
		.map((row) => ({
			participantId: row.participantId,
			participantName: row.participantName,
			day: row.day,
			checkedInAt: row.checkedInAt,
			activities: [...row.activities].sort((a, b) =>
				a.localeCompare(b, "pt-BR"),
			),
		}))
		.sort(
			(a, b) =>
				a.day.localeCompare(b.day) ||
				a.participantName.localeCompare(b.participantName, "pt-BR"),
		);
}

export function receptionBackfillKey(
	participantId: string,
	day: DayKey,
): string {
	return key(participantId, day);
}
