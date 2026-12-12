import { TRPCError } from "@trpc/server";
import { createHash, randomBytes } from "node:crypto";

import { db } from "@verific/drizzle";
import { and, eq, gt, sql } from "@verific/drizzle/orm";
import { signatureHandoff, signatureRequest } from "@verific/drizzle/schema";

import { appendEvidence } from "./evidence";
import { limitSignatureHandoff } from "./rate-limit";
import {
	buildSignatureToken,
	generateShortCode,
	isSignatureTokenValid,
	parseSignatureToken,
} from "./tokens";

/**
 * Passagem do computador para o celular.
 *
 * O requisito é "a página mostra um QR code caso a pessoa prefira assinar na
 * tela do celular". A implementação ingênua — pôr a URL de assinatura dentro do
 * QR — quebraria a intransferibilidade: uma foto da tela viraria uma
 * credencial. Então o QR carrega um **código de sessão**, curto e de uso único,
 * e o que ele transfere é a sessão, não o direito de assinar: o celular ainda
 * precisa do código enviado por e-mail.
 *
 * Nada de segredo no QR: o `deviceSecret` fica na memória do computador e é o
 * que autoriza o polling. Quem fotografa a tela pode reivindicar, mas não
 * consegue nem acompanhar o estado nem assinar sem a caixa de e-mail.
 */

/** Vida do código. Curto o bastante para um print não valer amanhã. */
export const HANDOFF_TTL_MS = 120 * 1000;

function sha256(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

export interface CreatedHandoff {
	handoffId: string;
	code: string;
	/** Segredo do computador. Nunca vai no QR. */
	deviceSecret: string;
	expiresAt: Date;
}

/**
 * Cria a passagem. Exige um link válido — mas não exige estar autenticado, para
 * que a pessoa possa escolher o celular antes de pedir o código.
 */
export async function createHandoff(input: {
	token: string;
	ip?: string | null;
	userAgent?: string | null;
}): Promise<CreatedHandoff> {
	const parsed = parseSignatureToken(input.token);
	if (!parsed) throw invalidLink();
	const limited = await limitSignatureHandoff(parsed.requestId);
	if (!limited.success) {
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			message:
				"Muitas tentativas de passar para o celular. Aguarde um instante.",
		});
	}

	const row = await db.query.signatureRequest.findFirst({
		where: eq(signatureRequest.id, parsed.requestId),
	});
	if (!row || !isSignatureTokenValid(input.token, row)) throw invalidLink();
	if (
		row.status !== "pending" &&
		row.status !== "sent" &&
		row.status !== "viewed" &&
		row.status !== "authenticated"
	) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Este convite não está mais em aberto.",
		});
	}

	const code = generateShortCode(8);
	const deviceSecret = randomBytes(32).toString("base64url");
	const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);

	const [created] = await db
		.insert(signatureHandoff)
		.values({
			requestId: row.id,
			codeHash: sha256(code),
			deviceSecretHash: sha256(deviceSecret),
			expiresAt,
		})
		.returning({ id: signatureHandoff.id });
	if (!created) {
		throw new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			message: "Não foi possível preparar a passagem para o celular.",
		});
	}

	await db.transaction(async (tx) => {
		await appendEvidence(tx, {
			requestId: row.id,
			type: "handoff_created",
			ip: input.ip,
			userAgent: input.userAgent,
			payload: { handoffId: created.id },
		});
	});

	return { handoffId: created.id, code, deviceSecret, expiresAt };
}

export interface ClaimedHandoff {
	token: string;
}

/**
 * O celular reivindica o código.
 *
 * Uso único garantido por `UPDATE ... WHERE status = 'pending' RETURNING`: dois
 * aparelhos escaneando o mesmo QR não conseguem os dois. Reivindicar **não**
 * consome a assinatura — só concluir consome —, então um escaneamento por
 * engano é recuperável.
 *
 * O pedido volta a exigir autenticação: o celular tem outro IP e outra
 * impressão digital, e a janela aberta no computador não deve valer aqui.
 */
export async function claimHandoff(input: {
	code: string;
	ip?: string | null;
	userAgent?: string | null;
}): Promise<ClaimedHandoff> {
	const now = new Date();
	const [claimed] = await db
		.update(signatureHandoff)
		.set({ status: "claimed", claimedAt: now })
		.where(
			and(
				eq(signatureHandoff.codeHash, sha256(input.code)),
				eq(signatureHandoff.status, "pending"),
				gt(signatureHandoff.expiresAt, now),
			),
		)
		.returning({
			id: signatureHandoff.id,
			requestId: signatureHandoff.requestId,
		});

	if (!claimed) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message:
				"Este código expirou ou já foi usado. Gere um novo QR code no computador.",
		});
	}

	const row = await db.query.signatureRequest.findFirst({
		where: eq(signatureRequest.id, claimed.requestId),
	});
	if (!row) throw invalidLink();
	if (
		row.status !== "pending" &&
		row.status !== "sent" &&
		row.status !== "viewed" &&
		row.status !== "authenticated"
	) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Este convite não está mais em aberto.",
		});
	}

	await db.transaction(async (tx) => {
		// Desarma a autenticação feita no computador: o celular precisa provar
		// que tem acesso à caixa de e-mail, não herdar a prova do outro aparelho.
		if (row.status === "authenticated") {
			await tx
				.update(signatureRequest)
				.set({
					status: "viewed",
					authenticatedAt: null,
					boundFingerprint: null,
				})
				.where(eq(signatureRequest.id, row.id));
		}
		await appendEvidence(tx, {
			requestId: row.id,
			type: "handoff_claimed",
			ip: input.ip,
			userAgent: input.userAgent,
			payload: { handoffId: claimed.id },
		});
	});

	return {
		token: buildSignatureToken({
			requestId: row.id,
			version: row.tokenVersion,
		}),
	};
}

export type HandoffStatus = "pending" | "claimed" | "consumed" | "expired";

/** O computador consulta o estado com o `deviceSecret` que guardou. */
export async function pollHandoff(input: {
	handoffId: string;
	deviceSecret: string;
}): Promise<{ status: HandoffStatus }> {
	const row = await db.query.signatureHandoff.findFirst({
		where: eq(signatureHandoff.id, input.handoffId),
	});
	// Comparação por hash: o segredo em claro nunca foi gravado.
	if (!row || row.deviceSecretHash !== sha256(input.deviceSecret)) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Passagem não encontrada.",
		});
	}
	if (row.status === "pending" && row.expiresAt.getTime() <= Date.now()) {
		return { status: "expired" };
	}
	return { status: row.status };
}

/** Marca como consumida quando a assinatura conclui. Best-effort. */
export async function consumeHandoffs(requestId: string): Promise<void> {
	await db
		.update(signatureHandoff)
		.set({ status: "consumed", consumedAt: new Date() })
		.where(
			and(
				eq(signatureHandoff.requestId, requestId),
				sql`${signatureHandoff.status} in ('pending', 'claimed')`,
			),
		);
}

function invalidLink(): TRPCError {
	return new TRPCError({
		code: "NOT_FOUND",
		message:
			"Link de assinatura inválido ou expirado. Confira o e-mail ou peça um novo convite à organização.",
	});
}
