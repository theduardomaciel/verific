import "dotenv/config";
import { db } from "@verific/drizzle";
import { and, eq, inArray, isNull } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	eventCertificate,
	participant,
	participantOnActivity,
	project,
	sessionAttendance,
	user,
} from "@verific/drizzle/schema";

import { formatWorkloadMinutes } from "../certificates/format";
import {
	planMonitorAttendanceCleanup,
	type IssuedParticipantCertificate,
} from "../certificates/monitor-attendance-cleanup";
import { clearParticipantAttendance } from "../lib/monitor-conversion";

/**
 * Limpeza das presenças que sobraram em atividades onde a pessoa virou
 * monitor (participante → monitor não apagava o credenciamento).
 *
 *   pnpm --filter @verific/api cleanup:monitor-attendance
 *   pnpm --filter @verific/api cleanup:monitor-attendance -- --event-id <uuid>
 *   pnpm --filter @verific/api cleanup:monitor-attendance -- --apply
 *
 * Dry-run por padrão. Com --apply, apaga as presenças, revoga os pontos da
 * atividade (mesma regra da remoção de inscrição) e limpa a marca de
 * overbooking que ficou no vínculo de monitoria. Reexecutar é seguro: sem
 * presenças sobrando, nada é encontrado.
 *
 * Certificados já emitidos não são alterados: o snapshot é imutável. Os que
 * congelaram horas de uma atividade hoje de monitoria são listados para
 * revogação/Reemissão manual.
 */
function readArg(name: string): string | null {
	const index = process.argv.indexOf(name);
	if (index === -1) return null;
	return process.argv[index + 1] ?? null;
}

async function main() {
	const eventId = readArg("--event-id");
	const apply = process.argv.includes("--apply");
	const eventFilter = eventId ? eq(project.id, eventId) : undefined;
	// `participant_activities` não tem project_id: o filtro por evento das
	// atualizações passa pelas atividades do evento.
	const eventActivityIds = eventId
		? db
				.select({ id: activity.id })
				.from(activity)
				.where(eq(activity.projectId, eventId))
		: undefined;

	const [attendanceRows, monitorLinks, certificateRows] = await Promise.all([
		db
			.select({
				participantId: participantOnActivity.participantId,
				participantName: user.name,
				eventId: project.id,
				eventName: project.name,
				activityId: activity.id,
				activityName: activity.name,
			})
			.from(sessionAttendance)
			.innerJoin(
				activitySession,
				eq(activitySession.id, sessionAttendance.sessionId),
			)
			.innerJoin(activity, eq(activity.id, activitySession.activityId))
			.innerJoin(project, eq(project.id, activity.projectId))
			.innerJoin(
				participantOnActivity,
				and(
					eq(
						participantOnActivity.participantId,
						sessionAttendance.participantId,
					),
					eq(participantOnActivity.activityId, activity.id),
				),
			)
			.innerJoin(
				participant,
				eq(participant.id, participantOnActivity.participantId),
			)
			.innerJoin(user, eq(user.id, participant.userId))
			.where(and(eq(participantOnActivity.role, "monitor"), eventFilter)),
		db
			.select({
				participantId: participantOnActivity.participantId,
				activityId: participantOnActivity.activityId,
			})
			.from(participantOnActivity)
			.innerJoin(
				activity,
				eq(activity.id, participantOnActivity.activityId),
			)
			.innerJoin(project, eq(project.id, activity.projectId))
			.where(and(eq(participantOnActivity.role, "monitor"), eventFilter)),
		db
			.select({
				id: eventCertificate.id,
				participantId: eventCertificate.participantId,
				eventName: project.name,
				issuedAt: eventCertificate.issuedAt,
				snapshot: eventCertificate.snapshot,
			})
			.from(eventCertificate)
			.innerJoin(project, eq(project.id, eventCertificate.projectId))
			.where(
				and(
					eq(eventCertificate.kind, "participant"),
					isNull(eventCertificate.revokedAt),
					eventFilter,
				),
			),
	]);

	if (attendanceRows.length === 0) {
		console.log(
			"[cleanup-monitor-attendance] nenhuma presença sobrando em vínculo de monitoria.",
		);
		return;
	}

	const activityNames = new Map(
		attendanceRows.map(
			(row) => [row.activityId, row.activityName] as const,
		),
	);

	const certificates: IssuedParticipantCertificate[] = certificateRows.map(
		(row) => ({
			id: row.id,
			participantId: row.participantId,
			holderName: row.snapshot.holderName,
			eventName: row.eventName,
			issuedAt: row.issuedAt,
			workloadMinutes: row.snapshot.workloadMinutes,
			activityIds: row.snapshot.activities.map((item) => item.id),
		}),
	);

	const plan = planMonitorAttendanceCleanup({
		rows: attendanceRows,
		monitorLinks,
		activityNames,
		certificates,
	});

	console.log(
		`[cleanup-monitor-attendance] ${plan.attendanceRows} presença(s) de ${plan.people} pessoa(s) em ${plan.pairs.length} vínculo(s) de monitoria (${apply ? "APLICANDO" : "dry-run"}):`,
	);
	for (const summary of plan.activities) {
		console.log(
			`- ${summary.eventName} · ${summary.activityName}: ${summary.people} pessoa(s), ${summary.attendanceRows} presença(s)`,
		);
	}
	for (const pair of plan.pairs) {
		console.log(
			`  · ${pair.participantName} (${pair.participantId}) · ${pair.activityName}`,
		);
	}

	if (plan.affectedCertificates.length > 0) {
		console.log(
			`\n[cleanup-monitor-attendance] ${plan.affectedCertificates.length} certificado(s) de participação já emitido(s) congelaram horas de atividade hoje sob monitoria (revisar à mão: revogar e reemitir):`,
		);
		for (const certificate of plan.affectedCertificates) {
			console.log(
				`- ${certificate.holderName} · ${certificate.eventName} · ${formatWorkloadMinutes(certificate.workloadMinutes)} · emitido em ${certificate.issuedAt.toISOString()} · ${certificate.id}`,
			);
			console.log(
				`  atividades em monitoria no snapshot: ${certificate.monitorActivityTitles.join("; ")}`,
			);
		}
	}

	if (!apply) {
		console.log(
			"\nNada foi gravado. Rode novamente com --apply para aplicar.",
		);
		return;
	}

	const result = await db.transaction(async (tx) => {
		let deleted = 0;
		let revoked = 0;
		// Por vínculo (pessoa + atividade): apagar em bloco misturaria
		// pessoas e atividades diferentes, levando presença legítima junto.
		for (const pair of plan.pairs) {
			const cleared = await clearParticipantAttendance(tx, {
				projectId: pair.eventId,
				activityId: pair.activityId,
				participantIds: [pair.participantId],
			});
			deleted += cleared.deleted;
			revoked += cleared.revoked;
		}

		const clearedOverbooking = await tx
			.update(participantOnActivity)
			.set({
				overbooked: false,
				overbookReason: null,
				overbookedByUserId: null,
				overbookedAt: null,
			})
			.where(
				and(
					eq(participantOnActivity.role, "monitor"),
					eq(participantOnActivity.overbooked, true),
					eventActivityIds
						? inArray(
								participantOnActivity.activityId,
								eventActivityIds,
							)
						: undefined,
				),
			)
			.returning({ participantId: participantOnActivity.participantId });

		return {
			deleted,
			revoked,
			clearedOverbooking: clearedOverbooking.length,
		};
	});

	console.log(
		`\n[cleanup-monitor-attendance] ${result.deleted} presença(s) apagada(s), ${result.revoked} vínculo(s) com pontos revogados, ${result.clearedOverbooking} overbooking(s) limpo(s).`,
	);
	if (plan.affectedCertificates.length > 0) {
		console.log(
			`Certificados a revisar manualmente: ${plan.affectedCertificates.length}.`,
		);
	}
}

void main().catch((error) => {
	console.error("[cleanup-monitor-attendance] falhou:", error);
	process.exitCode = 1;
});
