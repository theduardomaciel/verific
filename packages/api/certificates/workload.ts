import { db } from "@verific/drizzle";
import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { and, eq, inArray } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	participant,
	participantCheckin,
	participantOnActivity,
	project,
	sessionAttendance,
} from "@verific/drizzle/schema";
import {
	dayKey,
	eventDays,
	eventTimeZone,
	zonedInstant,
	type DayKey,
} from "@verific/drizzle/time";

/**
 * Carga horária de uma pessoa em um evento. É a única fonte de verdade para
 * a prévia de emissão e para o snapshot do certificado.
 *
 * Unidades: `activities.workload` está em horas; todo o retorno é em minutos.
 * A recepção é creditada por dia (modo fixo) ou por período (modo períodos),
 * sempre somada às atividades efetivamente assistidas.
 */

export interface ReceptionPeriod {
	id: string;
	label: string;
	/** "HH:mm" no fuso do evento. */
	start: string;
	/** "HH:mm" no fuso do evento. */
	end: string;
	minutes: number;
}

export type ReceptionConfig =
	| { mode: "fixed"; fixedMinutesPerDay: number }
	| { mode: "periods"; periods: readonly ReceptionPeriod[] };

export const DEFAULT_RECEPTION_CONFIG: ReceptionConfig = {
	mode: "fixed",
	fixedMinutesPerDay: 0,
};

export interface AttendanceSessionRecord {
	activityId: string;
	activityName: string;
	category: string;
	/** Carga horária declarada da atividade, em horas. */
	declaredWorkloadHours: number | null;
	sessionId: string;
	startsAt: Date;
	endsAt: Date;
}

export interface ActivitySessionRecord {
	activityId: string;
	startsAt: Date;
	endsAt: Date;
}

export interface CheckinRecord {
	day: DayKey;
	checkedInAt: Date;
}

export interface WorkloadActivity {
	activityId: string;
	name: string;
	category: string;
	minutes: number;
	source: "attended";
	sessions: Array<{ id: string; startsAt: Date; endsAt: Date }>;
}

export interface WorkloadReceptionCredit {
	day: DayKey;
	minutes: number;
	reason: "checkin" | "attendance" | "period";
	periodId?: string;
}

export interface ParticipantWorkload {
	activities: WorkloadActivity[];
	reception: WorkloadReceptionCredit[];
	totalMinutes: number;
	/**
	 * `true` quando havia crédito de recepção que a regra do evento descartou
	 * por falta de participação em atividade. Serve para a prévia explicar a
	 * pessoa por que as horas de recepção não entraram, em vez de mostrar zero.
	 */
	receptionNeedsActivity: boolean;
}

export interface WorkloadRecordsInput {
	event: {
		startDate: Date;
		endDate: Date;
		timeZone: string;
	};
	attendance: readonly AttendanceSessionRecord[];
	/** Todas as sessões das atividades com presença (fallback de carga). */
	sessionsByActivity: ReadonlyMap<string, readonly ActivitySessionRecord[]>;
	checkins: readonly CheckinRecord[];
	reception: ReceptionConfig;
	/**
	 * Piso da recepção: sem participação em ao menos uma atividade, o crédito
	 * de recepção não entra. Padrão `true` (`reception.requiresActivity`).
	 */
	receptionRequiresActivity?: boolean;
	minimumWorkload?: {
		enabled: boolean;
		minutes: number;
	};
}

function sessionMinutes(startsAt: Date, endsAt: Date): number {
	const ms = endsAt.getTime() - startsAt.getTime();
	return ms > 0 ? Math.round(ms / 60_000) : 0;
}

function activityMinutes(
	records: readonly AttendanceSessionRecord[],
	allSessions: readonly ActivitySessionRecord[] | undefined,
): number {
	const declared = records[0]?.declaredWorkloadHours;
	if (declared !== null && declared !== undefined && declared > 0) {
		return Math.round(declared * 60);
	}
	const sessions =
		allSessions && allSessions.length > 0
			? allSessions
			: records.map((record) => ({
					activityId: record.activityId,
					startsAt: record.startsAt,
					endsAt: record.endsAt,
				}));
	return sessions.reduce(
		(total, session) =>
			total + sessionMinutes(session.startsAt, session.endsAt),
		0,
	);
}

function buildActivityBreakdown(
	attendance: readonly AttendanceSessionRecord[],
	sessionsByActivity: ReadonlyMap<string, readonly ActivitySessionRecord[]>,
): WorkloadActivity[] {
	const grouped = new Map<string, AttendanceSessionRecord[]>();
	for (const record of attendance) {
		const list = grouped.get(record.activityId);
		if (list) list.push(record);
		else grouped.set(record.activityId, [record]);
	}

	return [...grouped.entries()].map(([activityId, records]) => {
		const first = records[0]!;
		return {
			activityId,
			name: first.activityName,
			category: first.category,
			minutes: activityMinutes(
				records,
				sessionsByActivity.get(activityId),
			),
			source: "attended" as const,
			sessions: records.map((record) => ({
				id: record.sessionId,
				startsAt: record.startsAt,
				endsAt: record.endsAt,
			})),
		};
	});
}

function periodCredits(input: {
	days: readonly DayKey[];
	periods: readonly ReceptionPeriod[];
	attendance: readonly AttendanceSessionRecord[];
	checkins: readonly CheckinRecord[];
	timeZone: string;
}): WorkloadReceptionCredit[] {
	const credits: WorkloadReceptionCredit[] = [];

	for (const day of input.days) {
		for (const period of input.periods) {
			const start = zonedInstant(day, period.start, input.timeZone);
			const end = zonedInstant(day, period.end, input.timeZone);
			if (end <= start) continue;

			const checkedIn = input.checkins.some(
				(checkin) =>
					checkin.day === day &&
					checkin.checkedInAt >= start &&
					checkin.checkedInAt < end,
			);
			const attended = input.attendance.some(
				(record) => record.startsAt < end && record.endsAt > start,
			);
			if (!checkedIn && !attended) continue;

			const minutes = Math.max(0, Math.round(period.minutes));
			if (minutes === 0) continue;
			credits.push({
				day,
				minutes,
				reason: "period",
				periodId: period.id,
			});
		}
	}

	return credits;
}

function fixedCredits(input: {
	days: readonly DayKey[];
	minutesPerDay: number;
	attendance: readonly AttendanceSessionRecord[];
	checkins: readonly CheckinRecord[];
	timeZone: string;
}): WorkloadReceptionCredit[] {
	const attendedDays = new Set(
		input.attendance
			.map((record) => dayKey(record.startsAt, input.timeZone))
			.filter(Boolean),
	);
	const checkinDays = new Set(input.checkins.map((checkin) => checkin.day));
	const minutes = Math.max(0, Math.round(input.minutesPerDay));
	if (minutes === 0) return [];

	const credits: WorkloadReceptionCredit[] = [];
	for (const day of input.days) {
		const hasCheckin = checkinDays.has(day);
		const hasAttendance = attendedDays.has(day);
		if (!hasCheckin && !hasAttendance) continue;
		credits.push({
			day,
			minutes,
			reason: hasCheckin ? "checkin" : "attendance",
		});
	}
	return credits;
}

/** Núcleo puro: recebe registros já carregados e devolve o breakdown. */
export function computeWorkloadFromRecords(
	input: WorkloadRecordsInput,
): ParticipantWorkload {
	const activities = buildActivityBreakdown(
		input.attendance,
		input.sessionsByActivity,
	);
	const days = eventDays(input.event);
	const credits =
		input.reception.mode === "fixed"
			? fixedCredits({
					days,
					minutesPerDay: input.reception.fixedMinutesPerDay,
					attendance: input.attendance,
					checkins: input.checkins,
					timeZone: input.event.timeZone,
				})
			: periodCredits({
					days,
					periods: input.reception.periods,
					attendance: input.attendance,
					checkins: input.checkins,
					timeZone: input.event.timeZone,
				});

	// Piso da recepção: presença na recepção sem nenhuma atividade assistida
	// não vira carga. Calculamos os créditos de qualquer forma para poder
	// explicar o descarte na prévia.
	const receptionRequiresActivity = input.receptionRequiresActivity ?? true;
	const receptionNeedsActivity =
		receptionRequiresActivity &&
		activities.length === 0 &&
		credits.length > 0;
	const reception = receptionNeedsActivity ? [] : credits;

	const totalMinutes =
		activities.reduce((total, item) => total + item.minutes, 0) +
		reception.reduce((total, item) => total + item.minutes, 0);

	return { activities, reception, totalMinutes, receptionNeedsActivity };
}

export interface ComputeParticipantWorkloadOptions {
	/** Configuração efetiva do evento; o chamador resolve os defaults. */
	reception?: ReceptionConfig;
	minimumWorkload?: {
		enabled: boolean;
		minutes: number;
	};
}

/**
 * Carrega os registros do participante e aplica `computeWorkloadFromRecords`.
 * Sem participante no evento, devolve zero (não é erro: o certificado não
 * deve ser emitido para quem não se inscreveu).
 */
export async function computeParticipantWorkload(
	eventId: string,
	userId: string,
	options: ComputeParticipantWorkloadOptions = {},
): Promise<ParticipantWorkload> {
	const projectRow = await db.query.project.findFirst({
		where: eq(project.id, eventId),
		columns: {
			id: true,
			startDate: true,
			endDate: true,
			certificateSettings: true,
		},
	});
	if (!projectRow) throw new Error("Evento não encontrado.");
	const settings = parseCertificateSettings(projectRow.certificateSettings);

	const participantRow = await db.query.participant.findFirst({
		where: and(
			eq(participant.projectId, eventId),
			eq(participant.userId, userId),
		),
		columns: { id: true },
	});
	if (!participantRow) {
		return {
			activities: [],
			reception: [],
			totalMinutes: 0,
			receptionNeedsActivity: false,
		};
	}

	const [attendanceRows, checkinRows] = await Promise.all([
		db
			.select({
				activityId: activity.id,
				activityName: activity.name,
				category: activity.category,
				declaredWorkloadHours: activity.workload,
				sessionId: activitySession.id,
				startsAt: activitySession.startsAt,
				endsAt: activitySession.endsAt,
				enrollmentRole: participantOnActivity.role,
			})
			.from(sessionAttendance)
			.innerJoin(
				activitySession,
				eq(sessionAttendance.sessionId, activitySession.id),
			)
			.innerJoin(activity, eq(activitySession.activityId, activity.id))
			.leftJoin(
				participantOnActivity,
				and(
					eq(
						participantOnActivity.participantId,
						sessionAttendance.participantId,
					),
					eq(participantOnActivity.activityId, activity.id),
				),
			)
			.where(
				and(
					eq(sessionAttendance.participantId, participantRow.id),
					eq(activity.projectId, eventId),
				),
			),
		db
			.select({
				day: participantCheckin.day,
				checkedInAt: participantCheckin.checkedInAt,
			})
			.from(participantCheckin)
			.where(
				and(
					eq(participantCheckin.projectId, eventId),
					eq(participantCheckin.participantId, participantRow.id),
				),
			),
	]);

	// Monitorar não é participar: presenças de um vínculo convertido ficam de
	// fora da carga, como no restante do cálculo do certificado.
	const attendance = attendanceRows.filter(
		(row) => row.enrollmentRole !== "monitor",
	);

	const activityIds = [...new Set(attendance.map((row) => row.activityId))];
	const allSessions =
		activityIds.length > 0
			? await db
					.select({
						activityId: activitySession.activityId,
						startsAt: activitySession.startsAt,
						endsAt: activitySession.endsAt,
					})
					.from(activitySession)
					.where(inArray(activitySession.activityId, activityIds))
			: [];

	const sessionsByActivity = new Map<string, ActivitySessionRecord[]>();
	for (const session of allSessions) {
		const list = sessionsByActivity.get(session.activityId);
		if (list) list.push(session);
		else sessionsByActivity.set(session.activityId, [session]);
	}

	const reception: ReceptionConfig =
		options.reception ??
		(settings.reception.mode === "periods"
			? {
					mode: "periods",
					periods: settings.reception.periods,
				}
			: {
					mode: "fixed",
					fixedMinutesPerDay: settings.reception.fixedMinutesPerDay,
				});

	return computeWorkloadFromRecords({
		event: {
			startDate: projectRow.startDate,
			endDate: projectRow.endDate,
			timeZone: eventTimeZone(projectRow),
		},
		attendance,
		sessionsByActivity,
		checkins: checkinRows,
		reception,
		receptionRequiresActivity: settings.reception.requiresActivity,
		minimumWorkload: options.minimumWorkload ?? {
			enabled: settings.minimumWorkload.enabled,
			minutes: settings.minimumWorkload.minutes,
		},
	});
}
