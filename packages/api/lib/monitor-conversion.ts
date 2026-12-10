import { and, eq, inArray } from "@verific/drizzle/orm";
import { activitySession, sessionAttendance } from "@verific/drizzle/schema";

import { revokeActivityPoints } from "./gamification";

import type { Tx } from "../seats";

export interface ClearParticipantAttendanceResult {
	deleted: number;
	revoked: number;
}

/**
 * Apaga as presenças de participante registradas numa atividade e revoga os
 * pontos que elas renderam.
 *
 * Monitorar não é participar: ao converter o vínculo para monitoria as
 * presenças já gravadas seguiriam contando a pessoa como presente e somariam
 * horas de participante no certificado. O credenciamento recusa monitores por
 * esse mesmo motivo; a conversão precisa manter a mesma regra.
 *
 * A gamificação nunca bloqueia a operação: cada revogação roda num savepoint e
 * falhas são ignoradas.
 */
export async function clearParticipantAttendance(
	tx: Tx,
	input: {
		projectId: string;
		activityId: string;
		participantIds: readonly string[];
	},
): Promise<ClearParticipantAttendanceResult> {
	if (input.participantIds.length === 0) return { deleted: 0, revoked: 0 };

	const sessions = await tx
		.select({ id: activitySession.id })
		.from(activitySession)
		.where(eq(activitySession.activityId, input.activityId));
	const sessionIds = sessions.map((session) => session.id);
	if (sessionIds.length === 0) return { deleted: 0, revoked: 0 };

	const deleted = await tx
		.delete(sessionAttendance)
		.where(
			and(
				inArray(sessionAttendance.participantId, [
					...input.participantIds,
				]),
				inArray(sessionAttendance.sessionId, sessionIds),
			),
		)
		.returning({ participantId: sessionAttendance.participantId });

	let revoked = 0;
	for (const participantId of input.participantIds) {
		try {
			await tx.transaction(async (sp) => {
				await revokeActivityPoints(sp, {
					projectId: input.projectId,
					participantId,
					activityId: input.activityId,
					sessionIds,
				});
			});
			revoked += 1;
		} catch {
			// Gamificação nunca bloqueia a conversão.
		}
	}

	return { deleted: deleted.length, revoked };
}
