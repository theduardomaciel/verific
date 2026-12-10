import "dotenv/config";
import { db } from "@verific/drizzle";
import { and, eq } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	participant,
	participantCheckin,
	project,
	sessionAttendance,
	user,
} from "@verific/drizzle/schema";
import { dayKey, eventDays, eventTimeZone } from "@verific/drizzle/time";

import {
	planReceptionBackfill,
	receptionBackfillKey,
} from "../certificates/reception-backfill";

/**
 * Backfill de check-ins de recepção derivados de presença em atividades.
 *
 *   pnpm --filter @verific/api backfill:reception -- --event-id <uuid>
 *   pnpm --filter @verific/api backfill:reception -- --event-id <uuid> --apply
 *
 * Dry-run por padrão. Só insere dias ausentes; reexecutar é seguro.
 */
function readArg(name: string): string | null {
	const index = process.argv.indexOf(name);
	if (index === -1) return null;
	return process.argv[index + 1] ?? null;
}

async function main() {
	const eventId = readArg("--event-id");
	const apply = process.argv.includes("--apply");
	if (!eventId) {
		console.error(
			"Uso: pnpm --filter @verific/api backfill:reception -- --event-id <uuid> [--apply]",
		);
		process.exitCode = 1;
		return;
	}

	const projectRow = await db.query.project.findFirst({
		where: eq(project.id, eventId),
		columns: { id: true, startDate: true, endDate: true },
	});
	if (!projectRow) {
		console.error(`[backfill-reception] evento ${eventId} não encontrado.`);
		process.exitCode = 1;
		return;
	}

	const timeZone = eventTimeZone(projectRow);
	const days = eventDays(projectRow);
	const daySet = new Set(days);

	const [attendanceRows, existingRows] = await Promise.all([
		db
			.select({
				participantId: participant.id,
				participantName: user.name,
				startsAt: activitySession.startsAt,
				activityName: activity.name,
			})
			.from(sessionAttendance)
			.innerJoin(
				participant,
				eq(participant.id, sessionAttendance.participantId),
			)
			.innerJoin(user, eq(user.id, participant.userId))
			.innerJoin(
				activitySession,
				eq(activitySession.id, sessionAttendance.sessionId),
			)
			.innerJoin(activity, eq(activity.id, activitySession.activityId))
			.where(
				and(
					eq(participant.projectId, eventId),
					eq(activity.projectId, eventId),
				),
			),
		db
			.select({
				participantId: participantCheckin.participantId,
				day: participantCheckin.day,
			})
			.from(participantCheckin)
			.where(eq(participantCheckin.projectId, eventId)),
	]);

	const existing = new Set(
		existingRows.map((row) =>
			receptionBackfillKey(row.participantId, row.day),
		),
	);

	const attendance = attendanceRows
		.map((row) => ({
			participantId: row.participantId,
			participantName: row.participantName,
			day: dayKey(row.startsAt, timeZone),
			startsAt: row.startsAt,
			activityName: row.activityName,
		}))
		.filter((row) => daySet.has(row.day));

	const rows = planReceptionBackfill({
		eventDays: days,
		attendance,
		existing,
	});

	if (rows.length === 0) {
		console.log("[backfill-reception] nenhum check-in ausente.");
		return;
	}

	console.log(
		`[backfill-reception] ${rows.length} check-in(s) a criar (${apply ? "APLICANDO" : "dry-run"}):`,
	);
	for (const row of rows) {
		console.log(
			`- ${row.day} · ${row.participantName} (${row.participantId}) · ${row.activities.join(", ")}`,
		);
	}

	if (!apply) {
		console.log(
			"\nNada foi gravado. Rode novamente com --apply para aplicar.",
		);
		return;
	}

	const CHUNK = 500;
	let inserted = 0;
	for (let index = 0; index < rows.length; index += CHUNK) {
		const chunk = rows.slice(index, index + CHUNK);
		const result = await db
			.insert(participantCheckin)
			.values(
				chunk.map((row) => ({
					projectId: eventId,
					participantId: row.participantId,
					day: row.day,
					checkedInAt: row.checkedInAt,
					source: "derived" as const,
				})),
			)
			.onConflictDoNothing()
			.returning({ id: participantCheckin.id });
		inserted += result.length;
	}

	console.log(`\n[backfill-reception] ${inserted} check-in(s) inserido(s).`);
}

void main().catch((error) => {
	console.error("[backfill-reception] falhou:", error);
	process.exitCode = 1;
});
