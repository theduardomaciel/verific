import "dotenv/config";
import { db } from "@verific/drizzle";
import { normalizeDisplayName } from "@verific/drizzle/normalize-name";
import { eq } from "@verific/drizzle/orm";
import { user } from "@verific/drizzle/schema";

/**
 * Normaliza nomes de usuários existentes (título quando o nome está todo em
 * maiúsculas ou todo em minúsculas).
 *
 * Dry-run por padrão:
 *   pnpm --filter @verific/api normalize:user-names
 *   pnpm --filter @verific/api normalize:user-names -- --apply
 *
 * Idempotente: rodar de novo não encontra mudanças.
 */
async function main() {
	const apply = process.argv.slice(2).includes("--apply");
	const rows = await db.query.user.findMany({
		columns: { id: true, name: true },
		orderBy: (u, { asc }) => [asc(u.name)],
	});

	const changes = rows
		.map((row) => ({
			id: row.id,
			from: row.name,
			to: normalizeDisplayName(row.name),
		}))
		.filter((change) => change.from !== change.to);

	if (changes.length === 0) {
		console.log("[normalize-user-names] nenhum nome a alterar.");
		return;
	}

	console.log(
		`[normalize-user-names] ${changes.length} nome(s) a alterar (${apply ? "APLICANDO" : "dry-run"}):`,
	);
	for (const change of changes) {
		console.log(`- ${change.id}: "${change.from}" → "${change.to}"`);
	}

	if (!apply) {
		console.log(
			"\nNada foi gravado. Rode novamente com --apply para aplicar.",
		);
		return;
	}

	let updated = 0;
	for (const change of changes) {
		const result = await db
			.update(user)
			.set({ name: change.to })
			.where(eq(user.id, change.id))
			.returning({ id: user.id });
		if (result.length > 0) updated++;
	}
	console.log(`\n[normalize-user-names] ${updated} nome(s) atualizado(s).`);
}

void main().catch((error) => {
	console.error("[normalize-user-names] falhou:", error);
	process.exitCode = 1;
});
