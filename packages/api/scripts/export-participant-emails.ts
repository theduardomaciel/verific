import "dotenv/config";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createDatabase } from "@verific/drizzle";
import { eq, ilike, or } from "@verific/drizzle/orm";
import { participant, project } from "@verific/drizzle/schema";
import { drizzle_env as env } from "@verific/env/drizzle_env";

import { buildParticipantEmailList } from "../lib/participant-emails";

/**
 * Lista de e-mails de quem se inscreveu no evento, para disparo manual.
 *
 *   pnpm --filter @verific/api export:participant-emails -- --project=secomp
 *   pnpm --filter @verific/api export:participant-emails -- --project=secomp --prod
 *   pnpm --filter @verific/api export:participant-emails -- --project=secomp --prod --emails
 *
 * Só lê: grava um CSV (`nome,email,inscrito_em`) no diretório atual e, com
 * `--emails`, imprime os endereços um por linha para colar no Cco do Gmail.
 * O banco é o de desenvolvimento, a menos que `--prod` seja passado.
 */

const NAME = "export-participant-emails";

const UUID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PRODUCTION_FLAGS = new Set([
	"--prod",
	"--production",
	"--target=prod",
	"--target=production",
]);

const PROJECT_COLUMNS = { id: true, name: true, url: true } as const;

function readArg(name: string): string | null {
	const prefix = `--${name}=`;
	const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
	return found ? found.slice(prefix.length).trim() : null;
}

type Database = ReturnType<typeof createDatabase>["db"];

/**
 * Acha o evento por id, por slug exato ou por trecho de slug/nome. Ambíguo não
 * escolhe sozinho: lista os candidatos, porque exportar a lista do evento
 * errado manda e-mail para quem não devia receber.
 */
async function findProject(db: Database, query: string) {
	if (UUID_PATTERN.test(query)) {
		const byId = await db.query.project.findFirst({
			where: eq(project.id, query),
			columns: PROJECT_COLUMNS,
		});
		if (byId) return { project: byId, candidates: [] };
	}

	const byUrl = await db.query.project.findFirst({
		where: eq(project.url, query),
		columns: PROJECT_COLUMNS,
	});
	if (byUrl) return { project: byUrl, candidates: [] };

	const candidates = await db.query.project.findMany({
		where: or(
			ilike(project.url, `%${query}%`),
			ilike(project.name, `%${query}%`),
		),
		columns: PROJECT_COLUMNS,
		orderBy: (row, { asc }) => [asc(row.name)],
		limit: 20,
	});
	return candidates.length === 1
		? { project: candidates[0], candidates: [] }
		: { project: undefined, candidates };
}

async function main() {
	const args = process.argv.slice(2);
	const isProduction = args.some((arg) =>
		PRODUCTION_FLAGS.has(arg.toLowerCase()),
	);
	const query = readArg("project");

	if (!query) {
		console.error(
			[
				`[${NAME}] informe o evento com --project=<slug|nome|id>.`,
				"",
				"  pnpm --filter @verific/api export:participant-emails -- --project=secomp",
				"  pnpm --filter @verific/api export:participant-emails -- --project=secomp --prod",
				"",
				"Opções: --prod (banco de produção), --emails (imprime a lista para o Cco),",
				"--out=<arquivo.csv> (destino do CSV).",
			].join("\n"),
		);
		process.exit(1);
	}

	const databaseUrl = isProduction
		? env.PRODUCTION_DATABASE_URL
		: env.DATABASE_URL;
	if (!databaseUrl) {
		console.error(
			`[${NAME}] PRODUCTION_DATABASE_URL não está definida. Configure packages/drizzle/.env ou rode sem --prod.`,
		);
		process.exit(1);
	}

	// Só host e nome do banco: credenciais nunca vão para o terminal.
	const target = isProduction ? "produção" : "desenvolvimento";
	const { host, pathname } = new URL(databaseUrl);
	console.log(`[${NAME}] alvo (${target}): ${host}${pathname}`);

	const { db, close } = createDatabase(databaseUrl);
	try {
		const found = await findProject(db, query);
		if (!found.project) {
			if (found.candidates.length === 0) {
				console.error(
					`[${NAME}] nenhum evento com "${query}" no slug ou no nome.`,
				);
			} else {
				console.error(
					`[${NAME}] "${query}" casa com mais de um evento — repita com o slug exato:`,
				);
				for (const candidate of found.candidates) {
					console.error(
						`- ${candidate.name} · slug ${candidate.url} · id ${candidate.id}`,
					);
				}
			}
			process.exitCode = 1;
			return;
		}

		const rows = await db.query.participant.findMany({
			where: eq(participant.projectId, found.project.id),
			columns: { displayName: true, joinedAt: true },
			with: { user: { columns: { name: true, email: true } } },
			orderBy: (row, { asc }) => [asc(row.joinedAt)],
		});

		const list = buildParticipantEmailList(
			rows.map((row) => ({
				name: row.displayName?.trim() || row.user.name,
				email: row.user.email,
				joinedAt: row.joinedAt,
			})),
		);

		const out =
			readArg("out") ?? `participant-emails-${found.project.url}.csv`;
		const destination = resolve(process.cwd(), out);
		writeFileSync(destination, list.csv, "utf8");

		console.log(
			`[${NAME}] ${found.project.name} (${found.project.url}): ${list.total} e-mail(s) único(s) de ${rows.length} inscrito(s).`,
		);
		if (list.duplicates > 0) {
			console.log(
				`- ${list.duplicates} linha(s) repetida(s), exportadas uma vez só.`,
			);
		}
		if (list.invalid > 0) {
			console.log(
				`- ${list.invalid} linha(s) sem e-mail válido — confira na tela de participantes.`,
			);
		}
		console.log(`- CSV: ${destination}`);

		if (args.includes("--emails")) {
			console.log(
				`\n[${NAME}] lista para o Cco do Gmail (${list.emails.length}):\n`,
			);
			console.log(list.emails.join("\n"));
		} else {
			console.log(
				`- Rode de novo com --emails para imprimir a lista e colar no Cco.`,
			);
		}
	} finally {
		await close();
	}
}

void main().catch((error) => {
	console.error(`[${NAME}] falhou:`, error);
	process.exitCode = 1;
});
