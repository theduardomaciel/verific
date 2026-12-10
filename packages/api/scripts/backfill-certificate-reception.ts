import "dotenv/config";
import { db } from "@verific/drizzle";
import { and, eq } from "@verific/drizzle/orm";
import { eventCertificate } from "@verific/drizzle/schema";

import { buildCertificateCandidates } from "../certificates/candidates";
import { planCertificateReceptionBackfill } from "../certificates/certificate-reception-backfill";
import { formatWorkloadMinutes } from "../certificates/format";

/**
 * Backfill de `snapshot.reception` nos certificados já emitidos.
 *
 *   pnpm --filter @verific/api backfill:certificate-reception -- --event-id <uuid>
 *   pnpm --filter @verific/api backfill:certificate-reception -- --event-id <uuid> --apply
 *   pnpm --filter @verific/api backfill:certificate-reception -- --apply
 *
 * Dry-run por padrão. Só grava quando os créditos atuais de recepção
 * explicam exatamente a diferença entre o total emitido e as atividades
 * do snapshot. Reexecutar é seguro: certificados já preenchidos são
 * ignorados.
 *
 * Não há migração de schema: a recepção fica dentro do JSONB `snapshot`.
 */
function readArg(name: string): string | null {
	const index = process.argv.indexOf(name);
	if (index === -1) return null;
	return process.argv[index + 1] ?? null;
}

const CHUNK = 100;

async function backfillEvent(eventId: string, apply: boolean) {
	const rows = await db.query.eventCertificate.findMany({
		where: and(
			eq(eventCertificate.projectId, eventId),
			eq(eventCertificate.kind, "participant"),
			eq(eventCertificate.scope, "event"),
		),
		columns: { id: true, userId: true, snapshot: true },
	});
	if (rows.length === 0) {
		console.log(
			`[backfill-certificate-reception] evento ${eventId}: nenhum certificado de participação no escopo evento.`,
		);
		return;
	}

	const preview = await buildCertificateCandidates({
		eventId,
		kind: "participant",
		scope: "event",
	});
	const candidatesByUser = new Map(
		preview.candidates.map((candidate) => [
			candidate.userId,
			{ userId: candidate.userId, reception: candidate.reception },
		]),
	);

	const plan = planCertificateReceptionBackfill({
		certificates: rows.map((row) => ({
			certificateId: row.id,
			userId: row.userId,
			snapshot: row.snapshot,
		})),
		candidatesByUser,
	});

	const skippedByReason = new Map<string, number>();
	for (const skipped of plan.skipped) {
		skippedByReason.set(
			skipped.reason,
			(skippedByReason.get(skipped.reason) ?? 0) + 1,
		);
	}
	const receptionMinutes = plan.updates.reduce(
		(total, update) =>
			total +
			update.reception.reduce((sum, credit) => sum + credit.minutes, 0),
		0,
	);

	console.log(
		`[backfill-certificate-reception] evento ${eventId} (${apply ? "APLICANDO" : "dry-run"})`,
	);
	console.log(`  certificados: ${rows.length}`);
	console.log(
		`  atualizáveis: ${plan.updates.length} (${formatWorkloadMinutes(receptionMinutes)} de recepção no total)`,
	);
	if (plan.skipped.length > 0) {
		console.log(`  ignorados: ${plan.skipped.length}`);
		for (const [reason, count] of skippedByReason) {
			console.log(`    ${reason}: ${count}`);
		}
		const inconsistent = plan.skipped.filter(
			(row) => row.reason === "inconsistent",
		);
		for (const row of inconsistent.slice(0, 10)) {
			console.log(
				`    - ${row.certificateId} (${row.userId}): ${row.detail ?? "total não fecha"}`,
			);
		}
		if (inconsistent.length > 10) {
			console.log(`    ... e mais ${inconsistent.length - 10}.`);
		}
	}

	if (!apply || plan.updates.length === 0) {
		if (!apply) {
			console.log(
				"\nNada foi gravado. Rode novamente com --apply para aplicar.",
			);
		}
		return;
	}

	const snapshotById = new Map(
		rows.map((row) => [row.id, row.snapshot] as const),
	);
	let updated = 0;
	for (let index = 0; index < plan.updates.length; index += CHUNK) {
		const chunk = plan.updates.slice(index, index + CHUNK);
		await db.transaction(async (tx) => {
			for (const update of chunk) {
				const snapshot = snapshotById.get(update.certificateId);
				if (!snapshot) continue;
				await tx
					.update(eventCertificate)
					.set({
						snapshot: { ...snapshot, reception: update.reception },
					})
					.where(eq(eventCertificate.id, update.certificateId));
				updated++;
			}
		});
	}
	console.log(
		`\n[backfill-certificate-reception] ${updated} certificado(s) atualizado(s).`,
	);
}

async function main() {
	const eventId = readArg("--event-id");
	const apply = process.argv.includes("--apply");

	let eventIds: string[];
	if (eventId) {
		eventIds = [eventId];
	} else {
		const rows = await db
			.selectDistinct({ projectId: eventCertificate.projectId })
			.from(eventCertificate)
			.where(
				and(
					eq(eventCertificate.kind, "participant"),
					eq(eventCertificate.scope, "event"),
				),
			);
		eventIds = rows.map((row) => row.projectId);
	}

	if (eventIds.length === 0) {
		console.log(
			"[backfill-certificate-reception] nenhum certificado de participação no escopo evento.",
		);
		return;
	}

	for (const id of eventIds) {
		await backfillEvent(id, apply);
	}
}

void main().catch((error) => {
	console.error("[backfill-certificate-reception] falhou:", error);
	process.exitCode = 1;
});
