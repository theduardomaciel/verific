/**
 * Definição única de “participou da atividade”.
 *
 * Uma pessoa participou de uma atividade quando tem ao menos um registro de
 * presença em uma sessão dela. Não exigimos checkout: o credenciamento na
 * sessão já é a evidência usada pelo certificado.
 *
 * A presença só vale quando o vínculo é de participante: quem monitora a
 * atividade não é participante dela (ver `excludeMonitorAttendance`).
 */

export interface AttendanceActivityRef {
	activityId: string;
}

export function attendedActivityIds(
	records: readonly AttendanceActivityRef[],
): Set<string> {
	return new Set(records.map((record) => record.activityId));
}

export function hasAttendedActivity(
	records: readonly AttendanceActivityRef[],
	activityId: string,
): boolean {
	return records.some((record) => record.activityId === activityId);
}

export interface AttendanceRecordRef extends AttendanceActivityRef {
	participantId: string;
}

export interface EnrollmentRoleRef extends AttendanceActivityRef {
	participantId: string;
	role: "participant" | "monitor";
}

function attendanceKey(record: {
	participantId: string;
	activityId: string;
}): string {
	return `${record.participantId}:${record.activityId}`;
}

/**
 * Descarta presenças registradas numa atividade onde a pessoa hoje é monitor.
 *
 * A conversão de vínculo (participante → monitor) feita pela organização não
 * apaga as presenças já gravadas, e elas não podem virar horas de participante
 * no certificado nem contagem de presentes. O vínculo de monitor é a palavra
 * final: presença de monitor não é participação.
 */
export function excludeMonitorAttendance<T extends AttendanceRecordRef>(
	attendance: readonly T[],
	enrollments: readonly EnrollmentRoleRef[],
): T[] {
	const monitored = new Set(
		enrollments
			.filter((enrollment) => enrollment.role === "monitor")
			.map(attendanceKey),
	);
	if (monitored.size === 0) return [...attendance];
	return attendance.filter((record) => !monitored.has(attendanceKey(record)));
}
