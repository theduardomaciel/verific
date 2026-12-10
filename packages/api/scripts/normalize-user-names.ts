import "dotenv/config";
import { createDatabase } from "@verific/drizzle";
import { normalizeDisplayName } from "@verific/drizzle/normalize-name";
import { eq } from "@verific/drizzle/orm";
import { user } from "@verific/drizzle/schema";
import { drizzle_env as env } from "@verific/env/drizzle_env";

// O script roda contra o banco de desenvolvimento por padrão. Passe `--prod`
// (ou `--production` / `--target=prod`) para normalizar o banco de produção:
//   pnpm --filter @verific/api normalize:user-names -- --prod
//   pnpm --filter @verific/api normalize:user-names -- --prod --apply
const productionFlags = new Set([
	"--prod",
	"--production",
	"--target=prod",
	"--target=production",
	"prod",
	"production",
]);

/**
 * Normaliza nomes de usuários existentes (título quando o nome está todo em
 * maiúsculas ou todo em minúsculas).
 *
 * Dry-run por padrão:
 *   pnpm --filter @verific/api normalize:user-names
 *   pnpm --filter @verific/api normalize:user-names -- --apply
 *   pnpm --filter @verific/api normalize:user-names -- --prod --apply
 *
 * Idempotente: rodar de novo não encontra mudanças.
 */
async function main() {
	const args = process.argv.slice(2);
	const apply = args.includes("--apply");
	const isProduction = args.some((arg) =>
		productionFlags.has(arg.toLowerCase()),
	);

	const databaseUrl = isProduction
		? env.PRODUCTION_DATABASE_URL
		: env.DATABASE_URL;
	if (!databaseUrl) {
		console.error(
			"❌ PRODUCTION_DATABASE_URL is not set. Add it to packages/drizzle/.env before normalizing production.",
		);
		process.exit(1);
	}

	const target = isProduction ? "production" : "development";
	// Imprime apenas host e nome do banco, nunca credenciais.
	const { host, pathname } = new URL(databaseUrl);
	console.log(`[normalize-user-names] alvo (${target}): ${host}${pathname}`);

	const { db, close } = createDatabase(databaseUrl);
	try {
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
		console.log(
			`\n[normalize-user-names] ${updated} nome(s) atualizado(s).`,
		);
	} finally {
		await close();
	}
}

void main().catch((error) => {
	console.error("[normalize-user-names] falhou:", error);
	process.exitCode = 1;
});
