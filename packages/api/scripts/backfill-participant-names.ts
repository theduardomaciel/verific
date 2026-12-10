import "dotenv/config";
import { db } from "@verific/drizzle";
import { eq, isNull, sql } from "@verific/drizzle/orm";
import { participant, user } from "@verific/drizzle/schema";

/**
 * Backfill de `participants.display_name` a partir de `users.name`.
 *
 *   pnpm --filter @verific/api backfill:participant-names -- [--apply]
 *
 * Dry-run por padrão. Idempotente: só preenche linhas com display_name nulo.
 */
async function main() {
	const apply = process.argv.includes("--apply");

	const rows = await db
		.select({
			participantId: participant.id,
			projectId: participant.projectId,
			displayName: participant.displayName,
			userName: user.name,
		})
		.from(participant)
		.innerJoin(user, eq(participant.userId, user.id))
		.where(isNull(participant.displayName));

	if (rows.length === 0) {
		console.log("[backfill-participant-names] nada a fazer.");
		return;
	}

	console.log(
		`[backfill-participant-names] ${rows.length} participante(s) sem display_name (${apply ? "APLICANDO" : "dry-run"}):`,
	);
	for (const row of rows.slice(0, 50)) {
		console.log(`- ${row.participantId} · ${row.userName}`);
	}
	if (rows.length > 50) {
		console.log(`… e mais ${rows.length - 50}.`);
	}

	if (!apply) {
		console.log(
			"\nNada foi gravado. Rode novamente com --apply para aplicar.",
		);
		return;
	}

	const CHUNK = 500;
	let updated = 0;
	for (let index = 0; index < rows.length; index += CHUNK) {
		const chunk = rows.slice(index, index + CHUNK);
		for (const row of chunk) {
			const result = await db
				.update(participant)
				.set({ displayName: row.userName })
				.where(
					sql`${participant.id} = ${row.participantId} AND ${participant.displayName} IS NULL`,
				)
				.returning({ id: participant.id });
			updated += result.length;
		}
	}

	console.log(
		`\n[backfill-participant-names] ${updated} participante(s) atualizado(s).`,
	);
}

void main().catch((error) => {
	console.error("[backfill-participant-names] falhou:", error);
	process.exitCode = 1;
});
