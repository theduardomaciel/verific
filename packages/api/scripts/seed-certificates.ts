import "dotenv/config";
import dotenv from "dotenv";
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

import { startOfToday } from "@verific/drizzle/seed/utils";
import { drizzle_env as env } from "@verific/env/drizzle_env";

/**
 * Semeia um evento com um titular por regra de borda de certificado: piso da
 * recepção, carga mínima, por atividade liberado só em parte das atividades,
 * monitoria/palestra, sobreposição restrita (um documento por pessoa e tipo),
 * revogação, pedido de revisão e campo novo depois da inscrição.
 *
 *   pnpm --filter @verific/api seed:certificates
 *   pnpm --filter @verific/api seed:certificates -- --email=outra@conta.br
 *   pnpm --filter @verific/api seed:certificates -- --no-issued
 *   pnpm --filter @verific/api seed:certificates -- --prod
 *
 * A conta informada precisa existir no banco alvo e fica como dona do evento
 * (e como titular do cenário "você", para testar a emissão sob demanda).
 */

// Os módulos de certificado leem o ambiente inteiro no import (auth, URLs
// públicas), então o `.env` do app entra junto. As conexões do `.env` deste
// pacote têm prioridade: ele é carregado primeiro, pelo `dotenv/config`.
const appEnvFile = "../../apps/web/.env";
const hasAppEnv = existsSync(appEnvFile);
if (hasAppEnv) dotenv.config({ path: appEnvFile, quiet: true });

const usage = `Uso: pnpm --filter @verific/api seed:certificates [--email=conta@exemplo.br] [--no-issued] [--prod]

  --email      conta existente que fica como dona do evento (padrão: ema2@ic.ufal.br)
  --no-issued  não pré-emite certificados: o evento fica sem selo e com as regras editáveis
  --prod       roda em PRODUCTION_DATABASE_URL em vez de DATABASE_URL`;

async function main() {
	const { values } = parseArgs({
		options: {
			email: { type: "string", default: "ema2@ic.ufal.br" },
			"no-issued": { type: "boolean", default: false },
			prod: { type: "boolean", default: false },
			production: { type: "boolean", default: false },
			target: { type: "string" },
			help: { type: "boolean", short: "h", default: false },
		},
	});
	if (values.help) {
		console.log(usage);
		return;
	}

	const targetProduction =
		values.prod ||
		values.production ||
		values.target?.toLowerCase() === "prod" ||
		values.target?.toLowerCase() === "production";

	const databaseUrl = targetProduction
		? env.PRODUCTION_DATABASE_URL
		: env.DATABASE_URL;
	if (!databaseUrl) {
		throw new Error(
			"PRODUCTION_DATABASE_URL não está definida. Adicione ao .env antes de semear produção.",
		);
	}
	if (!hasAppEnv) {
		throw new Error(
			`${appEnvFile} não encontrado. Rode o seed a partir de packages/api (o script do package.json já faz isso).`,
		);
	}
	// Antes de importar qualquer módulo que leia `DATABASE_URL`: o client
	// global de `@verific/drizzle` é criado no import, e a emissão de
	// certificados usa esse client.
	process.env.DATABASE_URL = databaseUrl;
	process.env.NODE_ENV ??= "development";

	const { createDatabase } = await import("@verific/drizzle");
	const { buildCertificateCandidates } =
		await import("../certificates/candidates");
	const { buildCertificateInvitationPlan } =
		await import("../certificates/invitations");
	const { seedCertificateEvent } = await import("./seed-certificates-event");

	const { host, pathname } = new URL(databaseUrl);
	console.log(
		`🌱 Semeando ${host}${pathname} (certificados, ${targetProduction ? "production" : "development"})...`,
	);

	const { db, close } = createDatabase(databaseUrl);
	try {
		const result = await seedCertificateEvent(db, {
			ownerEmail: values.email,
			refDate: startOfToday(),
			issue: !values["no-issued"],
		});

		console.log(`✅ /${result.url} — ${result.name}`);
		console.log(
			`   dono: ${result.ownerEmail} · ${result.participants} participantes · ${result.activities} atividades (${result.sessions} sessões) · ${result.attendances} presenças · ${result.checkins} check-ins`,
		);
		console.log(
			`   ${result.certificates} certificado(s) emitido(s) · ${result.requests} pedido(s) de revisão · selo: ${
				result.sealedAt
					? `selado em ${result.sealedAt.toLocaleString("pt-BR")}`
					: "sem emissão (regras editáveis)"
			}`,
		);

		// Conferência: a mesma conta que a prévia de emissão faz, para o seed
		// avisar de um cenário fora do esperado em vez de deixar para a tela.
		const preview = await buildCertificateCandidates({
			eventId: result.projectId,
			kind: "participant",
			scope: "event",
		});
		const plan = await buildCertificateInvitationPlan({
			eventId: result.projectId,
		});
		console.log(
			`\nPrévia do certificado geral (convites: ${plan.counts.eligible} elegível(is), ${plan.counts.alreadyIssued} já emitido(s), ${plan.counts.ineligible} sem carga):`,
		);
		for (const candidate of preview.candidates) {
			const status = candidate.eligible
				? "elegível"
				: (candidate.reason ?? "inelegível");
			console.log(
				`   · ${candidate.holderName}: ${candidate.workloadMinutes} min — ${status}`,
			);
		}

		console.log("\nCenários semeados:");
		for (const scenario of result.scenarios) {
			console.log(`   · ${scenario.name}: ${scenario.scenario}`);
		}
		if (result.certificates === 0) {
			console.log(
				'\nSem emissão: o evento não está selado e as regras continuam editáveis. Os cenários de "já emitiu" só existem na rodada com emissão (sem --no-issued).',
			);
		}
	} finally {
		await close();
	}
}

main().catch((error) => {
	console.error(
		"❌ Erro ao semear cenários de certificados:",
		error instanceof Error ? error.message : error,
	);
	process.exit(1);
});
