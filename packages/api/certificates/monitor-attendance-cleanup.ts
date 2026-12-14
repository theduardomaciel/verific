/**
 * Plano de limpeza das presenças que sobraram em atividades onde a pessoa
 * virou monitor.
 *
 * A conversão de vínculo feita pela organização não apagava as presenças já
 * gravadas: elas contavam a pessoa como presente e somavam horas de
 * participante no certificado. Este plano separa o que apagar (presenças), o
 * que revogar (pontos) e quais certificados já emitidos congelaram essas
 * horas — estes últimos só são listados, nunca reescritos.
 *
 * Módulo puro: recebe as linhas já carregadas pelo script.
 */

export interface MonitorAttendanceRow {
	participantId: string;
	participantName: string;
	eventId: string;
	eventName: string;
	activityId: string;
	activityName: string;
}

export interface MonitorLink {
	participantId: string;
	activityId: string;
}

export interface IssuedParticipantCertificate {
	id: string;
	participantId: string | null;
	holderName: string;
	eventName: string;
	issuedAt: Date;
	workloadMinutes: number;
	activityIds: readonly string[];
}

export interface MonitorAttendancePair {
	participantId: string;
	participantName: string;
	eventId: string;
	eventName: string;
	activityId: string;
	activityName: string;
}

export interface MonitorAttendanceActivitySummary {
	eventName: string;
	activityName: string;
	people: number;
	attendanceRows: number;
}

export interface AffectedCertificate {
	id: string;
	holderName: string;
	eventName: string;
	issuedAt: Date;
	workloadMinutes: number;
	monitorActivityTitles: string[];
}

export interface MonitorAttendanceCleanupPlan {
	pairs: MonitorAttendancePair[];
	activities: MonitorAttendanceActivitySummary[];
	affectedCertificates: AffectedCertificate[];
	/** Pessoas distintas com presença a apagar. */
	people: number;
	attendanceRows: number;
}

export function planMonitorAttendanceCleanup(input: {
	rows: readonly MonitorAttendanceRow[];
	monitorLinks: readonly MonitorLink[];
	activityNames: ReadonlyMap<string, string>;
	certificates: readonly IssuedParticipantCertificate[];
}): MonitorAttendanceCleanupPlan {
	const pairs = new Map<string, MonitorAttendancePair>();
	const activitySummary = new Map<
		string,
		MonitorAttendanceActivitySummary & { participants: Set<string> }
	>();

	for (const row of input.rows) {
		const pairKey = `${row.participantId}:${row.activityId}`;
		const existing = pairs.get(pairKey);
		if (!existing) {
			pairs.set(pairKey, {
				participantId: row.participantId,
				participantName: row.participantName,
				eventId: row.eventId,
				eventName: row.eventName,
				activityId: row.activityId,
				activityName: row.activityName,
			});
		}

		const summaryKey = `${row.eventId}:${row.activityId}`;
		const summary = activitySummary.get(summaryKey);
		if (summary) {
			summary.attendanceRows += 1;
			summary.participants.add(row.participantId);
		} else {
			activitySummary.set(summaryKey, {
				eventName: row.eventName,
				activityName: row.activityName,
				people: 0,
				attendanceRows: 1,
				participants: new Set([row.participantId]),
			});
		}
	}

	const monitorActivityIdsByParticipant = new Map<string, Set<string>>();
	for (const link of input.monitorLinks) {
		const set =
			monitorActivityIdsByParticipant.get(link.participantId) ??
			new Set<string>();
		set.add(link.activityId);
		monitorActivityIdsByParticipant.set(link.participantId, set);
	}

	const affectedCertificates: AffectedCertificate[] = [];
	for (const certificate of input.certificates) {
		if (!certificate.participantId) continue;
		const monitored = monitorActivityIdsByParticipant.get(
			certificate.participantId,
		);
		if (!monitored) continue;
		const overlapping = certificate.activityIds.filter((activityId) =>
			monitored.has(activityId),
		);
		if (overlapping.length === 0) continue;
		affectedCertificates.push({
			id: certificate.id,
			holderName: certificate.holderName,
			eventName: certificate.eventName,
			issuedAt: certificate.issuedAt,
			workloadMinutes: certificate.workloadMinutes,
			monitorActivityTitles: overlapping.map(
				(activityId) =>
					input.activityNames.get(activityId) ?? activityId,
			),
		});
	}

	const participants = new Set(
		[...pairs.values()].map((pair) => pair.participantId),
	);

	return {
		pairs: [...pairs.values()],
		activities: [...activitySummary.values()]
			.map((summary) => ({
				eventName: summary.eventName,
				activityName: summary.activityName,
				people: summary.participants.size,
				attendanceRows: summary.attendanceRows,
			}))
			.sort(
				(a, b) =>
					b.people - a.people ||
					a.activityName.localeCompare(b.activityName),
			),
		affectedCertificates,
		people: participants.size,
		attendanceRows: input.rows.length,
	};
}
