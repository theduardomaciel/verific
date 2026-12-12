import { db } from "@verific/drizzle";
import { and, gt, inArray, isNotNull, lt } from "@verific/drizzle/orm";
import { signatureRequest } from "@verific/drizzle/schema";

import { notifySignatureReminder } from "../notifications/triggers";
import { expireSignatureRequests, LIVE_REQUEST_STATUSES } from "./requests";

/**
 * Varredura dos convites de assinatura.
 *
 * Duas coisas, nesta ordem:
 *
 * 1. **Expirar** o que passou do prazo. O estado do pedido manda no link: um
 *    token criptograficamente válido de pedido expirado não abre a página.
 * 2. **Lembrar** quem está perto de perder o prazo.
 *
 * O lembrete não precisa de coluna "já avisei": a chave de idempotência da
 * notificação é `(requestId, tokenVersion)`, então a segunda tentativa colide
 * no índice único e não reenvia. É a caixa de saída fazendo o trabalho de
 * deduplicação em vez de mais um estado para manter em sincronia.
 */

/** Avisa quem expira dentro desta janela. */
export const REMINDER_WINDOW_MS = 48 * 60 * 60 * 1000;

export async function runSignatureRequestSweep(input?: {
	now?: Date;
	limit?: number;
}): Promise<{ expired: number; reminded: number }> {
	const now = input?.now ?? new Date();
	const limit = input?.limit ?? 100;

	const { expired } = await expireSignatureRequests(now);

	const due = await db
		.select({
			id: signatureRequest.id,
			projectId: signatureRequest.projectId,
			signerEmail: signatureRequest.signerEmail,
			tokenVersion: signatureRequest.tokenVersion,
		})
		.from(signatureRequest)
		.where(
			and(
				gt(signatureRequest.tokenExpiresAt, now),
				lt(
					signatureRequest.tokenExpiresAt,
					new Date(now.getTime() + REMINDER_WINDOW_MS),
				),
				isNotNull(signatureRequest.tokenExpiresAt),
				inArray(signatureRequest.status, LIVE_REQUEST_STATUSES),
			),
		)
		.limit(limit);

	let reminded = 0;
	for (const row of due) {
		await notifySignatureReminder({
			eventId: row.projectId,
			requestId: row.id,
			to: row.signerEmail,
			tokenVersion: row.tokenVersion,
		});
		reminded += 1;
	}

	return { expired, reminded };
}
