/**
 * Definição única de “participou da atividade”.
 *
 * Uma pessoa participou de uma atividade quando tem ao menos um registro de
 * presença em uma sessão dela. Não exigimos checkout: o credenciamento na
 * sessão já é a evidência usada pelo certificado.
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
